#!/usr/bin/env python3
"""The way back of a release of the order servers and robots (RUNBOOK-ecs.md, "A new image for seats that sign"), walked with ecs.py on the stand-ins from every state that a
step of the release can leave, times what can be sick then. Start and end are the same: both seats sign on the OLD image, server 1 is on the Mac. The walk knows only the list
of HOME below and the rule of the tool: a step that says NEXT wants that one first, then the step again; if that leads back to a step already refused, the word `anyway`.
Who judges is the stand-in (WORLD/watch-away): a key in two places, or something that works taken away while fewer than two others work, is a failure wherever it happens.
usage: ecs_ways.py Ways.test_x ... ; all of them in parts: test_part.py ecs_ways 1/12"""
import json, plistlib, subprocess, sys, unittest

import ecs_test as E
from ecs_test import HERE, IMG, NEW, OLD, SLIM, STOCK

R_OLD, S_OLD = "19e953430d5f4c46f5bcab99daad39ab327c839b", "db2877d567a07184696929c1bbbd5250199a4718"  # what the image of before holds
FORWARD = [("mac-server", "2", STOCK), ("mac-server", "3", STOCK), ("mac-server", "1", STOCK), ("servers-back", "b"), ("servers-back", "a"), ("robot-image", NEW), ("servers-live", "a"), ("servers-live", "b")]
HOME = [("mac-server", "2", SLIM), ("mac-server", "3", SLIM), ("mac-server", "1", SLIM), ("servers-back", "b"), ("servers-back", "a"), ("robot-image", OLD), ("robot-live", "a"), ("robot-live", "b"), ("servers-live", "a"), ("servers-live", "b")]


class Ways(E.Move):
    def setUp(self):
        super().setUp()
        self.maxDiff, E.Web.labels = None, {"1": {"perc.orders.sha": S_OLD, "perc.price.sha": R_OLD}}
        self.parked(R_OLD)
        for job in ("pushfeed2-p1", "pushfeed2-p2", "livetest-orders1", "livetest-orders2", "livetest-servers-watch"):
            for what in ("disable", "bootout"):
                self.lctl(what, f"gui/1/com.percolator.{job}")
        w = json.loads((self.w / "ecs.json").read_text())
        for n, k in ((1, "a"), (2, "b")):
            for e in w["tds"][w["services"][k]["td"]]["containerDefinitions"][0]["environment"]:
                e["value"] = {"LIVE": "on", "ORDERS": "live"}.get(e["name"], e["value"])
            (self.w / f"dns-{n + 1}").write_text(f"aws{n + 1}.cfargotunnel.com")
        (self.w / "ecs.json").write_text(json.dumps(w))
        (self.files / "orders-extra.0.json").write_text(json.dumps({"via": "x", "peers": ["ws://127.0.0.1:24851", "wss://devnet-price-2.percolator.trade", "wss://devnet-price-3.percolator.trade"]}))
        self.lctl("kickstart", "-k", "gui/1/com.percolator.livetest-orders0")
        self.assertEqual(self.step("feed", "one")[0], 0)
        self.at_home()
        (self.w / "watch-away").write_text("")

    files = property(lambda self: self.w / "home/leanmig/lanes/live-test-1225/svc/run")

    def lctl(self, *a):
        subprocess.run([sys.executable, str(HERE / "standin_ecs.py"), "launchctl", *a], env=self.env, check=True)

    def parked(self, sha):
        """the version of the robots that the Mac keeps for keys 1 and 2"""
        d = self.w / "home" / f"robots-{sha[:8]}"
        d.mkdir(exist_ok=True)
        (d / "HEAD").write_text(sha + "\n")
        for n in (1, 2):
            f = self.agents / f"com.percolator.pushfeed2-p{n}.plist"
            x = plistlib.loads(f.read_bytes())
            x["ProgramArguments"][1] = str(d / "pusher-run.sh")
            f.write_bytes(plistlib.dumps(x))

    def at_home(self):
        self.assertEqual((self.servers(), [(self.seat(k)["LIVE"], self.seat(k)["image"], self.seat(k)["desired"]) for k in "ab"], [(self.files / f"orders-bundle.{n}").read_text().strip() for n in range(3)]),
                         ((["mac", "aws", "aws"], [2, 2, 2]), [("on", IMG + OLD, 1)] * 2, [SLIM] * 3))

    def walk(self, step, above=()):
        """the step, and first whatever its last line names"""
        for _ in range(8):
            now = (*step, "anyway") if step in above else step
            if now != step:
                (self.w / "watch-away").unlink()  # it is told to go though the others do not work
            code, out = self.step(*now)
            (self.w / "watch-away").write_text("")
            last = out.strip().splitlines()[-1]
            print(f"  {'  ' * len(above)}{' '.join(x[:24] for x in now)} -> {code} {last[:110] if code else ''}", flush=True)
            if code == 0:
                return
            (self.w / "name-late").unlink(missing_ok=True)  # a name stays away for one step
            self.assertTrue(last.startswith("NEXT: "), out)
            then = tuple(last[6:].split())
            if then != step:
                self.walk(then, (*above, step))
        self.fail(f"{step} never ends\n{out}")

    def forward(self, steps):
        for a in FORWARD[:steps]:
            self.walk(a)

    def home(self, names_first=True):
        for a in HOME if names_first else HOME[3:] + HOME[:3]:  # the other order: the tool alone finds out which file does not serve
            self.walk(a)
        self.at_home()
        code, out = self.step("look")
        self.assertEqual((code, out.count(": posts. "), out.count(": trades. "), out.count("NOT")), (0, 3, 3, 0), out)


