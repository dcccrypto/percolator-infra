#!/usr/bin/env python3
"""The way back of a release of the order servers and robots (RUNBOOK-ecs.md, "A new image for seats that sign"), walked with ecs.py on the stand-ins from every state that a
step of the release can leave, times what can be sick then. It begins where both seats sign on the OLD image and server 1 is on the Mac. Most walks
end there again; some go on to the end of the release instead, and one stops where a server stays deaf. The walk knows only the list
of HOME below and the rule of the tool: a step that says NEXT wants that one first, then the step again; if that leads back to a step already refused, the word `anyway`.
What each walk did and where it ended is printed by itself (`== `), and ecs_ways_count.py counts that: no number about these walks is written by hand.
Who judges is the stand-in (WORLD/watch-away): a key in two places, or something that works taken away while fewer than two others work, is a failure wherever it happens.
usage: ecs_ways.py Ways.test_x ... ; all of them in parts: test_part.py ecs_ways 1/8"""
import json, plistlib, signal, subprocess, sys, unittest

import ecs_test as E
from ecs_test import HERE, IMG, NEW, OLD, SLIM, STOCK

R_OLD, S_OLD = "19e953430d5f4c46f5bcab99daad39ab327c839b", "db2877d567a07184696929c1bbbd5250199a4718"  # what the image of before holds
FORWARD = [("mac-server", "2", STOCK), ("mac-server", "3", STOCK), ("mac-server", "1", STOCK), ("servers-back", "b"), ("servers-back", "a"), ("robot-image", NEW), ("servers-live", "a"), ("servers-live", "b"),
           ("mac-robot", "1", f"robots-{E.ROBOT[:8]}"), ("mac-robot", "2", f"robots-{E.ROBOT[:8]}")]
HOME = [("mac-robot", "1", f"robots-{R_OLD[:8]}"), ("mac-robot", "2", f"robots-{R_OLD[:8]}"), ("mac-server", "2", SLIM), ("mac-server", "3", SLIM), ("mac-server", "1", SLIM), ("servers-back", "b"), ("servers-back", "a"), ("robot-image", OLD), ("robot-live", "a"), ("robot-live", "b"), ("servers-live", "a"), ("servers-live", "b")]


class Ways(E.Move):
    def setUp(self):
        super().setUp()
        self.done, self.sicks, self.kills = [], "", []  # the steps that ended well, in their order; the fault; the step that was killed, after which change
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

    def tearDown(self):
        try:
            self.at_home()
            ends = "home"
        except AssertionError:
            new = (["mac", "aws", "aws"], [2, 2, 2]) == self.servers() and all(self.seat(k)["image"] == IMG + NEW for k in "ab")
            ends = "release" if new else "elsewhere"
        print("== " + json.dumps({"walk": self._testMethodName, "ends": ends, "steps": self.done, "sick": self.sicks, "killed": self.kills}), flush=True)

    files = property(lambda self: self.w / "home/leanmig/lanes/live-test-1225/svc/run")

    def parked(self, sha):
        """the version of the robots that the Mac keeps for keys 1 and 2"""
        d = self.w / "home" / f"robots-{sha[:8]}"
        d.mkdir(exist_ok=True)
        (d / "HEAD").write_text(sha + "\n")
        (d / "pusher-run.sh").write_text("")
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
                self.done.append(" ".join(step[:2]) if step[0] != "robot-image" else f"robot-image {'new' if step[1] == NEW else 'old'}")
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
        for a in HOME if names_first else HOME[5:] + HOME[:5]:  # the other order: the tool alone finds out which file does not serve
            self.walk(a)
        self.at_home()
        self.assertEqual([self.starts(n)[2:] for n in (1, 2)], [["1"], ["2"]])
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


def deaf_b_new(t):
    (t.w / "deaf").write_text("b2")


def file_of(*places):
    """the Mac's server with the new file does not serve, from now on"""
    return lambda t: (t.w / "bad-files").write_text("".join(f"{n} {STOCK}\n" for n in places))


