#!/usr/bin/env python3
"""The indexer's database copy, rehearsed: the real litestream with the settings of aws/devnet/config/litestream.yml.tftpl, a bucket on this machine
that counts every request, and a writer that commits four times a second as the indexer does while markets move.
What it shows:
  1. requests: at most two uploads each monitor interval (the monitor's file, and one after a checkpoint), one snapshot, few listings
  2. a task that dies at once (kill -9): the restored copy is at most monitor-interval + sync-interval (and a few seconds) behind
  3. a task that is stopped (SIGTERM, every deploy): the restored copy has every committed write
  0. before all that: a copy that the settings of before began (31 Dec) goes on under these, with no second full snapshot
  4. a replaced task (an empty disk) restores that copy and goes on with it
usage: dbcopy.py LITESTREAM [SETTINGS]   LITESTREAM: the command (it may be "docker run ... litestream"); SETTINGS: another file than this checkout's"""
import hashlib, json, os, pathlib, random, re, shlex, signal, sqlite3, subprocess, sys, tempfile, threading, time
from collections import Counter
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, unquote, urlsplit
from xml.sax.saxutils import escape

ROOT = pathlib.Path(__file__).resolve().parents[2]
SETTINGS = ROOT / "aws/devnet/config/litestream.yml.tftpl"
BUCKET, COPY = "rehearsal", "lean-00000000.sqlite"
MINUTE = 60  # what the bill allows: two level-0 uploads a minute. Not read from the settings: a file that lost its monitor-interval has to fail here
BEFORE = """snapshot:
  interval: 24h
  retention: 168h
dbs:
  - path: /data/indexer/lean.sqlite
    replica:
      type: s3
      bucket: ${bucket}
      path: ${copy}
      region: eu-west-2
      sync-interval: 10s
"""
OBJECTS, PARTS, COUNT, LOCK = {}, {}, Counter(), threading.Lock()  # key -> (bytes, headers, modified); "PUT L0" and the like -> times


def unchunked(body):
    """the payload of an aws-chunked body"""
    out, at = b"", 0
    while True:
        end = body.index(b"\r\n", at)
        size = int(body[at:end].split(b";")[0], 16)
        if not size:
            return out
        out += body[end + 2:end + 2 + size]
        at = end + 4 + size


