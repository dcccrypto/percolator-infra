#!/usr/bin/env python3
"""The robots' move from the Mac to the seats and back, rehearsed on a GitHub runner: the real ecs.py; the real images, the one that the seats run now and
the new one, as the seats' containers with a task's size, users, disks and dropped capabilities; the real price program with the feeds of devnet
(chain.mjs). Stand-ins: ECS and its logs, launchctl, and the Mac's robots (standin_ecs.py), which post nothing to that chain.
usage: robots.py NEW_IMAGE OUT   (docker, sudo, node with litesvm at $LITESVM_AT). About 25 minutes: the new robots look at the markets once a minute.
Only on a GitHub runner: it opens ports and starts containers, and the Mac serves the public."""
import json, os, pathlib, re, subprocess, sys, time, urllib.request

if os.environ.get("GITHUB_ACTIONS") != "true":
    sys.exit("only on a GitHub runner")
ROOT = pathlib.Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "aws/scripts"))
import ecs_test as E

NEW_IMAGE, OUT = sys.argv[1], pathlib.Path(sys.argv[2]).resolve()
OUT.mkdir(parents=True, exist_ok=True)
began, table = time.time(), []


def sh(*a, **k):
    return subprocess.run(a, check=True, capture_output=True, text=True, **k).stdout


def say(text):
    print(f"[{time.time() - began:5.0f}s] {text}", flush=True)


def chain(path=""):
    return json.load(urllib.request.urlopen(f"http://127.0.0.1:18899/{path}", timeout=10))


tfvars = (ROOT / "aws/devnet/devnet.tfvars").read_text()
old = "sha256:866de7a0e5f35271141fb0e6d2734dd9244f3b7a60f15297a29a829a1f50ae91"  # what the seats ran before the move of 31 Dec
first = re.search(r'PFP_FIRST_FEEDS = "([^"]+)"', tfvars)[1]
log = open(OUT / "chain.log", "w")
node = subprocess.Popen(["node", str(ROOT / "aws/rehearse/chain.mjs"), str(OUT)], stdout=log, stderr=log)
m = E.Move("test_the_emergency_stop")
m.limit = 1800
m.setUp()


def step(*args, want=0):
    t = time.time()
    code, text = m.step(*args)
    say(f"ecs.py {' '.join(a[:20] for a in args)} -> exit {code}, {time.time() - t:.0f} s\n" + "\n".join("      " + l for l in text.strip().splitlines()))
    assert code == want, f"exit {code}, not {want}"
    return text


def task(k):
    w = json.loads((m.w / "ecs.json").read_text())
    return next(i for i, t in reversed(list(w["tasks"].items())) if t["k"] == k)


def logs(k):
    r = subprocess.run(["docker", "logs", task(k)], capture_output=True, text=True)
    return r.stdout + r.stderr


def robot(k):
    rows = re.findall(r"sup: robot (idx=.*)", logs(k))
    return dict(x.split("=", 1) for x in rows[-1].split()) if rows else {}


def lut(k):
    return sh("sudo", "cat", f"{m.w}/disk-{k}-keep/lut.json")


def give_list(k):
    """A seat that has run has its list on its disk. This one has nobody on it: the robot reads the log and gives the places out by itself. An empty disk does
    for a first day only: from half of the places on a robot without a list does not start (RUNBOOK.md, "The list"), and the feeds here are devnet's own"""
    p = json.loads((ROOT / "hosts/manifest/devnet2/stack-manifest.public.json").read_text())
    none = {x: [] for x in ("feeds", "pending", "wakes", "used", "served", "places")}
    (m.w / "list.json").write_text(json.dumps({"v": 1, "program": p["programs"]["push_feed"]["id"], "set": p["singletons"]["pushSet"], **none}))
    sh("sudo", "install", "-m", "0600", "-o", "10006", "-g", "10006", str(m.w / "list.json"), f"{m.w}/disk-{k}-keep/user-feeds.json")


def listed(k):
    """the robot of this seat has given out places"""
    r = subprocess.run(["sudo", "cat", f"{m.w}/disk-{k}-keep/user-feeds.json"], capture_output=True, text=True)
    return r.returncode == 0 and bool(json.loads(r.stdout)["served"])


def landed(n):
    return chain()["posts"][keys[n]["pub"]]["landed"]


def until(what, f, minutes):
    end = time.time() + 60 * minutes
    while time.time() < end:
        x = f()
        if x:
            return x
        assert node.poll() is None, "the chain copy ended"
        time.sleep(5)
    raise AssertionError(f"not in {minutes} minutes: {what}")


def tick():
    """the stand-in for ECS goes on only when it is looked at"""
    for k in "ab":
        r = subprocess.run([sys.executable, str(ROOT / "aws/scripts/standin_ecs.py"), "aws", "ecs", "describe-services", "--services", f"percolator-devnet-seat-{k}"], env=m.env, capture_output=True, text=True)
        assert r.returncode == 0, r.stderr


