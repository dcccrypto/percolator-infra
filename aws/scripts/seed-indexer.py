#!/usr/bin/env python3
"""Puts a full copy of the NEW indexer's database in the bucket, beside the one the task writes now, for `step.py indexer-new`.

  seed-indexer.py lean-<8 hex>.sqlite FILLED.sqlite

FILLED.sqlite: a file that the new indexer made and has read full (its /ready said ready). It is only read; it may be the one in use.
The current copy is only read too. Prices are not on the chain, so the price history comes from the current copy.
Refused: a name that already holds a copy, a filled file that lacks a trade of the current copy, another stack.
Needs litestream 0.5.21 (SEED_LITESTREAM=path). Run it from the checkout that applies, just before the step.
"""
import json, os, pathlib, re, shlex, sqlite3, subprocess, sys, tempfile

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


def carry(new, old):
    """into `new` (with `old` attached): what only the current copy has seen. What the new file has itself stays."""
    cols = ", ".join(r[1] for r in new.execute("PRAGMA old.table_info(candles_1m)"))
    before = new.execute("SELECT count(*) FROM candles_1m").fetchone()[0]
    new.execute(f"INSERT OR IGNORE INTO candles_1m ({cols}) SELECT {cols} FROM old.candles_1m")
    new.execute("INSERT OR IGNORE INTO market_state (market, state) SELECT market, state FROM old.market_state")
    # since when a market is watched: funding over 8 h is "unknown" for a market first seen just now
    for market, was, now in new.execute("SELECT o.market, o.state, n.state FROM old.market_state o JOIN main.market_state n ON n.market = o.market").fetchall():
        was, now = json.loads(was), json.loads(now)
        if was.get("firstMs") and was["firstMs"] < now.get("firstMs", float("inf")):
            now["firstMs"] = was["firstMs"]
            new.execute("UPDATE market_state SET state = ? WHERE market = ?", (json.dumps(now), market))
    return new.execute("SELECT count(*) FROM candles_1m").fetchone()[0] - before


def seed(root, name, filled):
    current = current_copy(root)
    if not step.COPY.fullmatch(name) or name == current:
        raise Refused("name the new copy lean-<8 hex of the indexer head>.sqlite; it is never the current one")
    if not filled.is_file():
        raise Refused(f"{filled}: no such file")
    if litestream("version").strip() != VERSION:
        raise Refused(f"litestream {VERSION} is needed")
    base = bucket_url()
    with tempfile.TemporaryDirectory(prefix="seed-indexer.") as tmp:
        tmp = pathlib.Path(tmp)
        if restore(f"{base}/{name}", tmp / "there.sqlite"):
            raise Refused(f"{name} already holds a copy; a copy is never written over (take another name)")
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
        want = tables(new)
        new.close()
        litestream("replicate", "-once", str(tmp / "new.sqlite"), f"{base}/{name}")
        if not restore(f"{base}/{name}", tmp / "back.sqlite"):
            raise Refused(f"uploaded, but nothing can be restored from {name}: do not run the step")
        back = sqlite3.connect(tmp / "back.sqlite")
        got = tables(back)
        back.close()
        if got != want:
            raise Refused(f"what comes back from {name} differs ({got} for {want}): do not run the step")
    step.say(f"SEEDED {name}: trades {want['trades']} (current copy {had}, all there, {changed} read differently), {candles} minutes of prices carried over")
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
