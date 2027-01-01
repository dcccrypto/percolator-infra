#!/usr/bin/env python3
"""others.py CHECKOUT look|0|a|b : may a part be restarted, moved or switched? Reads only; CHECKOUT is the checkout whose ecs.py you use.
look: all three robots are landing posts now and all three order servers trade by their public names.
0|a|b: the OTHER two do. 0 = the Mac's robot and order server 1; a = price key 1 and order server 2; b = price key 2 and order server 3.
Landing now: the count of the same running robot grows between two readings half a minute apart (a restart starts it at 0, so a number kept from before says nothing).
Exit 0: yes. 1: no, the NOT lines say what is silent: bring that back first. 2: nothing could be read, so do not go on."""
import pathlib, sys, time

PARTS = {"look": (0, 1, 2), "0": (1, 2), "a": (0, 2), "b": (0, 1)}
if len(sys.argv) != 3 or sys.argv[2] not in PARTS:
    print(__doc__)
    sys.exit(2)
try:
    sys.path.insert(0, str(pathlib.Path(sys.argv[1]).resolve() / "aws/scripts"))
    import ecs

    def on_aws(n):
        k = ecs.seat_of(n)
        return bool(k) and ecs.signs(k, "LIVE", "on")

    keys = PARTS[sys.argv[2]]
    mac = [n for n in keys if not on_aws(n)]
    before = {n: ecs.mac_robot(n) for n in mac}
    if mac:
        time.sleep(35 * ecs.S.WAIT)
    bad = 0
    for n in keys:
        ok, seen = ecs.posting(n)
        if n in mac:
            a, b = before[n], ecs.mac_robot(n)
            ok = ok and bool(a and b) and b["landed"] > a["landed"]
            seen = f"Mac: {a['landed'] if a else '?'} -> {b['landed'] if b else '?'} posts landed"
        bad += not ok
        print(f"{'ok ' if ok else 'NOT'} key {n}: {seen}")
    for n in keys:
        ok, seen = ecs.trades(n, by_name=True)
        bad += not ok
        print(f"{'ok ' if ok else 'NOT'} server {n + 1}: {seen}")
except Exception as e:  # noqa: BLE001 - whatever it is, it is not a yes
    print(f"NOT read ({type(e).__name__}: {e})")
    sys.exit(2)
sys.exit(1 if bad else 0)
