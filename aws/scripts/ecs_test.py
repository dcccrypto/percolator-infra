"""ecs.py, whole steps against standin_ecs.py. After each: did two sides ever sign with one key?"""
import json, os, pathlib, plistlib, shutil, signal, subprocess, sys, tempfile, threading, unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

HERE = pathlib.Path(__file__).resolve().parent
IMG = "ghcr.io/dcccrypto/percolator-devnet-one@"
OLD, NEW = "sha256:" + "1" * 64, "sha256:" + "2" * 64
ROBOT = "b42b8a4c779bfb2c6e20b925165073e8e8291f6b"


class Web(BaseHTTPRequestHandler):
    fresh, robot = 10, ROBOT

    def log_message(self, *a):
        pass

    def do_GET(self):
        p, x = self.path, None
        if p.startswith("/feed"):
            x = {"markets": {str(i): {"ageMs": 900} for i in range(Web.fresh)}}
        elif "/token?" in p:
            x = {"token": "t"}
        elif "/manifests/" in p:
            x = {"config": {"digest": "sha256:c" + p[-1]}}
        elif "/blobs/" in p:
            x = {"config": {"Labels": {"perc.price.sha": Web.robot if p.endswith("2") else "a88337c9" + "0" * 32}}}
        body = json.dumps(x).encode()
        self.send_response(200 if x else 404)
        self.send_header("content-length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


class Move(unittest.TestCase):
    def setUp(self):
        self.w = pathlib.Path(tempfile.mkdtemp())
        self.addCleanup(self.clean)
        Web.fresh, Web.robot = 10, ROBOT
        server = ThreadingHTTPServer(("127.0.0.1", 0), Web)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        base = f"http://127.0.0.1:{server.server_address[1]}"
        self.root = self.w / "checkout"
        for d in ("aws/scripts", "aws/devnet", "hosts/manifest/devnet2"):
            (self.root / d).mkdir(parents=True)
        for f in ("step.py", "ecs.py"):
            shutil.copy(HERE / f, self.root / "aws/scripts" / f)
        (self.root / "hosts/manifest/devnet2/stack-manifest.earlier.public.json").write_text('{"dex":"first"}')
        home = self.w / "home"
        self.agents, self.run_dir = home / "Library/LaunchAgents", home / "leanmig/svc/lean-devnet2/push/run"
        robots = home / "robots-b42b8a4c"
        for d in (self.agents, self.run_dir, robots):
            d.mkdir(parents=True)
        (robots / "HEAD").write_text(ROBOT + "\n")
        self.env = {**os.environ, "WORLD": str(self.w), "STEP_HOME": str(home), "STEP_WAIT": "0.02", "STEP_REGISTRY": base, "ECS_FEED": base + "/feed", "PYTHONDONTWRITEBYTECODE": "1",
                    "STEP_AWSCLI": f"{sys.executable} {HERE}/standin_ecs.py aws", "STEP_LAUNCHCTL": f"{sys.executable} {HERE}/standin_ecs.py launchctl"}
        tds, services, tasks = {}, {}, {}
        for i, k in enumerate("ab"):
            arn = f"arn:aws:ecs:eu-west-2:0:task-definition/percolator-devnet-seat-{k}:1"
            tds[arn] = {"taskDefinitionArn": arn, "revision": 1, "status": "ACTIVE", "registeredAt": 1, "compatibilities": ["FARGATE"], "requiresAttributes": [], "family": f"percolator-devnet-seat-{k}", "executionRoleArn": f"role-{k}", "networkMode": "awsvpc",
                        "cpu": "256", "memory": "2048", "requiresCompatibilities": ["FARGATE"], "placementConstraints": [], "volumes": [{"name": "keep", "efsVolumeConfiguration": {"fileSystemId": f"fs-{k}"}}], "runtimePlatform": {"cpuArchitecture": "ARM64"},
                        "containerDefinitions": [{"name": "seat", "image": IMG + OLD, "environment": [{"name": "LIVE", "value": "off"}, {"name": "ORDERS", "value": "dry"}, {"name": "SEAT_IDX", "value": str(i + 1)}], "secrets": [{"name": "PUSHFEED_KEYPAIR", "valueFrom": f"arn:aws:ssm:x/seat-{k}-keypair"}]}]}
            services[k] = {"td": arn, "good": arn, "desired": 1, "state": "COMPLETED"}
            tasks[f"t00{i}{k}"] = {"k": k, "td": arn, "status": "RUNNING", "at": 0, "looks": 9}
        (self.w / "ecs.json").write_text(json.dumps({"tds": tds, "services": services, "tasks": tasks}))
        for name, args in [(f"com.percolator.pushfeed2-p{n}", ["/bin/bash", str(robots / "pusher-run.sh"), str(n)]) for n in range(3)] + [("com.percolator.livetest-feed", ["/bin/bash", "feed.sh"])]:
            f = self.agents / f"{name}.plist"
            f.write_bytes(plistlib.dumps({"Label": name, "ProgramArguments": args, "EnvironmentVariables": {"PATH": "/bin"}}))
            subprocess.run([sys.executable, str(HERE / "standin_ecs.py"), "launchctl", "bootstrap", "gui/1", str(f)], env=self.env, check=True)
        for n in range(3):
            while not (self.run_dir / f"health-p{n}.json").exists():
                pass

    def clean(self):
        for f in self.w.glob("job-*"):
            try:
                os.kill(int(f.read_text()), signal.SIGKILL)
            except OSError:
                pass
        shutil.rmtree(self.w, ignore_errors=True)

    def step(self, *args, **extra):
        r = subprocess.run([sys.executable, str(self.root / "aws/scripts/ecs.py"), *args], env={**self.env, **extra}, capture_output=True, text=True, timeout=180)
        broken = self.w / "broken"
        self.assertFalse(broken.exists(), (broken.read_text() if broken.exists() else "") + r.stdout + r.stderr)
        return r.returncode, r.stdout + r.stderr

    def seat(self, k):
        w = json.loads((self.w / "ecs.json").read_text())
        s = w["services"][k]
        td = w["tds"][s["td"]]["containerDefinitions"][0]
        return {**{e["name"]: e["value"] for e in td["environment"]}, "image": td["image"], "desired": s["desired"]}

    def mac(self, n):
        return (self.w / f"job-com.percolator.pushfeed2-p{n}").exists()

    def calls(self):
        f = self.w / "calls"
        return f.read_text().splitlines() if f.exists() else []

    def prepared(self):
        for a in (("robot-image", NEW), ("feed", "one")):
            code, out = self.step(*a)
            self.assertEqual(code, 0, out)

    def test_the_whole_move_and_all_the_way_back(self):
        code, out = self.step("look")
        self.assertEqual((code, self.calls()), (0, []), out)
        self.prepared()
        self.assertEqual([(self.seat(k)["image"], self.seat(k)["LIVE"], self.seat(k)["ORDERS"]) for k in "ab"], [(IMG + NEW, "off", "dry")] * 2)
        self.assertTrue(self.seat("a")["MANIFEST_MORE_GZ_B64"])
        for k, n in (("a", 1), ("b", 2)):
            self.assertEqual(self.step("robot-check", k)[0], 0)
            code, out = self.step("robot-live", k)
            self.assertEqual((code, self.seat(k)["LIVE"], self.mac(n)), (0, "on", False), out)
        self.assertTrue(self.mac(0))
        self.assertEqual(self.step("robot-live", "a")[0], 0, "again is no harm")
        self.assertEqual(self.step("feed", "all")[0], 2, "not while robots are away")
        for k, n in (("b", 2), ("a", 1)):
            code, out = self.step("robot-back", k)
            self.assertEqual((code, self.seat(k)["LIVE"], self.seat(k)["desired"], self.mac(n)), (0, "off", 1, True), out)
        self.assertEqual(self.step("feed", "all")[0], 0)
        self.assertNotIn("FEEDS", plistlib.loads((self.agents / "com.percolator.livetest-feed.plist").read_bytes())["EnvironmentVariables"])
        self.assertEqual(self.step("robot-back", "a")[0], 0, "again is no harm")

    def test_back_puts_the_dry_settings_in_while_nothing_runs(self):
        self.prepared()
        self.assertEqual(self.step("robot-live", "a")[0], 0)
        n = len(self.calls())
        self.assertEqual(self.step("robot-back", "a")[0], 0)
        self.assertEqual([x.split("--desired-count ")[1].split()[0] for x in self.calls()[n:] if x.startswith("update")], ["0", "0", "1"])

    def test_a_seat_that_does_not_start_signing_gives_the_key_back(self):
        self.prepared()
        for extra in ({"FAKE_BAD_LIVE": "1"}, {"FAKE_NO_LAND": "1"}):
            code, out = self.step("robot-live", "a", **extra)
            self.assertEqual((code, self.seat("a")["LIVE"], self.mac(1)), (3, "off", True), out)
            self.assertIn("posts again", out)

    def test_a_robot_of_the_mac_that_does_not_end_keeps_its_key(self):
        self.prepared()
        pid = int((self.w / "job-com.percolator.pushfeed2-p1").read_text())
        self.addCleanup(lambda: os.kill(pid, signal.SIGKILL))
        code, out = self.step("robot-live", "a", FAKE_ROBOT_STAYS="1")
        self.assertEqual((code, self.seat("a")["LIVE"]), (3, "off"), out)
        self.assertFalse([x for x in self.calls() if x.startswith("update") and x.endswith("--desired-count 0")], out)

    def test_refused_and_nothing_changed(self):
        self.assertEqual(self.step("feed", "one")[0], 0)
        self.assertEqual(self.step("robot-live", "a")[0], 2, "the seat still runs the old robot")
        self.assertEqual(self.step("robot-image", NEW)[0], 0)
        n = self.calls()
        for extra, word in (({"FAKE_YOUNG": "1"}, "not known yet"), ({"FAKE_FEWER": "1"}, "Only on the Mac: tokenC"), ({"FAKE_MOST": "200"}, "200 %")):
            code, out = self.step("robot-live", "a", **extra)
            self.assertEqual((code, self.calls(), self.mac(1)), (2, n, True), out)
            self.assertIn(word, out)
        for args in (("robot-live",), ("robot-live", "c"), ("robot-image", "latest"), ("feed", "none"), ("what",)):
            self.assertEqual((self.step(*args)[0], self.calls()), (2, n))
        quiet = self.w / "home/leanmig/lanes/QUIET"
        quiet.parent.mkdir(exist_ok=True)
        quiet.write_text("")
        self.assertEqual((self.step("robot-live", "a")[0], self.calls()), (2, n))

    def test_no_key_leaves_while_another_robot_is_away(self):
        self.prepared()
        subprocess.run([sys.executable, str(HERE / "standin_ecs.py"), "launchctl", "bootout", "gui/1/com.percolator.pushfeed2-p0"], env=self.env, check=True)
        code, out = self.step("robot-live", "a")
        self.assertEqual((code, self.seat("a")["LIVE"], self.mac(1)), (2, "off", True), out)
        self.assertIn("robot 0 does not post", out)

    def test_the_feed_first_and_it_comes_back_as_it_was(self):
        self.assertEqual(self.step("robot-image", NEW)[0], 0)
        code, out = self.step("robot-live", "a")
        self.assertEqual(code, 2, out)
        self.assertIn("feed one", out)
        Web.fresh = 0
        self.assertEqual(self.step("feed", "one")[0], 2)

    def test_the_emergency_stop(self):
        self.prepared()
        self.assertEqual(self.step("robot-live", "a")[0], 0)
        code, out = self.step("stop")
        self.assertEqual((code, self.seat("a")["desired"], self.seat("b")["desired"]), (0, 0, 0), out)
        self.assertEqual(self.step("start")[0], 0)
        self.assertEqual(self.seat("a")["LIVE"], "on")

    def test_back_from_the_emergency_stop(self):
        """the seat is down, but its settings are still the signing ones: they may not come up again beside the Mac's robot"""
        self.prepared()
        self.assertEqual(self.step("robot-live", "a")[0], 0)
        self.assertEqual(self.step("stop")[0], 0)
        n = self.calls()
        self.assertEqual((self.step("robot-image", OLD)[0], self.calls()), (2, n), "no new image for a seat that is down")
        code, out = self.step("robot-back", "a")
        self.assertEqual((code, self.seat("a")["LIVE"], self.seat("a")["desired"], self.mac(1)), (0, "off", 1, True), out)

    def test_start_refuses_while_the_mac_has_the_key(self):
        self.prepared()
        self.assertEqual(self.step("robot-live", "a")[0], 0)
        self.assertEqual(self.step("stop")[0], 0)
        for x in (["enable", "gui/1/com.percolator.pushfeed2-p1"], ["bootstrap", "gui/1", str(self.agents / "com.percolator.pushfeed2-p1.plist")]):
            subprocess.run([sys.executable, str(HERE / "standin_ecs.py"), "launchctl", *x], env=self.env, check=True)
        n = self.calls()
        self.assertEqual((self.step("start")[0], self.calls()), (2, n))


if __name__ == "__main__":
    unittest.main()