def wrong_files(t):
    """the start files of the two robots that the Mac keeps, as they were on 31 Dec: another script where the key's number belongs"""
    for n in (1, 2):
        bash, script, *_ = t.starts(n)
        t.starts(n, bash, script, "/old/robots-b42b8a4c/pusher-run.sh", str(n))


def robot_0(t):
    t.lctl("bootout", "gui/1/com.percolator.pushfeed2-p0")


def mute_0(t):
    """it runs and writes its file, and none of its posts lands. A new start helps"""
    (t.w / "mute-0").write_text("once")


def ended(n):
    """the process is gone and launchd does not bring it back"""
    return lambda t: t.lctl("bootout", f"gui/1/com.percolator.livetest-orders{n}")


FAULTS = {"": (), "silent_a": (robots("a"),), "silent_b": (robots("b"),), "silent_ab": (robots("ab"),), "late": (late,), "late_2": (late_2,), "deaf": (deaf,), "deaf_b": (deaf_b_new,), "file_1": (file_of(0),), "file_2": (file_of(1),), "file_3": (file_of(2),),
          "ended_1": (ended(0),), "ended_2": (ended(1),), "ended_3": (ended(2),), "robot_0": (robot_0,), "mute_0": (mute_0,), "wrongfiles": (wrong_files,), "silent_a_wrongfiles": (robots("a"), wrong_files), "silent_ab_wrongfiles": (robots("ab"), wrong_files), "silent_b_file_1": (robots("b"), file_of(0)), "silent_a_deaf": (robots("a"), deaf), "silent_ab_deaf": (robots("ab"), deaf), "deaf_file_1": (deaf, file_of(0)),
          "silent_a_deafb": (robots("a"), deaf_b_new)}  # each seat has one that works and one that does not: every step is refused for the other


def possible(steps, fault):
    on_mac = {0} | {n for n, s, e in ((1, 5, 7), (2, 4, 8)) if s <= steps < e}  # whose server is the Mac's then
    here = {n for n, s in ((0, 3), (1, 5), (2, 4)) if steps >= s} & on_mac  # and runs the new file
    return (("silent" not in fault or steps >= 6) and ("deaf" not in fault or steps >= 7) and (fault != "deaf_b" or steps >= 8) and ("deafb" not in fault or steps >= 8) and (fault != "late" or steps < 8) and fault != "late_2"
            and all(int(x) - 1 in (here if y == "file" else on_mac) for x, y in zip(fault.split("_")[1:], fault.split("_")) if y in ("file", "ended"))
            and (steps != 9) and (steps < 10 or fault in ("", "silent_a", "silent_ab", "robot_0", "mute_0", "silent_a_wrongfiles")))


def back_from(steps, fault, names_first=True):
    def f(self):
        self.forward(steps)
        self.sicks = fault
        for x in FAULTS[fault]:
            x(self)
        print(f"  -- after {steps} steps, sick: {fault or 'nothing'}")
        self.home(names_first)
    return f


for n in [x for x in dir(E.Move) if x.startswith("test_")]:
    setattr(Ways, n, None)
for steps in range(1, len(FORWARD) + 1):
    for fault in FAULTS:
        if possible(steps, fault):
            setattr(Ways, f"test_back_from_{steps}_{fault or 'well'}", back_from(steps, fault))
            if "file_" in fault or "ended" in fault:
                setattr(Ways, f"test_servers_first_from_{steps}_{fault}", back_from(steps, fault, False))


def step_fails(steps, fault):
    """the fault is there before the step: the step itself ends in it, NEXT is not followed, and the way back begins there"""
    def f(self):
        self.forward(steps - 1)
        self.sicks = fault
        for x in FAULTS[fault]:
            x(self)
        code, out = self.step(*FORWARD[steps - 1])
        print(f"  -- step {steps} with {fault}: exit {code}")
        self.assertEqual(code, 3, out)
        self.home()
    return f


