#!/usr/bin/env python3
"""Puts a full copy of the NEW indexer's database in the bucket, beside the one the task writes now, for `step.py indexer-new`.

  seed-indexer.py lean-<8 hex>.sqlite FILLED.sqlite

FILLED.sqlite: a file that the new indexer made and has read full (its /ready said ready). It is only read; it may be the one in use.
The current copy is only read too. Prices are not on the chain, so the price history comes from the current copy.
Refused: a name that already holds a copy, a name whose upload came back empty or with other rows (for good: the next try is an image with another indexer), a filled file that lacks a trade of the current copy, another stack.
Needs litestream 0.5.21 (SEED_LITESTREAM=path). Run it from the checkout that applies, just before the step.
"""
import json, os, pathlib, re, shlex, sqlite3, subprocess, sys, tempfile, time

HERE = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import step  # noqa: E402 - its login and its names

VERSION = "0.5.21"  # the image's (images/devnet-one/Dockerfile)
KEY = "tx_signature, leg_index, slab_address"


class Refused(Exception):
    pass


def litestream(*args):
    cmd = shlex.split(os.environ.get("SEED_LITESTREAM", "litestream")) + list(args)
    r = subprocess.run(cmd, capture_output=True, text=True, env={**os.environ, "AWS_REGION": step.REGION})
    if r.returncode:
        raise Refused(f"litestream {args[0]}: exit {r.returncode}\n{(r.stdout + r.stderr)[-1500:]}")
    return r.stdout


def current_copy(root):
    found = re.findall(r'(?m)^indexer_copy[ \t]*=[ \t]*"([^"]*)"', (root / step.TF).read_text())
    return found[0] if found else "lean-rewrite.sqlite"


def bucket_url():
    if os.environ.get("SEED_REPLICA"):  # a test: a folder instead of the bucket
        return os.environ["SEED_REPLICA"].rstrip("/")
    step.login()
    account = step.run(step.AWSCLI + ["sts", "get-caller-identity", "--query", "Account", "--output", "text"]).strip()
    return f"s3://{step.CLUSTER}-indexer-{account}"


def restore(url, out):
    """-> False if there is no copy there"""
    litestream("restore", "-if-replica-exists", "-o", str(out), url)
    return out.exists()


def tables(db):
    return {t: db.execute(f'SELECT count(*) FROM "{t}"').fetchone()[0] for (t,) in db.execute("SELECT name FROM main.sqlite_master WHERE type='table' AND name NOT LIKE '\\_litestream%' ESCAPE '\\' ORDER BY name")}


def inside(db):
    """what a copy is known by: its rows, table by table, and whose history it is"""
    return {"rows": tables(db), "meta": dict(db.execute("SELECT k, v FROM meta WHERE k IN ('genesis', 'dex', 'core', 'backfilled', 'decoder')"))}


def sent(root, name):
    """the file in which this checkout keeps what it sent under that name, and whether what came back was whole or refused (git does not see it)"""
    return root / f"aws/devnet/.step-seed-{name}.json"


def carry(new, old):
    """into `new` (with `old` attached): the minutes of prices before the new file's own first one, market by market.
    market_state is left alone: its firstMs says since when THIS file has watched, and funding over 8 h must stay unknown until it has (#597)."""
    cols = ", ".join(r[1] for r in new.execute("PRAGMA old.table_info(candles_1m)"))
    before = new.execute("SELECT count(*) FROM candles_1m").fetchone()[0]
    first = new.execute("SELECT market, min(t) FROM main.candles_1m GROUP BY market").fetchall()
    new.execute("CREATE TEMP TABLE own (market TEXT PRIMARY KEY, t INTEGER)")  # as it was before the first row is put in
    new.executemany("INSERT INTO own VALUES (?, ?)", first)
    new.execute(f"INSERT INTO candles_1m ({cols}) SELECT {cols} FROM old.candles_1m o WHERE o.t < coalesce((SELECT t FROM own WHERE own.market = o.market), 9e18)")
    return new.execute("SELECT count(*) FROM candles_1m").fetchone()[0] - before


