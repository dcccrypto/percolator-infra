"""ecs.py, whole steps against standin_ecs.py. After each: did two sides ever sign with one key?"""
import base64, gzip, json, os, pathlib, plistlib, random, re, shutil, signal, subprocess, sys, tempfile, threading, unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

HERE = pathlib.Path(__file__).resolve().parent
os.environ.setdefault("WORLD", "/nowhere")
import standin_ecs as standin  # noqa: E402 - its status pages of the order servers
IMG = "ghcr.io/dcccrypto/percolator-devnet-one@"
FILES = [f"hosts/manifest/devnet2/stack-manifest.{x}public.json" for x in ("", "earlier.")]
OLD, NEW = "sha256:" + "1" * 64, "sha256:" + "2" * 64
SAVER, MACS, DENIED, HELPER = "S" * 44, "M" * 44, "D" * 44, "H" * 44
ROBOT = "19e953430d5f4c46f5bcab99daad39ab327c839b"
SERVERS = "db2877d567a07184696929c1bbbd5250199a4718"


class Web(BaseHTTPRequestHandler):
    fresh, robot, indexer, servers = 10, ROBOT, "1" * 40, SERVERS

    def log_message(self, *a):
        pass

    def do_GET(self):
        p, x = self.path, None
        if p.startswith("/feed"):  # it answers while its job runs
            x = {"markets": {str(i): {"ageMs": 900} for i in range(Web.fresh)}} if (Web.world / "job-com.percolator.livetest-feed").exists() else None
        elif "/token?" in p:
            x = {"token": "t"}
        elif "/manifests/" in p:
            x = {"config": {"digest": "sha256:c" + p[-1]}}
        elif "/blobs/" in p:
            x = {"config": {"Labels": {"perc.orders.sha": Web.servers, "perc.price.sha": Web.robot if p.endswith("2") else "a88337c9" + "0" * 32, "perc.indexer.sha": "1" * 40 if p.endswith("2") else Web.indexer}}}
        elif p.startswith("/mac/"):
            x = standin.server_page(int(p.rsplit("/", 1)[1]) - 24851, False)
        elif p.startswith("/public/"):
            x = standin.server_page(int(p.rsplit("/", 1)[1]) - 1, True)
        elif "/dns_records?" in p:
            x = {"result": [{"id": re.search(r"devnet-price-(\d)", p)[1]}]}
        elif p.startswith("/cf/zones?"):
            x = {"result": [{"id": "zone"}]}
        self.answer(x)

    def do_PATCH(self):
        to = json.loads(self.rfile.read(int(self.headers["content-length"])))["content"]
        (standin.W / f"dns-{self.path.rsplit('/', 1)[1]}").write_text(to)
        self.answer({"result": {}})

    def answer(self, x):
        body = json.dumps(x).encode()
        self.send_response(200 if x else 404)
        self.send_header("content-length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


class Move(unittest.TestCase):
    limit = 180  # seconds a step may take; the rehearsal with real containers gives more

    def setUp(self):
        self.w = standin.W = pathlib.Path(tempfile.mkdtemp())
        self.addCleanup(self.clean)
        Web.world = self.w
        Web.fresh, Web.robot, Web.indexer, Web.servers = 10, ROBOT, "1" * 40, SERVERS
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
        robots = home / "robots-19e95343"
        for d in (self.agents, self.run_dir, robots):
            d.mkdir(parents=True)
        (robots / "HEAD").write_text(ROBOT + "\n")
        self.env = {**os.environ, "WORLD": str(self.w), "STEP_HOME": str(home), "STEP_WAIT": "0.02", "STEP_REGISTRY": base, "ECS_FEED": base + "/feed", "PYTHONDONTWRITEBYTECODE": "1", "STEP_CF": base + "/cf", "STEP_PUBLIC": base + "/public/{n}", "STEP_MAC": base + "/mac/{port}",
                    "STEP_AWSCLI": f"{sys.executable} {HERE}/standin_ecs.py aws", "STEP_LAUNCHCTL": f"{sys.executable} {HERE}/standin_ecs.py launchctl"}
        tds, services, tasks = {}, {}, {}
        for i, k in enumerate("ab"):
            arn = f"arn:aws:ecs:eu-west-2:0:task-definition/percolator-devnet-seat-{k}:1"
            tds[arn] = {"taskDefinitionArn": arn, "revision": 1, "status": "ACTIVE", "registeredAt": 1, "compatibilities": ["FARGATE"], "requiresAttributes": [], "family": f"percolator-devnet-seat-{k}", "executionRoleArn": f"role-{k}", "networkMode": "awsvpc",
                        "cpu": "256", "memory": "2048", "requiresCompatibilities": ["FARGATE"], "placementConstraints": [], "volumes": [{"name": "keep", "efsVolumeConfiguration": {"fileSystemId": f"fs-{k}"}}], "runtimePlatform": {"cpuArchitecture": "ARM64"},
                        "containerDefinitions": [{"name": "seat", "image": IMG + OLD, "environment": [{"name": "LIVE", "value": "off"}, {"name": "ORDERS", "value": "dry"}, {"name": "SEAT_IDX", "value": str(i + 1)}, {"name": "ORDERS_PEERS", "value": ",".join(f"wss://devnet-price-{n}.percolator.trade" for n in (1, 2, 3))}],
                                                  "secrets": [{"name": "TUNNEL_TOKEN", "valueFrom": f"arn:aws:ssm:x/seat-{k}-tunnel-token"}, {"name": "PUSHFEED_KEYPAIR", "valueFrom": f"arn:aws:ssm:x/seat-{k}-keypair"}]}]}
            services[k] = {"td": arn, "good": arn, "desired": 1, "state": "COMPLETED"}
            tasks[f"t00{i}{k}"] = {"k": k, "td": arn, "status": "RUNNING", "at": 0, "looks": 9}
        arn, par = "arn:aws:ecs:eu-west-2:0:task-definition/percolator-devnet-one:1", "arn:aws:ssm:eu-west-2:0:parameter/percolator-devnet/"
        tds[arn] = {**tds["arn:aws:ecs:eu-west-2:0:task-definition/percolator-devnet-seat-a:1"], "taskDefinitionArn": arn, "family": "percolator-devnet-one", "cpu": "512", "executionRoleArn": "arn:aws:iam::0:role/percolator-devnet-one-exec",
                    "containerDefinitions": [{"name": "stack", "image": IMG + OLD, "environment": [{"name": n, "value": v} for n, v in (("LIVE", "on"), ("KEEPER", "saver"), ("KEEPER_PUBKEY", SAVER), ("KEEPER_KEYS", f"{SAVER},{MACS}"), ("DENY_PUBKEYS", DENIED))],
                                              "secrets": [{"name": "KEEPER_KEYPAIR", "valueFrom": par + "keeper-keypair"}, {"name": "SAVER_RPC_URL", "valueFrom": par + "saver-rpc-url"}]}]}
        services["e"] = {"td": arn, "good": arn, "desired": 1, "state": "COMPLETED"}
        tasks["t002e"] = {"k": "e", "td": arn, "status": "RUNNING", "at": 0, "looks": 9}
        policy = {"Version": "2012-10-17", "Statement": [{"Effect": "Allow", "Action": ["ssm:GetParameters"], "Resource": [par + "keeper-keypair", par + "saver-rpc-url"]}, {"Effect": "Allow", "Action": ["logs:PutLogEvents"], "Resource": ["logs"]}]}
        (self.w / "ecs.json").write_text(json.dumps({"tds": tds, "services": services, "tasks": tasks, "policy": policy, "parameters": ["/percolator-devnet/helper-keypair"]}))
        run, tunnels = home / "leanmig/lanes/live-test-1225/svc/run", home / ".config/percolator-cloudflare"
        run.mkdir(parents=True)
        tunnels.mkdir(parents=True)
        for n in range(3):
            (run / f"orders-bundle.{n}").write_text("orders-server-35.mjs\n")
            (run / f"orders-extra.{n}.json").write_text('{"via":"x"}')
        for f, text in (("api.token", "t"), ("devnet-launch-mac.id", "mac"), *((f"aws-price-{n}.token", base64.b64encode(json.dumps({"t": f"aws{n}"}).encode()).decode()) for n in (2, 3))):
            (tunnels / f).write_text(text)
        for name, args in [(f"com.percolator.pushfeed2-p{n}", ["/bin/bash", str(robots / "pusher-run.sh"), str(n)]) for n in range(3)] + [("com.percolator.livetest-feed", ["/bin/bash", "feed.sh"]), ("com.percolator.livetest-servers-watch", ["watch"])] + [(f"com.percolator.livetest-orders{n}", ["orders.sh", str(n)]) for n in range(3)]:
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
        r = subprocess.run([sys.executable, str(self.root / "aws/scripts/ecs.py"), *args], env={**self.env, **extra}, capture_output=True, text=True, timeout=self.limit)
        broken = self.w / "broken"
        self.assertFalse(broken.exists(), (broken.read_text() if broken.exists() else "") + r.stdout + r.stderr)
        return r.returncode, r.stdout + r.stderr

    def seat(self, k):
        w = json.loads((self.w / "ecs.json").read_text())
        s = w["services"][k]
        td = w["tds"][s["td"]]["containerDefinitions"][0]
        return {**{e["name"]: e["value"] for e in td["environment"]}, "image": td["image"], "desired": s["desired"]}

    def mac(self, n, what="pushfeed2-p"):
        return (self.w / f"job-com.percolator.{what}{n}").exists()

    def servers(self):
        """where each order server signs, and who hears whom"""
        return ["mac" if self.mac(n, "livetest-orders") else "aws" if n and self.seat("ab"[n - 1])["ORDERS"] == "live" else "none" for n in range(3)], [(standin.server_page(n, True) or {}).get("peers") for n in range(3)]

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

    def refuse(self, job, times):
        (self.w / f"refuse-com.percolator.{job}").write_text(str(times))

    def feed_is(self, on):
        return self.assertEqual((self.w / "job-com.percolator.livetest-feed").exists(), on)

    def test_launchd_refuses_the_feed_at_first(self):
        """error 5 while the old job is not quite gone: council fastread-aws-1231, SERIOUS 1"""
        for which, times in (("one", 1), ("all", 5)):
            self.refuse("livetest-feed", times)
            code, out = self.step("feed", which)
            self.assertEqual(code, 0, out)
            self.feed_is(True)

    def test_the_feed_that_stays_off_is_said_loudly_and_started_by_the_same_step(self):
        self.refuse("livetest-feed", 999)
        code, out = self.step("feed", "one")
        self.assertEqual(code, 3, out)
        self.assertIn("THE MAC'S FEED IS OFF", out)
        self.feed_is(False)
        self.assertIn("THE MAC'S FEED IS OFF", self.step("look")[1])
        self.refuse("livetest-feed", 0)
        for which in ("one", "all"):
            code, out = self.step("feed", which)
            self.assertEqual(code, 0, out)
            self.feed_is(True)
        self.assertNotIn("FEED IS OFF", self.step("look")[1])

    def test_the_feed_killed_after_each_of_its_changes(self):
        for n in range(1, 9):
            (self.w / "cut").write_text(str(n))
            code, out = self.step("feed", "one", FAKE_CUT="1")
            if code == 0:
                break
            self.assertEqual(self.step("feed", "one")[0], 0)
            self.feed_is(True)
            self.assertEqual(self.step("feed", "all")[0], 0)
        self.assertEqual(n, 3)

    def test_launchd_refuses_a_robot_at_first(self):
        self.prepared()
        self.assertEqual(self.step("robot-live", "a")[0], 0)
        self.refuse("pushfeed2-p1", 4)
        code, out = self.step("robot-back", "a")
        self.assertEqual((code, self.mac(1)), (0, True), out)

    def test_the_emergency_stop(self):
        self.prepared()
        self.assertEqual(self.step("robot-live", "a")[0], 0)
        code, out = self.step("stop")
        self.assertEqual((code, self.seat("a")["desired"], self.seat("b")["desired"]), (0, 0, 0), out)
        self.assertEqual(self.step("start")[0], 0)
        self.assertEqual(self.seat("a")["LIVE"], "on")

    def test_back_from_the_emergency_stop(self):
        """the seat is down after `stop`: its settings are made dry before the Mac's robot starts"""
        self.prepared()
        self.assertEqual(self.step("robot-live", "a")[0], 0)
        self.assertEqual(self.step("stop")[0], 0)
        n = self.calls()
        self.assertEqual((self.step("robot-image", OLD)[0], self.calls()), (2, n), "no new image for a seat that is down")
        code, out = self.step("robot-back", "a")
        self.assertEqual((code, self.seat("a")["LIVE"], self.seat("a")["desired"], self.mac(1)), (0, "off", 1, True), out)

    def cut_everywhere(self, name, *before, start=False):
        """`name a` is killed after its first change, after its second, and so on until it gets through. Each time ECS goes on by itself, with `start` tried too, and robot-back has to
        bring everything back; whoever starts to sign beside the other side fails the step (step())"""
        self.prepared()
        for n in range(1, 30):
            for a in before:
                code, out = self.step(*a)
                self.assertEqual(code, 0, out)
            (self.w / "cut").write_text(str(n))
            code, out = self.step(name, "a", FAKE_CUT="1")
            if code == 0:
                break
            self.assertEqual(code, -signal.SIGKILL, out)
            for _ in range(4):
                self.step("look")
            if start:
                self.assertIn(self.step("start")[0], (0, 2))
            code, out = self.step("robot-back", "a")
            self.assertEqual((code, self.seat("a")["LIVE"], self.seat("a")["desired"], self.mac(1)), (0, "off", 1, True), f"cut after change {n}\n{out}")
        return n - 1

    def test_the_move_killed_after_each_of_its_changes(self):
        self.assertEqual(self.cut_everywhere("robot-live"), 4)

    def test_the_move_killed_and_then_start(self):
        self.assertEqual(self.cut_everywhere("robot-live", start=True), 4)

    def test_the_way_back_killed_after_each_of_its_changes(self):
        self.assertEqual(self.cut_everywhere("robot-back", ("robot-live", "a")), 6)

    def test_the_way_back_killed_and_then_start(self):
        self.assertEqual(self.cut_everywhere("robot-back", ("robot-live", "a"), start=True), 6)

    def robots_away(self, *seats):
        self.prepared()
        for k in seats:
            code, out = self.step("robot-live", k)
            self.assertEqual(code, 0, out)

    def test_the_servers_move_and_come_back(self):
        self.robots_away("a", "b")
        for k, want in (("a", ["mac", "aws", "mac"]), ("b", ["mac", "aws", "aws"])):
            code, out = self.step("servers-live", k)
            self.assertEqual((code, self.servers(), self.seat(k)["LIVE"], self.mac("servers-watch", "livetest-")), (0, (want, [2, 2, 2]), "on", False), out)
        n = self.calls()
        self.assertEqual((self.step("servers-live", "a")[0], self.calls()), (0, n), "again is no harm")
        self.assertEqual((self.step("robot-image", NEW)[0], self.calls()), (2, n), "a new image for a signing server is another step")
        for k, want in (("b", ["mac", "aws", "mac"]), ("a", ["mac", "mac", "mac"])):
            code, out = self.step("servers-back", k)
            self.assertEqual((code, self.servers(), self.seat(k)["LIVE"], self.seat(k)["desired"]), (0, (want, [2, 2, 2]), "on", 1), out)
        self.assertFalse((self.w / "dry-behind-its-name").exists(), "a seat that fills nothing ran while the name still led to it")
        self.assertTrue(self.mac("servers-watch", "livetest-"))
        self.assertEqual([json.loads((self.w / f"home/leanmig/lanes/live-test-1225/svc/run/orders-extra.{n}.json").read_text()) for n in range(3)], [{"via": "x"}] * 3)
        self.assertEqual(self.step("servers-back", "a")[0], 0, "again is no harm")

    def test_signing_servers_get_a_new_image(self):
        """both come back to the Mac, which has the new file by then; the image; both go out again. step() looks after each for a key in two places; that two servers trade all the time is seen in rehearse/servers.py"""
        third = "sha256:" + "3" * 63 + "2"
        self.robots_away("a", "b")
        for k in "ab":
            self.assertEqual(self.step("servers-live", k)[0], 0)
        run = self.w / "home/leanmig/lanes/live-test-1225/svc/run"
        for n in range(3):
            (run / f"orders-bundle.{n}").write_text("orders-server-slim2.mjs\n")
        for args, want in ((("servers-back", "b"), ["mac", "aws", "mac"]), (("servers-back", "a"), ["mac"] * 3), (("robot-image", third), ["mac"] * 3), (("servers-live", "a"), ["mac", "aws", "mac"]), (("servers-live", "b"), ["mac", "aws", "aws"])):
            code, out = self.step(*args)
            self.assertEqual((code, self.servers(), [self.seat(k)["LIVE"] for k in "ab"]), (0, (want, [2, 2, 2]), ["on", "on"]), out)
        self.assertEqual([self.seat(k)["image"] for k in "ab"], [IMG + third] * 2)

    def test_the_macs_servers_restart_one_after_the_other(self):
        self.env["FAKE_SLOW_END"] = "1"
        self.robots_away("a", "b")
        for args in (("servers-live", "a"), ("servers-live", "b"), ("servers-back", "b"), ("servers-back", "a")):  # step() looks into "broken"
            code, out = self.step(*args)
            self.assertEqual(code, 0, out)

    def test_the_robot_goes_on_when_the_macs_server_does_not_come(self):
        self.robots_away("a")
        self.assertEqual(self.step("servers-live", "a")[0], 0)
        (self.w / "refuse-com.percolator.livetest-orders1").write_text("999")
        code, out = self.step("servers-back", "a")
        self.assertEqual((code, self.seat("a")["ORDERS"], self.seat("a")["LIVE"], self.seat("a")["desired"]), (3, "dry", "on", 1), out)
        (self.w / "refuse-com.percolator.livetest-orders1").unlink()
        code, out = self.step("servers-back", "a")
        self.assertEqual((code, self.servers()), (0, (["mac"] * 3, [2, 2, 2])), out)

    def test_a_server_is_refused_and_nothing_changed(self):
        self.prepared()
        n = self.calls()
        code, out = self.step("servers-live", "a")
        self.assertEqual((code, self.calls()), (2, n), "the robot first")
        self.assertIn("robot-live a", out)
        self.assertEqual(self.step("robot-live", "a")[0], 0)
        n, run = self.calls(), self.w / "home/leanmig/lanes/live-test-1225/svc/run"
        Web.servers = "9" * 40
        self.assertEqual((self.step("servers-live", "a")[0], self.calls()), (2, n), "other servers in the image")
        Web.servers = SERVERS
        self.assertEqual((self.step("servers-live", "a", FAKE_BLIND_SERVER="1")[0], self.calls()), (2, n), "fewer markets than the Mac's")
        (run / "orders-bundle.2").write_text("orders-server-34.mjs\n")
        self.assertEqual((self.step("servers-live", "a")[0], self.calls()), (2, n), "a Mac's server that signs nothing with it")
        (run / "orders-bundle.2").write_text("orders-server-35.mjs\n")
        subprocess.run([sys.executable, str(HERE / "standin_ecs.py"), "launchctl", "bootout", "gui/1/com.percolator.livetest-orders2"], env=self.env, check=True)
        code, out = self.step("servers-live", "a")
        self.assertEqual((code, self.calls(), self.mac(1, "livetest-orders")), (2, n, True), out)
        self.assertIn("order server 3 does not trade", out)

    def test_a_server_that_does_not_take_over_gives_the_key_back(self):
        self.robots_away("a")
        (self.w / "deaf").write_text("")
        for extra in ({}, {"FAKE_BAD_ORDERS": "1"}):
            code, out = self.step("servers-live", "a", **extra)
            self.assertEqual((code, self.servers(), self.seat("a")["ORDERS"], self.seat("a")["LIVE"]), (3, (["mac"] * 3, [2, 2, 2]), "dry", "on"), out)
            self.assertIn("trades again", out)

    def test_the_size_of_a_seat_that_works(self):
        size = lambda k: (lambda w: w["tds"][w["services"][k]["td"]]["cpu"])(json.loads((self.w / "ecs.json").read_text()))
        self.robots_away("a", "b")
        n = self.calls()
        subprocess.run([sys.executable, str(HERE / "standin_ecs.py"), "launchctl", "bootout", "gui/1/com.percolator.pushfeed2-p0"], env=self.env, check=True)
        self.assertEqual((self.step("seat-size", "a", "512")[0], self.calls()), (2, n), "robot 0 is away")
        subprocess.run([sys.executable, str(HERE / "standin_ecs.py"), "launchctl", "bootstrap", "gui/1", str(self.agents / "com.percolator.pushfeed2-p0.plist")], env=self.env, check=True)
        for k in "ab":
            code, out = self.step("servers-live", k)
            self.assertEqual(code, 0, out)
        for bad in (("a", "1024"), ("c", "512"), ("a",)):
            self.assertEqual(self.step("seat-size", *bad)[0], 2)
        code, out = self.step("seat-size", "a", "512", FAKE_BAD_SIZE="1")
        self.assertEqual((code, size("a")), (3, "256"), out)
        for k, cpu in (("a", "512"), ("b", "512"), ("a", "256")):
            code, out = self.step("seat-size", k, cpu)
            self.assertEqual((code, size(k), self.servers(), self.seat(k)["LIVE"]), (0, cpu, (["mac", "aws", "aws"], [2, 2, 2]), "on"), out)

    def test_launchd_refuses_a_server_at_first(self):
        self.robots_away("a")
        self.assertEqual(self.step("servers-live", "a")[0], 0)
        self.refuse("livetest-orders1", 3)
        code, out = self.step("servers-back", "a")
        self.assertEqual((code, self.servers()), (0, (["mac"] * 3, [2, 2, 2])), out)

    def test_a_server_of_the_mac_that_does_not_end_keeps_its_key(self):
        self.robots_away("a")
        code, out = self.step("servers-live", "a", FAKE_ROBOT_STAYS="1")
        self.assertEqual((code, self.seat("a")["ORDERS"]), (3, "dry"), out)

    def test_the_emergency_stop_with_servers(self):
        self.robots_away("a")
        self.assertEqual(self.step("servers-live", "a")[0], 0)
        self.assertEqual(self.step("stop")[0], 0)
        for x in (["enable", "gui/1/com.percolator.livetest-orders1"], ["bootstrap", "gui/1", str(self.agents / "com.percolator.livetest-orders1.plist")]):
            subprocess.run([sys.executable, str(HERE / "standin_ecs.py"), "launchctl", *x], env=self.env, check=True)
        n = self.calls()
        self.assertEqual((self.step("start")[0], self.calls()), (2, n), "the Mac's server has the key")
        code, out = self.step("servers-back", "a")
        self.assertEqual((code, self.servers(), self.seat("a")["LIVE"], self.seat("a")["desired"]), (0, (["mac"] * 3, [2, 2, 2]), "on", 1), out)

    def test_servers_back_waits_for_the_public_name(self):
        self.robots_away("a", "b")
        for k in "ab":
            code, out = self.step("servers-live", k)
            self.assertEqual(code, 0, out)
        (self.w / "name-late").write_text("6")
        for k, left in (("a", ["mac", "mac", "aws"]), ("b", ["mac"] * 3)):  # the stand-in for launchctl says it when a server is restarted while a name is still away
            code, out = self.step("servers-back", k)
            self.assertEqual((code, self.servers()), (0, (left, [2, 2, 2])), out)

    def test_servers_back_when_the_public_name_stays_away(self):
        self.robots_away("a")
        self.assertEqual(self.step("servers-live", "a")[0], 0)
        (self.w / "name-late").write_text("1000000")
        code, out = self.step("servers-back", "a")
        self.assertEqual((code, self.seat("a")["ORDERS"], self.seat("a")["LIVE"], self.seat("a")["desired"], self.mac(1, "livetest-orders")), (3, "dry", "on", 1, True), out)
        (self.w / "name-late").unlink()
        code, out = self.step("servers-back", "a")
        self.assertEqual((code, self.servers()), (0, (["mac"] * 3, [2, 2, 2])), out)

    def server_cuts(self, part, name, *before):
        """as cut_everywhere, for the servers; part 0 of 2 takes the even places"""
        self.robots_away("a")
        for n in range(1 + part, 60, 2):
            for a in before:
                code, out = self.step(*a)
                self.assertEqual(code, 0, out)
            (self.w / "cut").write_text(str(n))
            code, out = self.step(name, "a", FAKE_CUT="1")
            if code == 0:
                return n
            self.assertEqual(code, -signal.SIGKILL, out)
            for _ in range(4):
                self.step("look")
            code, out = self.step("servers-back", "a")
            self.assertEqual((code, self.servers(), self.seat("a")["ORDERS"], self.seat("a")["LIVE"], self.seat("a")["desired"]), (0, (["mac"] * 3, [2, 2, 2]), "dry", "on", 1), f"cut after change {n}\n{out}")

    def test_servers_live_killed_odd(self):
        self.assertGreaterEqual(self.server_cuts(0, "servers-live"), 7)

    def test_servers_live_killed_even(self):
        self.assertGreaterEqual(self.server_cuts(1, "servers-live"), 6)

    def test_servers_back_killed_odd(self):
        self.assertGreaterEqual(self.server_cuts(0, "servers-back", ("servers-live", "a")), 7)

    def test_servers_back_killed_even(self):
        self.assertGreaterEqual(self.server_cuts(1, "servers-back", ("servers-live", "a")), 6)

    def test_start_refuses_while_the_mac_has_the_key(self):
        self.prepared()
        self.assertEqual(self.step("robot-live", "a")[0], 0)
        self.assertEqual(self.step("stop")[0], 0)
        for x in (["enable", "gui/1/com.percolator.pushfeed2-p1"], ["bootstrap", "gui/1", str(self.agents / "com.percolator.pushfeed2-p1.plist")]):
            subprocess.run([sys.executable, str(HERE / "standin_ecs.py"), "launchctl", *x], env=self.env, check=True)
        n = self.calls()
        self.assertEqual((self.step("start")[0], self.calls()), (2, n))

    def state(self, **put):
        w = json.loads((self.w / "ecs.json").read_text())
        if put:
            (self.w / "ecs.json").write_text(json.dumps({**w, **put}))
        return w

    def helper_ready(self):
        for a in (("main-image", NEW), ("helper-allow",)):
            code, out = self.step(*a)
            self.assertEqual(code, 0, out)

    def test_the_helper_all_the_way_and_back(self):
        before, policy = self.seat("e"), self.state()["policy"]
        self.helper_ready()
        now = self.state()["policy"]
        self.assertEqual(now["Statement"][1:], policy["Statement"][1:])
        self.assertEqual([x.rsplit("/", 1)[1] for x in now["Statement"][0]["Resource"]], ["helper-keypair", "keeper-keypair", "saver-rpc-url"])
        code, out = self.step("helper-on", HELPER)
        self.assertEqual((code, self.seat("e")["HELPER_LIVE"], self.seat("e")["LIVE"], self.seat("e")["KEEPER_KEYS"]), (0, "off", "on", f"{SAVER},{MACS},{HELPER}"), out)
        code, out = self.step("helper-live")
        self.assertEqual((code, self.seat("e")["HELPER_LIVE"]), (0, "on"), out)
        code, out = self.step("helper-back")
        self.assertEqual((code, self.seat("e")), (0, {**before, "image": IMG + NEW}), out)
        w = self.state()
        self.assertNotIn("HELPER_KEYPAIR", [x["name"] for x in w["tds"][w["services"]["e"]["td"]]["containerDefinitions"][0]["secrets"]])
        self.assertEqual([(self.seat(k)["image"], self.seat(k)["LIVE"]) for k in "ab"], [(IMG + OLD, "off")] * 2, "the seats are not touched")

    def test_the_helper_is_refused_and_nothing_changed(self):
        n = self.calls()
        self.assertEqual((self.step("helper-on", HELPER)[0], self.calls()), (2, n), "the role may not read its key")
        self.assertEqual(self.step("helper-allow")[0], 0)
        for key in (SAVER, MACS, DENIED, "no address"):
            self.assertEqual((self.step("helper-on", key)[0], self.calls()), (2, n), key)
        self.assertEqual((self.step("helper-live")[0], self.calls()), (2, n), "there is none")
        self.state(parameters=[])
        self.assertEqual((self.step("helper-on", HELPER)[0], self.calls()), (2, n), "no parameter: the indexer would go down with it")

    def test_a_blind_helper_goes_away_again(self):
        self.helper_ready()
        was = self.seat("e")
        code, out = self.step("helper-on", HELPER, FAKE_BLIND="1")
        self.assertEqual((code, self.seat("e")), (3, was), out)
        self.assertIn("as before again", out)

    def plan_of(self, change=lambda k, td: None, only="eab", stopped=""):
        """an offline plan as tofu writes it, of a file that says what runs now, but for `change`"""
        w, rows = self.state(), []
        for k in only:
            td = json.loads(json.dumps(w["tds"][w["services"][k]["td"]]))
            box = td["containerDefinitions"][0]
            for e in box["environment"]:
                if e["name"].endswith("_GZ_B64"):  # the same text, packed to other bytes
                    e["value"] = base64.b64encode(gzip.compress(gzip.decompress(base64.b64decode(e["value"])), 1, mtime=7)).decode()
            box["environment"].reverse()
            change(k, td)
            rows.append({"address": "aws_ecs_task_definition.stack" if k == "e" else f'aws_ecs_task_definition.seat["{k}"]', "change": {"after": {
                "cpu": td["cpu"], "memory": td["memory"], "volume": [{"name": v["name"]} for v in td["volumes"]], "container_definitions": json.dumps(td["containerDefinitions"])}}})
            rows.append({"address": "aws_ecs_service.stack" if k == "e" else f"aws_ecs_service.seat_{k}[0]", "change": {"after": {"desired_count": 0 if k in stopped else 1}}})
        (self.w / "plan.json").write_text(json.dumps({"resource_changes": rows}))
        return {"ECS_PLAN": str(self.w / "plan.json")}

    def test_the_file_is_what_runs(self):
        self.prepared()
        self.helper_ready()
        self.assertEqual(self.step("helper-on", HELPER)[0], 0)
        w = self.state()
        for td in w["tds"].values():
            td["containerDefinitions"][0].update(cpu=0, portMappings=[], volumesFrom=[], systemControls=[])  # ECS adds these by itself
        (self.w / "ecs.json").write_text(json.dumps(w))
        plan, n = self.plan_of(lambda k, td: [td["containerDefinitions"][0].pop(x) for x in ("cpu", "portMappings", "volumesFrom", "systemControls")]), self.calls()
        code, out = self.step("file-check", **plan)
        self.assertEqual((code, self.calls()), (0, n), out)
        self.assertIn("devnet.tfvars is what runs", out)

    def test_the_file_is_not_what_runs(self):
        self.prepared()
        self.helper_ready()
        self.assertEqual(self.step("robot-live", "a")[0], 0)

        def setting(seat, name, value):
            def change(k, td):
                if k == seat:
                    box = td["containerDefinitions"][0]
                    box["environment"] = [e for e in box["environment"] if e["name"] != name] + ([{"name": name, "value": value}] if value is not None else [])
            return change

        def key(k, td):
            if k == "e":
                td["containerDefinitions"][0]["secrets"].append({"name": "HELPER_KEYPAIR", "valueFrom": "arn:aws:ssm:eu-west-2:0:parameter/percolator-devnet/helper-keypair"})
        n = self.calls()
        for change, said in ((setting("a", "LIVE", "off"), "seat-a, setting LIVE: runs on, the file says off"), (setting("b", "ORDERS", None), "seat-b, setting ORDERS: runs dry, the file says nothing"),
                             (lambda k, td: td.update(cpu="1024"), "seat-b, cpu"), (lambda k, td: td["containerDefinitions"][0].update(image=IMG + OLD), "seat-a, seat's image"),
                             (setting("a", "MANIFEST_MORE_GZ_B64", base64.b64encode(gzip.compress(b"another")).decode()), "MANIFEST_MORE_GZ_B64"), (key, "secret HELPER_KEYPAIR"),
                             (setting("e", "KEEPER_KEYS", SAVER), "setting KEEPER_KEYS"), (lambda k, td: td["volumes"].clear(), "volumes")):
            code, out = self.step("file-check", **self.plan_of(change))
            self.assertEqual((code, self.calls()), (2, n), out)
            self.assertIn(said, out)
        code, out = self.step("file-check", **self.plan_of())
        self.assertEqual(code, 2, "the role may read a key that the file's task does not ask for: " + out)
        self.assertIn("helper-keypair", out)
        self.assertEqual(self.step("file-check", **self.plan_of(only="ea"))[0], 2, "a seat that the file does not have")

    def test_a_file_that_would_stop_a_task(self):
        for k, name in (("e", "one"), ("a", "seat-a"), ("b", "seat-b")):
            code, out = self.step("file-check", **self.plan_of(stopped=k))
            self.assertEqual(code, 2, out)
            self.assertIn(f"{name}, tasks: runs 1, the file says 0", out)

    def test_a_key_more_to_watch_waits_and_a_stopped_seat_does_not(self):
        def more(k, td):
            for e in td["containerDefinitions"][0]["environment"]:
                if e["name"] == "KEEPER_KEYS":
                    e["value"] += "," + HELPER
        code, out = self.step("file-check", **self.plan_of(more))
        self.assertEqual(code, 0, out)
        self.assertIn("1 keys more", out)
        self.assertEqual(self.step("stop")[0], 0)
        code, out = self.step("file-check", **self.plan_of(more))
        self.assertEqual(code, 2, out)
        self.assertIn("seat-a, tasks: runs 0, the file says 1", out)

    def test_new_program_hashes_come_with_the_next_image(self):
        file = lambda sha, id="P": json.dumps({"programs": {"core": {"id": id, "sha256": sha, "len": len(sha)}}, "dex": "D"})
        pack = lambda t: base64.b64encode(gzip.compress(t.encode())).decode()
        first, second = "stack-manifest.public.json", "stack-manifest.earlier.public.json"
        put = lambda name, text: (self.root / "hosts/manifest/devnet2" / name).write_text(text)
        text = lambda k, n: gzip.decompress(base64.b64decode(self.seat(k)[n])).decode()
        w = self.state()
        for k in "eab":
            box = w["tds"][w["services"][k]["td"]]["containerDefinitions"][0]
            box["environment"] += [{"name": "MANIFEST_GZ_B64", "value": pack(file("old"))}] + ([] if k == "e" else [{"name": "MANIFEST_MORE_GZ_B64", "value": pack(file("old"))}])
        (self.w / "ecs.json").write_text(json.dumps(w))

        def says(new):
            def change(k, td):
                for e in td["containerDefinitions"][0]["environment"]:
                    if e["name"].startswith("MANIFEST"):
                        e["value"] = pack(new)
            return change
        # another hash waits, another address does not
        code, out = self.step("file-check", **self.plan_of(says(file("newer"))))
        self.assertEqual((code, out.count("the file names other hashes of programs")), (0, 5), out)
        code, out = self.step("file-check", **self.plan_of(says(file("newer", "Q"))))
        self.assertEqual(code, 2, out)
        self.assertIn("setting MANIFEST_GZ_B64: runs another text", out)
        put(first, file("newer"))
        put(second, file("newer"))
        for a in (("main-image", NEW), ("robot-image", NEW)):
            code, out = self.step(*a)
            self.assertEqual(code, 0, out)
        self.assertEqual([text("e", "MANIFEST_GZ_B64")] + [text(k, n) for k in "ab" for n in ("MANIFEST_GZ_B64", "MANIFEST_MORE_GZ_B64")], [file("newer")] * 5)
        # a file with another address is no matter of a new image
        put(first, file("newest", "Q"))
        self.assertEqual(self.step("main-image", "sha256:" + "3" * 63 + "2")[0], 0)
        self.assertEqual(text("e", "MANIFEST_GZ_B64"), file("newer"))

    def test_the_main_image_keeps_its_indexer(self):
        Web.indexer = "9" * 40
        n = self.calls()
        self.assertEqual((self.step("main-image", NEW)[0], self.calls()), (2, n))

    # ---- another indexer: image and copy of the database, together --------------------------------------------------------------------------------
    NEW_COPY = "lean-" + "1" * 8 + ".sqlite"  # NEW holds indexer 1111...
    OLD_COPY = "lean-aaaaaaaa.sqlite"

    def with_database(self, copies=(NEW_COPY,)):
        """the main task has settings of its database copy, and the bucket holds `copies` beside it"""
        text = f'"dbs":\n- "path": "/data/indexer/lean.sqlite"\n  "replica":\n    "bucket": "percolator-devnet-indexer-0"\n    "path": "{self.OLD_COPY}"\n    "type": "s3"\n'
        w = self.state()
        w["tds"][w["services"]["e"]["td"]]["containerDefinitions"][0]["environment"].append({"name": "LITESTREAM_GZ_B64", "value": base64.b64encode(gzip.compress(text.encode())).decode()})
        w["copies"] = list(copies)
        (self.w / "ecs.json").write_text(json.dumps(w))
        return text

    def database(self):
        return gzip.decompress(base64.b64decode(self.seat("e")["LITESTREAM_GZ_B64"])).decode()

    def test_a_new_indexer_gets_its_own_copy_and_back(self):
        text, before = self.with_database(), self.seat("e")
        code, out = self.step("indexer-new", NEW, self.NEW_COPY)
        self.assertEqual((code, self.seat("e")["image"], self.database()), (0, IMG + NEW, text.replace(self.OLD_COPY, self.NEW_COPY)), out)
        self.assertEqual({n: v for n, v in self.seat("e").items() if n not in ("image", "LITESTREAM_GZ_B64")}, {n: v for n, v in before.items() if n not in ("image", "LITESTREAM_GZ_B64")})
        self.assertEqual((self.seat("a")["image"], self.seat("b")["image"]), (IMG + OLD, IMG + OLD))
        n = self.calls()
        self.assertEqual((self.step("indexer-new", NEW, self.NEW_COPY)[0], self.calls()), (0, n))
        # what was set since stays through the way back
        for a in (("helper-allow",), ("helper-on", HELPER)):
            code, out = self.step(*a)
            self.assertEqual(code, 0, out)
        code, out = self.step("indexer-back")
        self.assertEqual((code, self.seat("e")["image"], self.database(), self.seat("e")["HELPER"]), (0, IMG + OLD, text, "on"), out)
        self.back_refused(("1111", self.OLD_COPY))
        code, out = self.step("indexer-new", NEW, self.NEW_COPY)
        self.assertEqual((code, self.seat("e")["image"]), (0, IMG + NEW), out)

    def test_a_new_indexer_is_refused_and_nothing_changed(self):
        text = self.with_database(copies=())
        for args, why in ((("indexer-new", NEW, self.NEW_COPY), "there is no copy"), (("indexer-new", NEW, "lean-22222222.sqlite"), "is of another"),
                          (("indexer-new", "sha256:12", self.NEW_COPY), "indexer-new sha256"), (("indexer-new", NEW), "indexer-new sha256"), (("indexer-back",), "no record")):
            code, out = self.step(*args)
            self.assertEqual((code, self.calls(), self.database()), (2, [], text), out)
            self.assertIn(why, out)

    def test_a_task_without_one_copy_is_refused(self):
        code, out = self.step("indexer-new", NEW, self.NEW_COPY)  # no settings of a database copy at all
        self.assertEqual((code, self.calls()), (2, []), out)
        self.assertIn("no readable settings", out)

    def test_a_new_indexer_that_does_not_come_up_goes_back(self):
        text = self.with_database()
        code, out = self.step("indexer-new", NEW, self.NEW_COPY, FAKE_BAD_IMAGE=IMG + NEW)
        self.assertEqual((code, self.seat("e")["image"], self.database()), (3, IMG + OLD, text), out)
        self.back_refused(("1111", self.OLD_COPY))

    def test_back_from_two_indexer_steps_onto_one_copy(self):
        """another image with the same indexer went onto the new copy after the first: the way back undoes that last step, and says that the copy is still the new one"""
        self.with_database()
        third = "sha256:" + "3" * 64
        for a in (("indexer-new", NEW, self.NEW_COPY), ("indexer-new", third, self.NEW_COPY)):
            code, out = self.step(*a)
            self.assertEqual((code, self.seat("e")["image"]), (0, IMG + a[1]), out)
        code, out = self.step("indexer-back")
        self.assertEqual((code, self.pair(), "the copy is the same" in out), (0, ("2222", self.NEW_COPY), True), out)
        self.back_refused(("2222", self.NEW_COPY))

    def test_done_means_that_the_task_is_up(self):
        """indexer-back was cut off after the update, and the old image does not start: ECS goes back to the new pair. The same step again may not say DONE before that is known"""
        self.with_database()
        self.assertEqual(self.step("indexer-new", NEW, self.NEW_COPY)[0], 0)
        bad = {"FAKE_BAD_IMAGE": IMG + OLD}
        self.cut(2, "indexer-back", **bad)
        n = self.calls()
        code, out = self.step("indexer-back", **bad)  # it waits, and sees ECS take the old image back
        self.assertEqual((code, self.calls(), "DONE" in out, "back already" in out, "not seen to work" in out), (3, n, False, False, True), out)
        self.assertEqual(self.pair(), ("2222", self.NEW_COPY), "ECS went back")
        code, out = self.step("indexer-back")
        self.assertEqual((code, self.pair()), (0, ("1111", self.OLD_COPY)), out)

    def test_a_connection_lost_in_the_middle_is_told(self):
        """AWS can not be reached once the update is asked for: nobody put the task of before back, and the step may not say so"""
        text = self.with_database()
        (self.w / "lost").write_text("2")
        code, out = self.step("indexer-new", NEW, self.NEW_COPY, FAKE_LOST="1")
        self.assertEqual((code, "is not known" in out, "as before again" in out), (3, True, False), out)
        self.assertIn(f"{'2' * 12}, history {self.NEW_COPY}", self.step("look")[1])
        code, out = self.step("indexer-back")
        self.assertEqual((code, self.seat("e")["image"], self.database()), (0, IMG + OLD, text), out)

    def test_look_says_which_history_the_main_task_has(self):
        self.with_database()
        self.assertIn(f"main task: percolator-devnet-one:1, 1 of 1 running, {'1' * 12}, history {self.OLD_COPY}", self.step("look")[1])
        self.assertEqual(self.step("indexer-new", NEW, self.NEW_COPY)[0], 0)
        self.assertIn(f"{'2' * 12}, history {self.NEW_COPY}", self.step("look")[1])
        w = self.state()
        del w["services"]["e"]
        (self.w / "ecs.json").write_text(json.dumps(w))
        code, out = self.step("look")
        self.assertEqual((code, "main task: not known" in out, "the Mac's feed reads" in out), (0, True, True), out)

    def test_look_goes_on_after_an_answer_of_the_main_task_that_can_not_be_read(self):
        """the ninth and last time that look asks for a service it is the main task's: that answer arrives cut"""
        self.with_database()
        (self.w / "half").write_text("9")
        code, out = self.step("look", FAKE_HALF="describe-services")
        self.assertEqual((code, "main task: not known" in out, "the Mac's feed reads" in out, (self.w / "half").read_text()), (0, True, True, "0"), out)

    def test_the_indexer_step_cut_off_after_each_change(self):
        """killed after the registration, then after the update of the service: indexer-back and the step itself both work from there"""
        text = self.with_database()
        new = text.replace(self.OLD_COPY, self.NEW_COPY)
        for n, back in ((1, 2), (2, 0)):  # cut after the registration the running task was never touched: there is nothing to undo, and it says so
            (self.w / "cut").write_text(str(n))
            code, out = self.step("indexer-new", NEW, self.NEW_COPY, FAKE_CUT="1")
            self.assertEqual(code, -signal.SIGKILL, out)
            code, out = self.step("indexer-back")
            self.assertEqual((code, self.seat("e")["image"], self.database()), (back, IMG + OLD, text), out)
            code, out = self.step("indexer-new", NEW, self.NEW_COPY)
            self.assertEqual((code, self.seat("e")["image"], self.database()), (0, IMG + NEW, new), out)
            code, out = self.step("indexer-back")
            self.assertEqual((code, self.database()), (0, text), out)

    # ---- three releases of the indexer, A then B then C: the way back undoes the LAST step of this checkout where it took hold, and is refused everywhere else ----
    THIRD, COPY_C = "sha256:" + "3" * 64, "lean-" + "3" * 8 + ".sqlite"
    A, B, C = ("1" * 4, OLD_COPY), ("2" * 4, NEW_COPY), ("3" * 4, COPY_C)

    def pair(self):
        """the main task's image (its last 4 letters) and its copy"""
        return self.seat("e")["image"][-4:], re.search(r"lean-[0-9a-f]{8}\.sqlite", self.database())[0]

    def on_b(self):
        """B came the last time and runs; C waits in the bucket"""
        self.with_database(copies=(self.NEW_COPY, self.COPY_C))
        Web.indexer = "3" * 40
        code, out = self.step("indexer-new", NEW, self.NEW_COPY)
        self.assertEqual((code, self.pair()), (0, self.B), out)

    def cut(self, n, *args, **extra):
        (self.w / "cut").write_text(str(n))
        code, out = self.step(*args, FAKE_CUT="1", **extra)
        self.assertEqual(code, -signal.SIGKILL, out)

    def back_refused(self, pair, *words):
        """typed twice: nothing is changed, the task stays on that pair, no DONE, and the text names it and the command that looks"""
        for _ in range(2):
            n = self.calls()
            code, out = self.step("indexer-back")
            self.assertEqual((code, self.calls(), self.pair(), "DONE" in out), (2, n, pair, False), out)
            for word in (*words, "REFUSED, nothing changed", "ecs.py look", pair[0], pair[1]):
                self.assertNotIn("..", out.replace("...", ""))
                self.assertIn(word, out)

    def back_to(self, pair):
        code, out = self.step("indexer-back")
        self.assertEqual((code, self.pair(), "DONE indexer-back" in out), (0, pair, True), out)
        self.back_refused(pair)

    def way_on(self, pair):
        """the refusal names the whole command that leads to the older pair, and it does"""
        out = self.step("indexer-back")[1]
        then = re.search(r"ecs\.py (indexer-new sha256:[0-9a-f]{64} lean-[0-9a-f]{8}\.sqlite)", out)
        self.assertIsNotNone(then, out)
        code, out = self.step(*then[1].split())
        self.assertEqual((code, self.pair()), (0, pair), out)

    def at_home(self, pair):
        """the refusal says that it is back already, and a release further back is never its next step"""
        out = self.step("indexer-back")[1]
        self.assertIn("It is back already", out)
        self.assertIn("its log shows the indexer", out)
        self.assertNotIn("To the image and copy of before", out)
        self.back_refused(pair)

    def test_back_after_a_third_indexer_that_did_not_start(self):
        self.on_b()
        code, out = self.step("indexer-new", self.THIRD, self.COPY_C, FAKE_BAD_IMAGE=IMG + self.THIRD)
        self.assertEqual((code, self.pair()), (3, self.B), out)
        self.at_home(self.B)

    def test_back_from_a_fourth_indexer(self):
        """two earlier steps in the journal, both good: the way back is one release, the way forward again and back once more the same; cut off, lost and fallen back too"""
        D, COPY_D = "sha256:" + "4" * 64, "lean-" + "4" * 8 + ".sqlite"
        self.on_b()
        self.state(copies=[self.NEW_COPY, self.COPY_C, COPY_D])
        self.assertEqual((self.step("indexer-new", self.THIRD, self.COPY_C)[0], self.pair()), (0, self.C))
        Web.indexer = "4" * 40
        for _ in range(2):
            self.assertEqual((self.step("indexer-new", D, COPY_D)[0], self.pair()), (0, ("4" * 4, COPY_D)))
            self.back_to(self.C)
            self.at_home(self.C)
        code, out = self.step("indexer-new", D, COPY_D, FAKE_BAD_IMAGE=IMG + D)
        self.assertEqual((code, self.pair()), (3, self.C), out)
        self.at_home(self.C)
        self.cut(1, "indexer-new", D, COPY_D)
        self.at_home(self.C)
        self.cut(2, "indexer-new", D, COPY_D)
        self.back_to(self.C)
        (self.w / "lost").write_text("2")
        self.assertEqual(self.step("indexer-new", D, COPY_D, FAKE_LOST="1")[0], 3)
        self.back_to(self.C)

    def test_back_after_a_third_indexer_cut_off(self):
        self.on_b()
        self.cut(1, "indexer-new", self.THIRD, self.COPY_C)  # after the registration: B was never touched
        self.back_refused(self.B)
        self.cut(2, "indexer-new", self.THIRD, self.COPY_C)  # after the update
        self.back_to(self.B)

    def test_back_twice_from_a_third_indexer(self):
        self.on_b()
        self.assertEqual((self.step("indexer-new", self.THIRD, self.COPY_C)[0], self.pair()), (0, self.C))
        self.back_to(self.B)
        # one release further back is a step forward to the older pair, said in full
        Web.indexer = "a" * 40
        self.state(copies=[self.OLD_COPY])
        code, out = self.step("indexer-new", OLD, self.OLD_COPY)
        self.assertEqual((code, self.pair()), (0, self.A), out)
        self.back_to(self.B)

    def test_back_after_a_second_image_on_the_new_copy(self):
        """two images with one indexer: the second did not start. The pair in use is the one of before that step, and still not the one of before the copy: the text says how to get there"""
        self.with_database()
        self.assertEqual(self.step("indexer-new", NEW, self.NEW_COPY)[0], 0)
        second = "sha256:" + "5" * 63 + "2"
        code, out = self.step("indexer-new", second, self.NEW_COPY, FAKE_BAD_IMAGE=IMG + second)
        self.assertEqual((code, self.pair()), (3, self.B), out)
        self.at_home(self.B)
        self.assertIn(f"{self.NEW_COPY} came by an earlier step", self.step("indexer-back")[1])
        self.state(copies=[self.OLD_COPY])
        Web.indexer = self.OLD_COPY[5:13] + "0" * 32
        self.way_on(self.A)

    def test_back_from_a_third_indexer_cut_off_and_typed_again(self):
        self.on_b()
        self.assertEqual(self.step("indexer-new", self.THIRD, self.COPY_C)[0], 0)
        self.cut(1, "indexer-back")
        self.assertEqual(self.pair(), self.C)
        self.cut(2, "indexer-back")
        self.back_refused(self.B)

    def test_back_is_refused_when_another_checkout_did_the_last_step(self):
        self.with_database(copies=(self.NEW_COPY, self.COPY_C))
        Web.indexer = "3" * 40
        journal = self.root / "aws/devnet/.ecs-journal.jsonl"
        self.assertEqual(self.step("indexer-new", self.THIRD, self.COPY_C, FAKE_BAD_IMAGE=IMG + self.THIRD)[0], 3)  # this checkout's last step: it fell back
        mine = journal.read_text()
        self.assertEqual(self.step("indexer-new", NEW, self.NEW_COPY)[0], 0)
        other = [x for x in journal.read_text().splitlines(True) if x not in mine]
        journal.write_text(mine)
        self.back_refused(self.B)
        journal.write_text("".join(other))  # the checkout that did it
        self.back_to(self.A)

    def test_back_is_refused_when_the_image_is_another_since(self):
        """main-image came after the step: the pair in use is not the one that the step brought"""
        self.with_database()
        self.assertEqual(self.step("indexer-new", NEW, self.NEW_COPY)[0], 0)
        self.assertEqual(self.step("main-image", "sha256:" + "5" * 60 + "6782")[0], 0)
        self.state(copies=[self.OLD_COPY])
        Web.indexer = self.OLD_COPY[5:13] + "0" * 32
        self.back_refused(("6782", self.NEW_COPY), "indexer-new " + OLD)
        self.way_on(self.A)

    def test_a_step_of_another_checkout_is_not_offered_as_undone_here(self):
        """no row in this journal: neither the DONE of indexer-new typed again nor the refusal of indexer-back sends anybody in a circle"""
        self.with_database()
        self.assertEqual(self.step("indexer-new", NEW, self.NEW_COPY)[0], 0)
        journal = self.root / "aws/devnet/.ecs-journal.jsonl"
        (self.w / "other-checkout.jsonl").write_text(journal.read_text())
        journal.write_text("")
        code, out = self.step("indexer-new", NEW, self.NEW_COPY)
        self.assertEqual((code, "DONE indexer-new" in out, "the checkout that did it" in out), (0, True, True), out)
        self.back_refused(self.B, "no record of an indexer-new", "the checkout that did it")

    def test_a_copy_that_the_seed_did_not_find_good_is_not_used(self):
        """seed-indexer.py writes down what came back: a copy it refused, or did not read back yet, never gets the task. Without a record (another checkout, an older copy) the bucket alone is asked"""
        self.with_database()
        record = self.root / f"aws/devnet/.step-seed-{self.NEW_COPY}.json"
        for now, why in (({"sent": {}, "refused": "01 Jan: differs", "whole": False}, "refused"), ({"sent": {}, "refused": None, "whole": False}, "was not read back"), ("{", "can not be read")):
            record.write_text(now if isinstance(now, str) else json.dumps(now))
            code, out = self.step("indexer-new", NEW, self.NEW_COPY)
            self.assertEqual((code, self.calls(), self.pair(), why in out), (2, [], self.A, True), out)
        record.write_text(json.dumps({"sent": {}, "refused": None, "whole": True}))
        self.assertEqual((self.step("indexer-new", NEW, self.NEW_COPY)[0], self.pair()), (0, self.B))

    def test_back_keeps_an_image_of_before_the_step(self):
        """a main-image first, then the indexer: the way back ends on that image, not on an older one"""
        self.with_database()
        saver = "sha256:" + "5" * 60 + "6782"
        self.assertEqual(self.step("main-image", saver)[0], 0)
        self.assertEqual(self.step("indexer-new", NEW, self.NEW_COPY)[0], 0)
        self.back_to(("6782", self.OLD_COPY))
        self.at_home(("6782", self.OLD_COPY))

    def test_back_when_the_step_fell_back_and_the_image_is_another_since(self):
        """the history never moved: an image that came since is no step of the history, and nothing is to be undone"""
        self.with_database()
        self.assertEqual(self.step("indexer-new", NEW, self.NEW_COPY, FAKE_BAD_IMAGE=IMG + NEW)[0], 3)
        Web.indexer = "1" * 40
        self.assertEqual(self.step("main-image", "sha256:" + "5" * 60 + "6782")[0], 0)
        self.back_refused(("6782", self.OLD_COPY), "It reads the copy of before that step already", "another image")
        self.assertNotIn("indexer-new sha256:" + "1" * 64, self.step("indexer-back")[1])

    def test_an_answer_that_can_not_be_read(self):
        """AWS did what it was asked for, and its answer arrives cut: an exit code and a text like for any other fault, and the way back or the step again leads on"""
        for n, code, pair in ((1, 3, self.A), (2, 3, self.A)):
            with self.subTest(n):
                self.with_database()
                (self.w / "half").write_text(str(n))
                got, out = self.step("indexer-new", NEW, self.NEW_COPY, FAKE_HALF="1")
                self.assertEqual((got, self.pair(), "Traceback" in out, "ecs.py look" in out), (code, pair, False, True), out)
                self.at_home(pair)
                self.assertEqual((self.step("indexer-new", NEW, self.NEW_COPY)[0], self.pair()), (0, self.B))
                (self.w / "half").write_text(str(n))
                got, out = self.step("indexer-back", FAKE_HALF="1")
                self.assertEqual((got, self.pair(), "Traceback" in out), (3, self.B, False), out)
                self.back_to(self.A)
                self.doCleanups()
                self.setUp()

    def test_three_indexers_in_any_order(self):
        """steps, cuts, lost connections, answers cut in half and images that do not start or do not stay up, by lot. Image and copy never come apart; the way back changes something only on the pair
        that the last step brought, and then it is on exactly the pair of before that step"""
        pairs = {"A": (OLD, self.OLD_COPY), "B": (NEW, self.NEW_COPY), "B2": ("sha256:" + "5" * 63 + "2", self.NEW_COPY), "C": (self.THIRD, self.COPY_C), "C2": ("sha256:" + "4" * 64, self.COPY_C)}
        in_use = lambda: (self.seat("e")["image"][len(IMG):], self.pair()[1])
        acted = 0
        for lot in range(int(os.environ.get("LOT_FROM", 0)), int(os.environ.get("LOT_TO", 4))):
            r, said, last = random.Random(lot), [], None
            self.with_database(copies=(self.NEW_COPY, self.COPY_C))
            Web.indexer = "3" * 40
            for _ in range(10):
                name, extra = r.choice(["B", "B", "B2", "C", "C", "C2", "back", "back", "back"]), {}
                chance = r.random()
                if chance < .25:
                    extra["FAKE_CUT"] = "1"
                    (self.w / "cut").write_text(r.choice("12"))
                elif chance < .45:
                    extra["FAKE_LOST"] = "1"
                    (self.w / "lost").write_text(r.choice("12"))
                elif chance < .6:
                    extra["FAKE_HALF"] = "1"
                    (self.w / "half").write_text(r.choice("12"))
                if r.random() < .3:
                    extra[r.choice(["FAKE_BAD_IMAGE", "FAKE_SICK_IMAGE"])] = IMG + r.choice(list(pairs.values()))[0]
                was, n = in_use(), self.calls()
                code, out = self.step(*(("indexer-back",) if name == "back" else ("indexer-new", *pairs[name])), **extra)
                now = in_use()
                said.append((name, extra, code, now[0][-4:], now[1]))
                self.assertIn(now, pairs.values(), said)
                if name == "back":
                    if last and was == last[0] or self.calls() != n:
                        self.assertEqual(was, last[0], (lot, said, out))  # it acts nowhere else
                        self.assertNotEqual(code, 2, (lot, said, out))
                        self.assertIn(now, last, (lot, said, out))
                        acted += 1
                    else:  # 3: the pair of before is set, and was not seen to work
                        self.assertIn(code, (2, 3) if last and was == last[1] else (2,), (lot, said, out))
                elif was != pairs[name]:
                    last = (pairs[name], was)
                if code == 0:
                    self.assertEqual(now, last[1] if name == "back" else pairs[name], (lot, said, out))
                    self.assertEqual(self.state()["services"]["e"]["state"], "COMPLETED", (lot, said, out))
            self.assertEqual([self.seat(k)["image"] for k in "ab"], [IMG + OLD] * 2)
            self.doCleanups()
            self.setUp()
        self.assertTrue(acted, "no order saw the way back work")

    # ---- DONE of a step that is typed again: after the same looks as the first time -------------------------------------------------------------------
    def test_a_step_typed_again_waits_for_an_image_that_does_not_start(self):
        """cut off after the update, and ECS is about to take the image back"""
        for args in (("indexer-new", NEW, self.NEW_COPY), ("main-image", NEW)):
            with self.subTest(args[0]):
                self.with_database()
                bad = {"FAKE_BAD_IMAGE": IMG + NEW}
                self.cut(2, *args, **bad)
                n = self.calls()
                code, out = self.step(*args, **bad)
                self.assertEqual((code, self.seat("e")["image"], self.calls(), "DONE" in out), (3, IMG + OLD, n, False), out)
                self.assertIn("not seen to work", out)
                self.doCleanups()
                self.setUp()

    def test_a_step_typed_again_waits_for_the_health_check(self):
        """cut off after the update; the new task runs and has written its lines, and ECS takes it back a little later: no DONE before ECS calls it good"""
        for args in (("indexer-new", NEW, self.NEW_COPY), ("main-image", NEW)):
            with self.subTest(args[0]):
                self.with_database()
                sick = {"FAKE_SICK_IMAGE": IMG + NEW}
                self.cut(2, *args, **sick)
                code, out = self.step(*args, **sick)
                self.assertEqual((code, self.seat("e")["image"], "DONE" in out), (3, IMG + OLD, False), out)
                self.doCleanups()
                self.setUp()

    def test_a_step_typed_again_looks_at_the_log_too(self):
        """ECS calls the task good, and it does not do what the DONE says"""
        self.prepared()
        self.helper_ready()
        self.cut(2, "helper-on", HELPER, FAKE_BLIND="1")
        code, out = self.step("helper-on", HELPER, FAKE_BLIND="1")
        self.assertEqual((code, "DONE" in out, "not seen to work" in out), (3, False, True), out)
        code, out = self.step("helper-on", HELPER)
        self.assertEqual((code, "DONE helper-on" in out), (0, True), out)
        self.doCleanups()
        self.setUp()
        self.with_database()
        no = {"FAKE_NO_INDEXER": IMG + NEW}
        self.cut(2, "indexer-new", NEW, self.NEW_COPY, **no)
        code, out = self.step("indexer-new", NEW, self.NEW_COPY, **no)
        self.assertEqual((code, "DONE" in out, "not seen to work" in out), (3, False, True), out)
        code, out = self.step("indexer-new", NEW, self.NEW_COPY)
        self.assertEqual((code, "DONE indexer-new" in out), (0, True), out)
        self.cut(2, "indexer-back")
        code, out = self.step("indexer-back", FAKE_NO_INDEXER=IMG + OLD)
        self.assertEqual((code, "back already" in out, "not seen to work" in out), (3, False, True), out)
        self.at_home(self.A)

    def test_nothing_changed_is_never_said_after_a_change(self):
        """the service shows another setting right after the update: that is no refusal any more"""
        self.with_database()
        late = {"FAKE_MOST_LATE": "200"}
        code, out = self.step("indexer-new", NEW, self.NEW_COPY, **late)
        self.assertEqual((code, "nothing changed" in out, "is not known" in out), (3, False, True), out)
        (self.w / "calls").unlink()
        self.assertEqual(self.pair(), self.A)
        self.back_refused(self.A)


if __name__ == "__main__":
    unittest.main()