for steps, fault in ((3, "file_1"), (4, "file_3"), (5, "file_2"), (4, "late"), (5, "late_2"), (6, "silent_a"), (6, "silent_b"), (7, "deaf"), (8, "deaf_b")):
    setattr(Ways, f"test_step_{steps}_fails_{fault}", step_fails(steps, fault))

def killed(self, where, step, n):
    """the step is killed right after its n-th change (this Mac restarts, a closed window). ECS and launchd go on by themselves"""
    (self.w / "cut").write_text(str(n))
    code, out = self.step(*step, FAKE_CUT="1")
    self.assertEqual(code, -signal.SIGKILL, out)
    self.kills = [where, " ".join(step[:2]) if step[0] != "robot-image" else "robot-image", n]
    print(f"  -- {' '.join(step)[:24]} killed after change {n}", flush=True)


def step_killed(steps, n, again):
    def f(self):
        self.forward(steps - 1)
        killed(self, "forward", FORWARD[steps - 1], n)
        if again:  # the same line again, and the rest of the list
            for a in FORWARD[steps - 1:]:
                self.walk(a)
            self.assertEqual(self.servers(), (["mac", "aws", "aws"], [2, 2, 2]))
        else:
            self.home()
    return f


def home_killed(i, n):
    """a step of the way back is killed: the whole list again"""
    def f(self):
        self.forward(8)
        for a in HOME[2:i]:
            self.walk(a)
        killed(self, "back", HOME[i], n)
        self.home()
    return f


CHANGES = {"mac-server": 1, "servers-back": 10, "robot-image": 4, "servers-live": 8}  # that each step makes at least
for steps in range(3, 9):
    for n in range(1, CHANGES[FORWARD[steps - 1][0]] + 1):
        setattr(Ways, f"test_step_{steps}_killed_{n}", step_killed(steps, n, False))
        if n % 2:
            setattr(Ways, f"test_step_{steps}_killed_{n}_again", step_killed(steps, n, True))
for i in (4, 5, 6, 7, 10, 11):
    for n in range(1, CHANGES[HOME[i][0]] + 1, 2):
        setattr(Ways, f"test_home_{'_'.join(HOME[i][:2] if i != 7 else HOME[i][:1]).replace('-', '_')}_killed_{n}", home_killed(i, n))


def test_a_seat_whose_server_stays_deaf(self):
    """seat b's server hears nobody, with the image of before too: the list ends at its last step, which says that this may stay. Its server is the Mac's then"""
    self.forward(8)
    self.sicks = "deaf_b_old_image_too"
    (self.w / "deaf").write_text("b")
    for a in HOME[:-1]:
        self.walk(a)
    code, out = self.step(*HOME[-1])
    self.assertEqual((code, "this may stay so" in out, self.servers(), self.seat("b")["LIVE"]), (3, True, (["mac", "aws", "mac"], [2, 2, 2]), "on"), out)


Ways.test_a_seat_whose_server_stays_deaf = test_a_seat_whose_server_stays_deaf


def test_forward_past_a_silent_robot(self):
    """robot a of the new image posts nothing at first: the release goes on over the Mac's robot, and the tool names the version that the seat wants beside it"""
    self.forward(5)
    self.sicks = "silent_a"
    robots("a")(self)
    code, out = self.step(*FORWARD[5])
    self.assertEqual((code, out.strip().splitlines()[-1]), (3, "NEXT: robot-back a"), out)
    self.walk(("robot-back", "a"))
    (self.w / "silent").unlink()
    for a in FORWARD[5:]:
        self.walk(a)
    code, out = self.step("look")
    self.assertEqual((code, self.servers(), [self.seat(k)["LIVE"] for k in "ab"], out.count("NOT")), (0, (["mac", "aws", "aws"], [2, 2, 2]), ["on", "on"], 0), out)


Ways.test_forward_past_a_silent_robot = test_forward_past_a_silent_robot

if __name__ == "__main__":
    unittest.main(verbosity=2)