def has_run(journal, name):
    """did this checkout bring the main task on that copy once?"""
    return any(r["step"][:1] == ["indexer-new"] and r["step"][2:3] == [name] for r in map(json.loads, journal.read_text().splitlines() if journal.exists() else []))


def word(record, whole):
    """what this run found under the name, for indexer-new, which goes by it: the last run that looked has the last word"""
    if record.exists():
        record.write_text(json.dumps({**json.loads(record.read_text()), "whole": whole}))


def there(f, name, record):
    """what an earlier run left under the name: may the step go on with it? Only if it is sound, and every table has as many rows as that run sent, or more trades and price minutes since an indexer-new of this checkout"""
    db = sqlite3.connect(f)
    try:
        if db.execute("PRAGMA quick_check").fetchone()[0] != "ok":
            raise ValueError("damaged")
        got = inside(db)
        if not record.exists():
            raise ValueError("this checkout has no record of having sent it")
        want = json.loads(record.read_text())["sent"]
        last = db.execute("SELECT max(t) FROM candles_1m").fetchone()[0]
        until = time.strftime('%d %b %H:%MZ', time.gmtime((last or 0) / 1000))
        trades = lambda x: x["rows"].get("trades") or 0
        grown = all((got["rows"].get(t) or 0) >= (want["rows"].get(t) or 0) for t in ("trades", "candles_1m"))  # the indexer adds to these two
        if got != want and has_run(record.parent / ".ecs-journal.jsonl", name) and got["meta"] == want["meta"] and grown:
            word(record, True)
            return f"The main task HAS RUN on it: this checkout's journal has an indexer-new with {name}, and it holds {trades(got)} trades, {trades(want)} were sent. Nothing to seed. If the main task is on it now (ecs.py look), nothing is left to do. Else indexer-new {name} goes on with it, but its prices end at {until}: the charts will lack every minute from then to the new start"
        if got != want:
            raise ValueError(f"it holds {got['rows'].get('trades')} trades, {want['rows'].get('trades')} were sent, or another table differs; in order only if the main task has run on it since: ecs.py look")
        word(record, True)
        return f"It is WHOLE: {got['rows']['trades']} trades, every table with as many rows as were sent, prices to {until}. An earlier run of this script had done its work: go on with indexer-new {name}"
    except (sqlite3.Error, ValueError) as x:
        word(record, False)
        return f"It is NOT WHOLE, or not known to be ({x}): do not run indexer-new with it. If another checkout sent it, only that one can say more; else take another name"
    finally:
        db.close()


