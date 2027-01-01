#!/usr/bin/env python3
"""ecs_ways_count.py LOG...: what the walks of ecs_ways.py did, counted from the line that each of them printed (`== {...}`). Fails if a walk of the module has no line"""
import collections, json, pathlib, sys

import ecs_ways as W

walks = {}
for f in sys.argv[1:]:
    for line in pathlib.Path(f).read_text().splitlines():
        if line.startswith("== {"):
            x = json.loads(line[3:])
            walks[x["walk"]] = x
missing = [n for n in dir(W.Ways) if n.startswith("test_") and getattr(W.Ways, n) and n not in walks]
if missing:
    sys.exit(f"{len(missing)} walks without a line: {', '.join(missing[:5])}")
name = lambda a: "robot-image" if a[0] == "robot-image" else " ".join(a[:2])
all_of = lambda end: [x for x in walks.values() if x["ends"] == end]
print(f"{len(walks)} walks. {len(all_of('home'))} end where they began; {len(all_of('release'))} end on the release; {len(all_of('elsewhere'))} elsewhere: {', '.join(x['walk'] for x in all_of('elsewhere')) or 'none'}")
print("end on the release: " + ", ".join(sorted(x["walk"] for x in all_of("release"))))
back = [x for x in walks.values() if x["walk"].startswith(("test_back_from_", "test_servers_first_from_"))]
after = collections.Counter(int(x["walk"].split("_from_")[1].split("_")[0]) for x in back)
print("the way back from after step: " + ", ".join(f"{n} ({name(W.FORWARD[n - 1])}) {c}" for n, c in sorted(after.items())) + f"; of {len(W.FORWARD)} steps, not from after: {', '.join(str(n) for n in range(1, len(W.FORWARD) + 1) if n not in after) or 'none'}")
print("with something sick: " + ", ".join(f"{k} {c}" for k, c in sorted(collections.Counter(x["sick"] for x in walks.values() if x["sick"]).items())))
for where, steps in (("forward", W.FORWARD), ("back", W.HOME)):
    cut = collections.defaultdict(set)
    for x in walks.values():
        if x["killed"] and x["killed"][0] == where:
            cut[x["killed"][1]].add(x["killed"][2])
    names = [name(a) for a in steps]
    print(f"killed {where}, {len(cut)} of {len(names)} steps: " + "; ".join(f"{n} after change {', '.join(map(str, sorted(cut[n])))}" for n in names if n in cut) + f". Not killed: {', '.join(n for n in names if n not in cut) or 'none'}")