def agree(k):
    """what the Mac's robots hold is stood in for by what the OTHER seat's robot found by itself"""
    (m.w / "held.new").write_text(json.dumps(robot("b" if k == "a" else "a").get("held", "").split(",")))  # nothing yet, after a start: refused, and asked again
    os.replace(m.w / "held.new", m.w / "held.json")  # the stand-in robots read it all the time
    time.sleep(1)
    return m.step("robot-check", k)


try:
    until("the chain copy is up", lambda: "chain copy:" in (OUT / "chain.log").read_text(), 4)
    say((OUT / "chain.log").read_text().strip())
    keys = json.loads((OUT / "keys.json").read_text())
    (OUT / "keys.json").unlink()
    gz = "import base64,gzip,sys;print(base64.b64encode(gzip.compress(open(sys.argv[1],'rb').read(),9,mtime=0)).decode())"
    manifest = sh(sys.executable, "-c", gz, str(ROOT / "hosts/manifest/devnet2/stack-manifest.public.json")).strip()
    (m.w / "secrets").mkdir()
    nodes = json.dumps([{"url": f"http://127.0.0.1:{p}/"} for p in (18901, 18902, 18903)])
    w = json.loads((m.w / "ecs.json").read_text())
    w["tasks"] = {}
    del w["services"]["e"]  # the main task is not in this rehearsal
    w["services"]["b"]["desired"] = 0  # it starts second
    for i, k in ((1, "a"), (2, "b")):
        (m.w / f"secrets/seat-{k}-keypair").write_text(keys[i]["text"])
        box = w["tds"][w["services"][k]["td"]]["containerDefinitions"][0]
        box["image"] = E.IMG + old
        box["linuxParameters"] = {"capabilities": {"add": [], "drop": ["AUDIT_WRITE", "FSETID", "MKNOD", "NET_BIND_SERVICE", "NET_RAW", "SETFCAP", "SETPCAP", "SYS_CHROOT"]}}
        box["environment"] = [{"name": n, "value": v} for n, v in {
            "ROLE": "seat", "SEAT_IDX": str(i), "SET_KEYS": ",".join(x["pub"] for x in keys), "LIVE": "off", "ORDERS": "dry", "ORDERS_PEERS": ",".join(["ws://127.0.0.1:1"] * 3), "MANIFEST_GZ_B64": manifest,
            "SEAT_KEEP_DIR": "/keep", "SEAT_COPY_DIR": "/copy", "PUSHFEED_PUBKEY": keys[i]["pub"], "DENY_PUBKEYS": keys[0]["pub"], "GW_UPSTREAMS": "http://127.0.0.1:18897;rate=1.9", "GW_RATE": "1.9",
            "PFP_TICK_PHASE_MS": str(3333 * i), "ROBOT_PROVIDERS": nodes, "FEED_PROVIDERS": nodes, "PFP_MAX_TOKENS": "100", "PFP_FIRST_FEEDS": first,
            "ORDERS_WSS": "ws://127.0.0.1:18898", "ORDERS_WSS_PAID": "ws://127.0.0.1:18898/paid?api-key="}.items()]
        box["secrets"] += [{"name": n, "valueFrom": f"arn:aws:ssm:x/{f}"} for n, f in (("RPC_URLS", "rpc"), ("ORDERS_WS_KEY", "ws"))]
        for d in ("keep", "copy"):  # as the access points of seats.tf make them
            sh("sudo", "install", "-d", "-m", "0700", "-o", "10006", "-g", "10006", f"{m.w}/disk-{k}-{d}")
        # a network of its own for each seat, in which the stand-in nodes are on 127.0.0.1
        go = ("const n=require('net');for(const p of [18897,18898,18901,18902,18903])n.createServer(a=>{const b=n.connect(p,'host.docker.internal');a.pipe(b).pipe(a);"
              "for(const x of [a,b])x.on('error',()=>{a.destroy();b.destroy()})}).listen(p,'127.0.0.1')")
        sh("docker", "run", "-d", "--name", f"net-{k}", "--add-host", "host.docker.internal:host-gateway", "--entrypoint", "node", NEW_IMAGE, "-e", go)
    (m.w / "secrets/rpc").write_text("http://127.0.0.1:18898/?api-key=rehearsal-0123456789")
    (m.w / "secrets/ws").write_text("rehearsal-ws-0123456789")
    (m.w / "ecs.json").write_text(json.dumps(w))
    m.env |= {"STANDIN_DOCKER": "1", "STANDIN_IMAGES": json.dumps({E.NEW: NEW_IMAGE}), "STEP_WAIT": "1"}
    E.Web.robot = json.loads(sh("docker", "image", "inspect", NEW_IMAGE))[0]["Config"]["Labels"]["perc.price.sha"]
    for f in E.FILES:
        (m.root / f).write_text((ROOT / f).read_text())

    say("the seats as they may be today, the old image, dry. a: its robot has a list on its disk")
    sh("docker", "pull", "-q", E.IMG + old)
    give_list("a")
    tick()
    until("the old robot of a gives out places", lambda: listed("a"), 6)
    assert chain("refuse")["lists"] is False
    say("b: an empty disk, and the free node refuses lists as it does to AWS: the old robot can not start")
    w = json.loads((m.w / "ecs.json").read_text())
    w["services"]["b"]["desired"] = 1
    (m.w / "ecs.json").write_text(json.dumps(w))
    tick()
    until("the old robot of b fails", lambda: "PFP STOP" in logs("b"), 4)
    assert subprocess.run(["sudo", "test", "-e", f"{m.w}/disk-b-keep/user-feeds.json"]).returncode == 1, "a robot that did not start wrote a list"
    give_list("b")  # before its key moves
    for k in "ab":  # settled, as ecs.py wants to find them
        tick()

    step("robot-image", E.NEW)
    new = time.time()
    step("robot-live", "a", want=2)  # the feed first
    step("feed", "one")
    until("both robots know their places", lambda: all(int(robot(k).get("places", 0)) >= 10 for k in "ab"), 6)
    code, text = agree("a")
    assert code == 2 and "not known yet" in text, text  # too early is refused
    until("robot-check a says good", lambda: agree("a")[0] == 0, 25)
    say(f"robot-check a: good {(time.time() - new) / 60:.0f} min after robot-image")
    for k, n in (("a", 1), ("b", 2)):
        until(f"robot-check {k} says good", lambda: agree(k)[0] == 0, 6)
        text = step("robot-live", k)
        table.append((f"key {n} moves to AWS", re.search(r"checked (\d+) s", text)[1] + " s until its posts are seen again"))
    time.sleep(90)
    c = chain()
    say(json.dumps(c, indent=1))
    for n in (1, 2):
        p = c["posts"][keys[n]["pub"]]
        assert p["landed"] >= 5 and p["failed"] == 0, p
    for k in "ab":
        t = logs(k)
        say(f"seat {k}: {robot(k)}; entries that the program skipped: {t.count('entry_skipped_onchain')}; {t.count('PFP FAIL')} PFP FAIL lines")
        for l in sorted({re.sub(r"(slot|sig)=\S+", "", x)[:260] for x in re.findall(r"PFP (?:FAIL|ALERT|SKIP) .*", t)})[:12]:
            say("   " + l)
        assert int(robot(k)["failedtx"]) == 0
    tables = [lut(k) for k in "ab"]

    t = time.time()
    step("stop")
    table.append(("emergency stop of both seats", f"{time.time() - t:.0f} s"))
    quiet = chain()["posts"]
    time.sleep(25)
    assert chain()["posts"] == quiet, "a post after the emergency stop"
    step("start")
    until("both post again after start", lambda: all(landed(n) > quiet[keys[n]["pub"]]["landed"] + 2 for n in (1, 2)), 5)
    assert tables == [lut(k) for k in "ab"], "a restart made another lookup table"

    for k, n in (("b", 2), ("a", 1)):
        t = time.time()
        step("robot-back", k)
        table.append((f"key {n} back to the Mac", f"{time.time() - t:.0f} s until the seat is dry again"))
        was = landed(n)
        time.sleep(25)
        assert landed(n) == was, f"seat {k} still posts"
    step("feed", "all")
    step("look")
    assert not (m.w / "broken").exists()
    rows = [f"- {a}: {b}" for a, b in table]
    say("VERIFIED: the robots' move and the way back, with the real images and the real price program\n" + "\n".join(rows))
    if os.environ.get("GITHUB_STEP_SUMMARY"):
        with open(os.environ["GITHUB_STEP_SUMMARY"], "a") as f:
            f.write("\n".join(["## Robots: rehearsed", *rows, ""]))
finally:
    (OUT / "keys.json").unlink(missing_ok=True)
    try:
        mine = [*json.loads((m.w / "ecs.json").read_text())["tasks"], "net-a", "net-b"]  # what this script started, and nothing else
    except (OSError, ValueError):
        mine = ["net-a", "net-b"]
    for i in mine:
        r = subprocess.run(["docker", "logs", i], capture_output=True, text=True)
        if r.returncode == 0:
            (OUT / f"{i}.log").write_text(r.stdout + r.stderr)
            subprocess.run(["docker", "rm", "-f", i], capture_output=True)
    node.terminate()
    subprocess.run(["sudo", "chown", "-R", str(os.getuid()), str(m.w)])  # the seats' disks belong to the container's user
    m.doCleanups()