def seed(root, name, filled):
    current = current_copy(root)
    if not step.COPY.fullmatch(name) or name == current:
        raise Refused("name the new copy lean-<8 hex of the indexer head>.sqlite; it is never the current one")
    if not filled.is_file():
        raise Refused(f"{filled}: no such file")
    if litestream("version").strip() != VERSION:
        raise Refused(f"litestream {VERSION} is needed")
    record = sent(root, name)
    before = json.loads(record.read_text())["refused"] if record.exists() else None
    if before:
        raise Refused(f"{name} was refused at {before}. It stays refused: do not run indexer-new with it, take another name")
    base = bucket_url()
    with tempfile.TemporaryDirectory(prefix="seed-indexer.") as tmp:
        tmp = pathlib.Path(tmp)
        try:
            taken = restore(f"{base}/{name}", tmp / "there.sqlite")
        except Refused as x:
            word(record, False)
            raise Refused(f"what {name} holds can not be read back: {x}\nDo not run indexer-new with it. A lost connection, an ended login or a full disk: put that right, then this again. Anything else: take another name")
        if taken:
            raise Refused(f"{name} already holds a copy; a copy is never written over. {there(tmp / 'there.sqlite', name, record)}")
        if not restore(f"{base}/{current}", tmp / "old.sqlite"):
            raise Refused(f"no current copy at {current}")
        src = sqlite3.connect(filled.resolve().as_uri() + "?mode=ro", uri=True)
        src.execute("VACUUM INTO ?", (str(tmp / "new.sqlite"),))
        src.close()
        new = sqlite3.connect(tmp / "new.sqlite", isolation_level=None)
        new.execute("ATTACH ? AS old", (str(tmp / "old.sqlite"),))
        if new.execute("PRAGMA main.quick_check").fetchone()[0] != "ok":
            raise Refused(f"{filled}: the copy of it is not whole")
        meta = lambda s: dict(new.execute(f"SELECT k, v FROM {s}.meta WHERE k IN ('genesis', 'dex', 'core', 'backfilled', 'decoder')"))
        mine, theirs = meta("main"), meta("old")
        if not mine.get("decoder"):  # the new indexer refuses a file without its mark (#597 992f0aaf)
            raise Refused(f"{filled} was not made by the new indexer (no decoder mark): the task would refuse it")
        if not mine.get("backfilled"):
            raise Refused(f"{filled}: it has not read the history to its start (no `backfilled`)")
        other = [k for k in ("genesis", "dex", "core") if mine.get(k) != theirs.get(k)]
        if other:
            raise Refused(f"{filled} is of another stack: {', '.join(other)} differs")
        missing = new.execute(f"SELECT {KEY} FROM old.trades EXCEPT SELECT {KEY} FROM main.trades").fetchall()
        if missing:
            raise Refused(f"{filled} lacks {len(missing)} trade(s) of the current copy (let it read on), e.g. " + ", ".join(m[0][:16] for m in missing[:3]))
        on = " AND ".join(f"o.{k} = n.{k}" for k in KEY.split(", "))
        differs = " OR ".join(f"o.{k} IS NOT n.{k}" for k in ("trader", "side", "size", "price", "is_liquidation"))
        changed = new.execute(f"SELECT count(*) FROM old.trades o JOIN main.trades n ON {on} WHERE {differs}").fetchone()[0]
        had = new.execute("SELECT count(*) FROM old.trades").fetchone()[0]
        new.execute("BEGIN")
        candles = carry(new, "old")
        new.execute("COMMIT")
        new.execute("DETACH old")
        want = inside(new)
        new.close()
        keep = lambda refused=None, whole=False: record.write_text(json.dumps({"sent": want, "refused": refused, "whole": whole}))

        def bad(why):
            keep(f"{time.strftime('%d %b %H:%MZ', time.gmtime())}: {why}")
            raise Refused(f"{why}: do not run the step. {name} stays refused from now on")
        keep()  # before the first byte goes up: a run that is cut off leaves the record, and indexer-new takes no copy that was not read back
        litestream("replicate", "-once", str(tmp / "new.sqlite"), f"{base}/{name}")
        if not restore(f"{base}/{name}", tmp / "back.sqlite"):
            bad(f"uploaded, but nothing can be restored from {name}")
        back = sqlite3.connect(tmp / "back.sqlite")
        got = inside(back)
        back.close()
        if got != want:
            bad(f"what comes back from {name} differs ({got} for {want})")
        keep(whole=True)
    step.say(f"SEEDED {name}: trades {want['rows']['trades']} (current copy {had}, all there, {changed} read differently), {candles} minutes of prices carried over")
    step.say(f"next, at once: aws/scripts/step.py indexer-new sha256:<image> {name}")


def main(argv, root=step.ROOT):
    if len(argv) != 2:
        print(__doc__)
        return 2
    try:
        seed(root, argv[0], pathlib.Path(argv[1]))
        return 0
    except (Refused, step.Failed, sqlite3.Error) as e:
        step.say(f"REFUSED: {e}")
        return 2


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
