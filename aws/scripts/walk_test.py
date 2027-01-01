"""Proof run only: others.py in front of the lines of the robot release's way back, on ecs_test's stand-ins."""
import os, signal, subprocess, sys, time, unittest

import ecs_test as T


class Walk(T.Move):
    def others(self, what):
        r = subprocess.run([sys.executable, "-I", str(T.HERE / "others.py"), str(self.root), what], env=self.env, capture_output=True, text=True, timeout=120)
        return r.returncode, r.stdout + r.stderr

    def yes(self, what="look"):
        code, out = self.others(what)
        self.assertEqual(code, 0, f"{what}:\n{out}")

    def no(self, what, *lines):
        code, out = self.others(what)
        self.assertEqual(code, 1, f"{what}:\n{out}")
        for x in lines:
            self.assertIn(x, out)

    def guarded(self, what, *step):
        self.yes(what)
        code, out = self.step(*step)
        self.assertEqual(code, 0, out)

    def all_on_aws(self):
        self.robots_away("a", "b")
        for k in "ab":
            self.assertEqual(self.step("servers-live", k)[0], 0)

    def launchctl(self, *args):
        subprocess.run([sys.executable, str(T.HERE / "standin_ecs.py"), "launchctl", *args], env=self.env, check=True)

    def test_walk_the_way_back_in_order_passes_every_guard(self):
        self.all_on_aws()
        self.yes()
        self.guarded("b", "servers-back", "b")
        self.guarded("a", "servers-back", "a")
        self.guarded("look", "robot-image", T.OLD)
        self.guarded("look", "servers-live", "a")
        self.guarded("look", "servers-live", "b")
        self.yes()

    def test_walk_a_silent_seat_stops_the_other_seats_line_and_not_its_own(self):
        self.all_on_aws()
        self.assertEqual(self.step("servers-back", "a")[0], 0)
        self.assertEqual(self.step("servers-live", "a")[0], 0)
        self.silence("a")
        self.no("b", "NOT key 1")
        self.yes("a")
        code, out = self.step("robot-back", "a")
        self.assertEqual(code, 0, out)
        self.yes()

    def test_walk_the_tool_alone_takes_the_second_one(self):
        """the control, without the guard: the step tool goes on, and the stand-in sees two servers away"""
        self.all_on_aws()
        self.silence("a")
        r = subprocess.run([sys.executable, str(self.root / "aws/scripts/ecs.py"), "servers-back", "b"], env=self.env, capture_output=True, text=True, timeout=self.limit)
        self.assertIn("nothing would be filled", (self.w / "broken").read_text(), r.stdout + r.stderr)

    def test_walk_a_parked_job_stopped_on_the_way_stops_the_other_seats_line(self):
        self.all_on_aws()
        for k in "ba":
            self.assertEqual(self.step("servers-back", k)[0], 0)
        self.assertEqual(self.step("robot-back", "a")[0], 0)
        self.launchctl("bootout", "gui/1/com.percolator.pushfeed2-p1")
        self.no("b", "NOT key 1")
        self.yes("a")
        self.assertEqual(self.step("robot-back", "a")[0], 0)
        self.yes()

    def test_walk_two_silent_keys_stop_both_seats_lines(self):
        self.all_on_aws()
        self.silence("a")
        self.silence("b")
        self.no("a", "NOT key 2")
        self.no("b", "NOT key 1")

    def test_walk_a_robot_that_landed_and_then_none_is_seen(self):
        self.yes()
        pid = int((self.w / "job-com.percolator.pushfeed2-p0").read_text())
        os.kill(pid, signal.SIGSTOP)
        try:
            self.no("look", "NOT key 0")
            self.no("a", "NOT key 0")
            self.assertNotIn("NOT key", self.others("0")[1])
        finally:
            os.kill(pid, signal.SIGCONT)
        time.sleep(0.2)
        self.yes()

    def test_walk_a_moved_key_goes_back_before_its_server_can(self):
        self.all_on_aws()
        for k in "ba":
            self.assertEqual(self.step("servers-back", k)[0], 0)
        self.assertEqual(self.step("robot-back", "a")[0], 0)
        code, out = self.step("servers-live", "a")
        self.assertEqual(code, 2, out)
        self.assertIn("robot-live a", out)
        self.assertEqual(self.step("robot-check", "a")[0], 0)
        self.guarded("look", "robot-live", "a")
        self.guarded("look", "servers-live", "a")
        self.guarded("look", "servers-live", "b")
        self.yes()

    def silence(self, k):
        """the seat's task is gone: its robot posts nowhere and its server answers nobody"""
        def aws(*args):
            r = subprocess.run([sys.executable, str(T.HERE / "standin_ecs.py"), "aws", "ecs", *args, "--cluster", "percolator-devnet"], env=self.env, capture_output=True, text=True)
            self.assertEqual(r.returncode, 0, r.stderr)
        aws("update-service", "--service", f"percolator-devnet-seat-{k}", "--desired-count", "0")
        for _ in range(20):  # the stand-in moves time on by one look with every call
            aws("describe-services", "--services", f"percolator-devnet-seat-{k}")


for name in [n for n in dir(T.Move) if n.startswith("test_")]:
    setattr(Walk, name, None)  # those run in ecs_test

if __name__ == "__main__":
    unittest.main()