# ---- what can be sick. The new image's and the new file's faults are gone with them ---------------------------------------------------------------
def robots(seats):
    return lambda t: (t.w / "silent").write_text(seats)


def late(t):
    (t.w / "name-late").write_text("1000000")


def late_2(t):
    (t.w / "name-late").write_text("1000000 1")


def deaf(t):
    """the servers on AWS hear nobody. It ends when none of the new ones is there"""
    (t.w / "deaf").write_text("2")


def deaf_b(t):
    (t.w / "deaf").write_text("b")


def deaf_b_new(t):
    (t.w / "deaf").write_text("b2")


def file_of(*places):
    """the Mac's server with the new file does not serve, from now on"""
    return lambda t: (t.w / "bad-files").write_text("".join(f"{n} {STOCK}\n" for n in places))


def ended(n):
    """the process is gone and launchd does not bring it back"""
    return lambda t: t.lctl("bootout", f"gui/1/com.percolator.livetest-orders{n}")


FAULTS = {"": (), "silent_a": (robots("a"),), "silent_b": (robots("b"),), "silent_ab": (robots("ab"),), "late": (late,), "late_2": (late_2,), "deaf": (deaf,), "deaf_b": (deaf_b_new,), "file_1": (file_of(0),), "file_2": (file_of(1),), "file_3": (file_of(2),),
          "ended_1": (ended(0),), "silent_b_file_1": (robots("b"), file_of(0)), "silent_a_deaf": (robots("a"), deaf), "silent_ab_deaf": (robots("ab"), deaf), "deaf_file_1": (deaf, file_of(0)),
          "silent_a_deafb": (robots("a"), deaf_b)}  # each seat has one that works and one that does not: every step is refused for the other


def possible(steps, fault):
    here = {n for n, s in ((0, 3), (1, 5), (2, 4)) if steps >= s and not (n == 1 and steps >= 7 or n == 2 and steps >= 8)}  # which of the Mac's servers runs the new file
    return (("silent" not in fault or steps >= 6) and ("deaf" not in fault or steps >= 7) and (fault != "deaf_b" or steps == 8) and ("deafb" not in fault or steps == 8) and (fault != "late" or steps < 8) and fault != "late_2"
            and all(int(x) - 1 in here for x, y in zip(fault.split("_")[1:], fault.split("_")) if y == "file"))


def back_from(steps, fault, names_first=True):
    def f(self):
        self.forward(steps)
        for x in FAULTS[fault]:
            x(self)
        if fault == "silent_a_deafb":  # the same step ends it: the server of seat b is on the Mac then
            self.walk(("robot-back", "a"))
            (self.w / "deaf").unlink()
        print(f"  -- after {steps} steps, sick: {fault or 'nothing'}")
        self.home(names_first)
    return f


for n in [x for x in dir(E.Move) if x.startswith("test_")]:
    setattr(Ways, n, None)
for steps in range(3, len(FORWARD) + 1):
    for fault in FAULTS:
        if possible(steps, fault):
            setattr(Ways, f"test_back_from_{steps}_{fault or 'well'}", back_from(steps, fault))
            if "file" in fault or "ended" in fault:
                setattr(Ways, f"test_servers_first_from_{steps}_{fault}", back_from(steps, fault, False))


def step_fails(steps, fault):
    """the fault is there before the step: the step itself ends in it, NEXT is not followed, and the way back begins there"""
    def f(self):
        self.forward(steps - 1)
        for x in FAULTS[fault]:
            x(self)
        code, out = self.step(*FORWARD[steps - 1])
        print(f"  -- step {steps} with {fault}: exit {code}")
        self.assertEqual(code, 3, out)
        self.home()
    return f


for steps, fault in ((3, "file_1"), (4, "file_3"), (5, "file_2"), (4, "late"), (5, "late_2"), (6, "silent_a"), (6, "silent_b"), (7, "deaf"), (8, "deaf_b")):
    setattr(Ways, f"test_step_{steps}_fails_{fault}", step_fails(steps, fault))

if __name__ == "__main__":
    unittest.main(verbosity=2)