class Bucket(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, *a):
        pass

    def parts(self):
        u = urlsplit(self.path)
        bucket, _, key = u.path.lstrip("/").partition("/")
        return unquote(key), {n: v[0] for n, v in parse_qs(u.query, keep_blank_values=True).items()}

    def answer(self, code, body=b"", headers=()):
        self.send_response(code)
        for n, v in headers:
            self.send_header(n, v)
        if not any(n == "Content-Length" for n, _ in headers):
            self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def body(self):
        data = self.rfile.read(int(self.headers.get("Content-Length") or 0))
        return unchunked(data) if "aws-chunked" in (self.headers.get("Content-Encoding") or "") or (self.headers.get("x-amz-content-sha256") or "").startswith("STREAMING") else data

    def do_PUT(self):
        key, query = self.parts()
        data = self.body()
        if "uploadId" in query:  # one part of a large file: S3 bills it as a PUT
            with LOCK:
                COUNT["PUT part"] += 1
                PARTS[query["uploadId"]]["parts"][int(query["partNumber"])] = data
            return self.answer(200, headers=[("ETag", f'"{hashlib.md5(data).hexdigest()}"')])
        self.store(key, data, self.meta())
        self.answer(200, headers=[("ETag", f'"{hashlib.md5(data).hexdigest()}"')])

    def meta(self):
        return [(n, v) for n, v in self.headers.items() if n.lower().startswith("x-amz-meta-")]

    def store(self, key, data, meta):
        level = re.search(r"/(\d+)/[0-9a-f]+-[0-9a-f]+\.ltx$", key)
        with LOCK:
            COUNT[f"PUT L{int(level[1])}" if level else "PUT other"] += 1
            if level and int(level[1]) == 0:
                COUNT["bytes L0"] = max(COUNT["bytes L0"], len(data))  # the largest one
            OBJECTS[key] = (data, meta, time.time())

    def do_POST(self):
        key, query = self.parts()
        text = self.body().decode()
        if "uploads" in query:
            with LOCK:
                COUNT["PUT multipart"] += 1
                upload = str(len(PARTS) + 1)
                PARTS[upload] = {"meta": self.meta(), "parts": {}}
            return self.answer(200, f"<InitiateMultipartUploadResult><Bucket>{BUCKET}</Bucket><Key>{escape(key)}</Key><UploadId>{upload}</UploadId></InitiateMultipartUploadResult>".encode())
        if "uploadId" in query:
            with LOCK:
                got = PARTS[query["uploadId"]]
            self.store(key, b"".join(got["parts"][n] for n in sorted(got["parts"])), got["meta"])
            return self.answer(200, f"<CompleteMultipartUploadResult><Key>{escape(key)}</Key><ETag>\"x\"</ETag></CompleteMultipartUploadResult>".encode())
        if "delete" not in query:
            return self.answer(501)
        with LOCK:
            COUNT["DELETE"] += 1
            for key in re.findall(r"<Key>([^<]*)</Key>", text):
                OBJECTS.pop(key, None)
        self.answer(200, b"<DeleteResult></DeleteResult>")

    def do_GET(self):
        key, query = self.parts()
        if "list-type" in query:
            prefix, after = query.get("prefix", ""), query.get("continuation-token") or query.get("start-after", "")
            with LOCK:
                COUNT["LIST"] += 1
                keys = sorted(k for k in OBJECTS if k.startswith(prefix) and k > after)
                rows = [(k, OBJECTS[k]) for k in keys[:1000]]
            more = len(keys) > 1000
            xml = f"<ListBucketResult><Name>{BUCKET}</Name><Prefix>{escape(prefix)}</Prefix><KeyCount>{len(rows)}</KeyCount><IsTruncated>{str(more).lower()}</IsTruncated>"
            xml += f"<NextContinuationToken>{escape(rows[-1][0])}</NextContinuationToken>" if more else ""
            for k, (data, _, at) in rows:
                when = datetime.fromtimestamp(at, timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z"
                xml += f"<Contents><Key>{escape(k)}</Key><Size>{len(data)}</Size><LastModified>{when}</LastModified></Contents>"
            return self.answer(200, (xml + "</ListBucketResult>").encode(), [("Content-Type", "application/xml")])
        with LOCK:
            COUNT["HEAD" if self.command == "HEAD" else "GET"] += 1
            found = OBJECTS.get(key)
        if not found:
            return self.answer(404, b"<Error><Code>NoSuchKey</Code></Error>")
        data, meta, _ = found
        part = re.match(r"bytes=(\d+)-(\d*)", self.headers.get("Range") or "")
        if not part:
            return self.answer(200, data, meta + ([("Content-Length", str(len(data)))] if self.command == "HEAD" else []))
        first, last = int(part[1]), min(int(part[2] or len(data) - 1), len(data) - 1)
        if first >= len(data):
            return self.answer(416, b"<Error><Code>InvalidRange</Code></Error>")
        self.answer(206, data[first:last + 1], meta + [("Content-Range", f"bytes {first}-{last}/{len(data)}")])

    do_HEAD = do_GET


def seconds(text, name):
    m = re.search(rf"(?m)^\s*(?:- )?{name}: (\d+)([smh])\s*$", text)
    return int(m[1]) * {"s": 1, "m": 60, "h": 3600}[m[2]] if m else None


def settings(file, db, endpoint):
    """the file as tofu and ecs.py fill it, with this machine's database and bucket in it"""
    text = (file if "\n" in str(file) else pathlib.Path(file).read_text()).replace("${bucket}", BUCKET).replace("${copy}", COPY).replace("/data/indexer/lean.sqlite", str(db))
    text, n = re.subn(r"(?m)^( +)type: s3$", lambda m: f"{m[1]}type: s3\n{m[1]}endpoint: {endpoint}\n{m[1]}force-path-style: true", text)
    assert n == 1, "the settings name one S3 replica"
    return text


class Writer(threading.Thread):
    """what the indexer does while markets move: a few rows changed and one added, four times a second, in one transaction"""

    def __init__(self, path):
        self.again(path)
        db = self.open()
        db.executescript("CREATE TABLE state (id INTEGER PRIMARY KEY, x BLOB); CREATE TABLE log (id INTEGER PRIMARY KEY, at REAL, x BLOB);")
        db.execute("BEGIN")
        db.executemany("INSERT INTO state (x) VALUES (?)", ((os.urandom(900),) for _ in range(20_000)))  # ~20 MB, so that a second snapshot would show
        db.execute("COMMIT")
        db.close()

    def again(self, path):
        """a writer on a database that is there"""
        threading.Thread.__init__(self, daemon=True)
        self.path, self.stop, self.last = path, threading.Event(), 0

    def open(self):
        db = sqlite3.connect(self.path, isolation_level=None, timeout=5)
        db.execute("PRAGMA journal_mode=WAL")
        db.execute("PRAGMA synchronous=NORMAL")
        return db

    def run(self):
        db = self.open()
        while not self.stop.wait(0.25):
            self.write(db)
        self.write(db)  # the last one, right before a stop
        db.close()

    def write(self, db):
        db.execute("BEGIN IMMEDIATE")
        for _ in range(5):
            db.execute("UPDATE state SET x=? WHERE id=?", (os.urandom(900), random.randint(1, 20_000)))
        at = time.time()
        row = db.execute("INSERT INTO log (at, x) VALUES (?, ?)", (at, os.urandom(200))).lastrowid
        db.execute("COMMIT")
        self.last = row


def rows(path):
    db = sqlite3.connect(path)
    assert db.execute("PRAGMA integrity_check").fetchone()[0] == "ok"
    n, at = db.execute("SELECT count(*), max(at) FROM log").fetchone()
    db.close()
    return n, at


def main(argv):
    if not argv:
        sys.exit(__doc__)
    command, file = shlex.split(argv[0]), pathlib.Path(argv[1] if len(argv) > 1 else SETTINGS)
    server = ThreadingHTTPServer(("127.0.0.1", 0), Bucket)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    work = pathlib.Path(os.environ.get("COPY_WORK") or tempfile.mkdtemp(prefix="dbcopy-"))
    work.mkdir(parents=True, exist_ok=True)
    db, config = work / "lean.sqlite", work / "litestream.yml"
    text = settings(file, db, f"http://127.0.0.1:{server.server_address[1]}")
    config.write_text(text)
    every, sync = seconds(text, "monitor-interval") or 1, seconds(text, "sync-interval") or 1
    env = {**os.environ, "AWS_ACCESS_KEY_ID": "rehearsal", "AWS_SECRET_ACCESS_KEY": "rehearsal", "AWS_REGION": "eu-west-2"}
    log = open(work / "litestream.log", "w")

    def replicate(config=config):
        return subprocess.Popen([*command, "replicate", "-config", str(config)], env=env, stdout=log, stderr=subprocess.STDOUT)

    def restore(name, config=config, db=db):
        out = work / name
        r = subprocess.run([*command, "restore", "-config", str(config), "-o", str(out), str(db)], env=env, capture_output=True, text=True)
        assert r.returncode == 0, f"restore: {(r.stdout + r.stderr)[-1500:]}"
        return rows(out)

    writer = Writer(db)
    writer.start()
    # ---- 0. the copy begins with the settings of before, as the one that runs did
    old = work / "before.yml"
    old.write_text(settings(BEFORE, db, f"http://127.0.0.1:{server.server_address[1]}"))
    proc, failed = replicate(old), []
    time.sleep(20)
    proc.send_signal(signal.SIGTERM)
    proc.wait(timeout=30)
    proc = replicate()

    def check(ok, what):
        print(("ok   " if ok else "FAIL ") + what, flush=True)
        if not ok:
            failed.append(what)

    try:
        # ---- 1. requests, from the second upload on: the start (first snapshot, first listings) is not the rate
        time.sleep(2 * every + sync + 5)
        with LOCK:
            start, began = Counter(COUNT), time.time()
        length = max(3 * every, 180)
        time.sleep(length)
        with LOCK:
            used = {k: v - start[k] for k, v in COUNT.items() if not k.startswith("bytes")}
            snapshots, largest = COUNT["PUT L9"], COUNT["bytes L0"]
        lasted = time.time() - began
        print(json.dumps({"seconds": round(lasted), "monitor": every, "sync": sync, "requests": used, "snapshots": snapshots, "largest L0 bytes": largest, "database bytes": db.stat().st_size}))
        check(1 <= used.get("PUT L0", 0) <= 2 * lasted / MINUTE + 2, f"{used.get('PUT L0', 0)} level-0 uploads in {lasted:.0f} s, two each {MINUTE} s at most")
        check(used.get("LIST", 0) <= 8, f"{used.get('LIST', 0)} listings in {lasted:.0f} s")
        check(snapshots == 1, f"{snapshots} full snapshot(s): the first one, and no other")
        # ---- 2. the task dies at once
        time.sleep(random.uniform(0, every))
        proc.kill()
        proc.wait()
        killed = time.time()
        writer_rows = writer.last
        got, at = restore("after-kill.sqlite")
        check(killed - at <= every + sync + 8, f"after kill -9: {writer_rows - got} writes missing, the newest one restored is {killed - at:.0f} s old (limit {every} + {sync} + 8)")
        # ---- 3. the task starts again on the same files and is then stopped as a deploy stops it
        proc = replicate()
        time.sleep(every + sync + 5)
        writer.stop.set()
        writer.join()
        proc.send_signal(signal.SIGTERM)
        code = proc.wait(timeout=30)
        got, _ = restore("after-stop.sqlite")
        want, _ = rows(db)
        check(code == 0 and got == want, f"after SIGTERM (exit {code}): {got} of {want} writes in the restored copy")
        # ---- 4. another task, an empty disk: restore, write on, and stop before one interval is over
        fresh = work / "next"
        fresh.mkdir()
        db2, config2 = fresh / "lean.sqlite", fresh / "litestream.yml"
        config2.write_text(settings(file, db2, f"http://127.0.0.1:{server.server_address[1]}"))
        restore("next/lean.sqlite", config2, db2)
        writer = Writer.__new__(Writer)
        Writer.again(writer, db2)
        writer.start()
        proc = replicate(config2)
        time.sleep(min(every / 2, 20))
        writer.stop.set()
        writer.join()
        proc.send_signal(signal.SIGTERM)
        code = proc.wait(timeout=30)
        got, _ = restore("after-next-task.sqlite", config2, db2)
        want, _ = rows(db2)
        check(code == 0 and got == want, f"a replaced task, stopped {min(every / 2, 20):.0f} s after its start (exit {code}): {got} of {want} writes in the restored copy")
    finally:
        writer.stop.set()
        if proc.poll() is None:
            proc.kill()
        server.shutdown()
        if failed:
            print((work / "litestream.log").read_text()[-3000:])
    if os.environ.get("GITHUB_STEP_SUMMARY"):
        with open(os.environ["GITHUB_STEP_SUMMARY"], "a") as f:
            f.write(f"## Database copy: rehearsed\n- {used} in {lasted:.0f} s, monitor {every} s, sync {sync} s; {len(failed)} check(s) failed\n")
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main(sys.argv[1:])
