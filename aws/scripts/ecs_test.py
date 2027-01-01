"""ecs.py, whole steps against standin_ecs.py. After each: did two sides ever sign with one key?"""
import base64, gzip, hashlib, json, os, pathlib, plistlib, random, re, shutil, signal, subprocess, sys, tempfile, threading, time, unittest
from unittest import mock
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

HERE = pathlib.Path(__file__).resolve().parent
os.environ.setdefault("WORLD", "/nowhere")
import standin_ecs as standin  # noqa: E402 - its status pages of the order servers
IMG = "ghcr.io/dcccrypto/percolator-devnet-one@"
FILES = [f"hosts/manifest/devnet2/stack-manifest.{x}public.json" for x in ("", "earlier.")]
OLD, NEW = "sha256:" + "1" * 64, "sha256:" + "2" * 64
SAVER, MACS, DENIED, HELPER = "S" * 44, "M" * 44, "D" * 44, "H" * 44
ROBOT = re.search(r"(?m)^  PRICE_SHA: ([0-9a-f]{40})$", (HERE.parents[1] / ".github/workflows/images.yml").read_text())[1]  # the Mac's robot is the image's (rehearse/robots.py takes both)
SERVERS = re.search(r"(?m)^  ORDERS_SHA: ([0-9a-f]{40})$", (HERE.parents[1] / ".github/workflows/images.yml").read_text())[1]
SLIM, STOCK = "orders-server-slim2.mjs", "orders-server-stock.mjs"  # the Mac's two files


class Web(BaseHTTPRequestHandler):
    pages, fresh, robot, indexer, servers = 0, 10, ROBOT, "1" * 40, SERVERS
    labels = {}  # by the last digit of the image's digest: what differs from the lines below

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
            x = {"config": {"Labels": {"perc.orders.sha": Web.servers, "perc.price.sha": Web.robot if p.endswith("2") else "a88337c9" + "0" * 32, "perc.indexer.sha": "1" * 40 if p.endswith("2") else Web.indexer, **Web.labels.get(p[-1], {})}}}
        elif p.startswith("/mac/"):
            x = standin.server_page(int(p.rsplit("/", 1)[1]) - 24851, False)
        elif p.startswith("/public/"):
            Web.pages += 1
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
        Web.fresh, Web.robot, Web.indexer, Web.servers, Web.labels = 10, ROBOT, "1" * 40, SERVERS, {}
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
        robots = home / f"robots-{ROBOT[:8]}"
        for d in (self.agents, self.run_dir, robots):
            d.mkdir(parents=True)
        (robots / "HEAD").write_text(ROBOT + "\n")
        (robots / "pusher-run.sh").write_text("")
        self.env = {**os.environ, "WORLD": str(self.w), "STEP_HOME": str(home), "STEP_WAIT": "0.02", "ECS_LANDS": "4", "STEP_REGISTRY": base, "ECS_FEED": base + "/feed", "PYTHONDONTWRITEBYTECODE": "1", "STEP_CF": base + "/cf", "STEP_PUBLIC": base + "/public/{n}", "STEP_MAC": base + "/mac/{port}",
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
        frozen = home / "leanmig/lanes/live-test-1225/frozen/orders"
        frozen.mkdir(parents=True)
        for f in (SLIM, STOCK):
            (frozen / f).write_text(f)
        self.env["ECS_FILES"] = json.dumps({f: hashlib.sha256(f.encode()).hexdigest() for f in (SLIM, STOCK)})
        for n in range(3):
            (run / f"orders-bundle.{n}").write_text("orders-server-slim2.mjs\n")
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

    def made(self):
        """every change so far of what runs: a service's update, a job of the Mac"""
        f = self.w / "mac"
        return [x for x in self.calls() if x.startswith("update")], f.read_text() if f.exists() else ""

    def step(self, *args, told=None, **extra):
        """told=(words, then): `then` is called once, when the step says these words"""
        before, what = self.made(), dict(args=[sys.executable, str(self.root / "aws/scripts/ecs.py"), *args], env={**self.env, **extra}, text=True)
        if told:
            words, then = told
            with subprocess.Popen(**what, stdout=subprocess.PIPE, stderr=subprocess.STDOUT) as p:
                out = ""
                for line in p.stdout:
                    out += line
                    if words and words in line:
                        words = then()
            self.assertIsNone(words, out)
            r = subprocess.CompletedProcess(args, p.returncode, out, "")
        else:
            r = subprocess.run(**what, capture_output=True, timeout=self.limit)
        broken = self.w / "broken"
        self.assertFalse(broken.exists(), (broken.read_text() if broken.exists() else "") + r.stdout + r.stderr)
        if r.returncode == 2:
            self.assertEqual(before, self.made(), "exit 2 says that nothing was changed\n" + r.stdout + r.stderr)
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
        """the seat is down, but its settings are still the signing ones: they may not come up again beside the Mac's robot"""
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
            (run / f"orders-bundle.{n}").write_text("orders-server-stock.mjs\n")
        for args, want in ((("servers-back", "b"), ["mac", "aws", "mac"]), (("servers-back", "a"), ["mac"] * 3), (("robot-image", third), ["mac"] * 3), (("servers-live", "a"), ["mac", "aws", "mac"]), (("servers-live", "b"), ["mac", "aws", "aws"])):
            code, out = self.step(*args)
            self.assertEqual((code, self.servers(), [self.seat(k)["LIVE"] for k in "ab"]), (0, (want, [2, 2, 2]), ["on", "on"]), out)
        self.assertEqual([self.seat(k)["image"] for k in "ab"], [IMG + third] * 2)

    def test_the_macs_servers_restart_one_after_the_other(self):
        """and the next one only when the one before takes orders again"""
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
        (run / "orders-bundle.2").write_text("orders-server-slim2.mjs\n")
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

    # ---- a step asks first: what works goes only while both others work, and the last line says which step comes first ------------------------------
    def sick(self, name, text=""):
        (self.w / name).write_text(text)

    def lctl(self, *a):
        """by a test's hand: a fault, or the state before a step. The stand-in does not judge it"""
        subprocess.run([sys.executable, str(HERE / "standin_ecs.py"), "launchctl", *a], env={**self.env, "STANDIN_FAULT": "1"}, check=True)

    def when(self, seen, act):
        """a fault in the middle of a step: `act`, as soon as `seen` is true. -> was it?"""
        did = []

        def watch():
            for _ in range(12000):
                try:
                    if seen():
                        act()
                        did.append(1)
                        return
                except (OSError, ValueError, KeyError):  # a file that is just being written
                    pass
                time.sleep(0.01)
        threading.Thread(target=watch, daemon=True).start()
        return did

    def all_out(self):
        """both seats sign prices and orders, and the stand-in watches who is taken away"""
        self.robots_away("a", "b")
        for k in "ab":
            code, out = self.step("servers-live", k)
            self.assertEqual(code, 0, out)
        self.sick("watch-away")

    def first(self, step, then):
        """refused, nothing changed, and that is the step which comes first (None: none of this tool)"""
        n, m = self.calls(), (self.w / "mac").read_text()
        code, out = self.step(*step)
        self.assertEqual((code, self.calls(), (self.w / "mac").read_text()), (2, n, m), out)
        last = out.strip().splitlines()[-1]
        self.assertEqual(last[6:].split() if last.startswith("NEXT: ") else None, then and list(then), out)

    def test_a_sick_server_on_aws_is_named_and_goes_first(self):
        self.all_out()
        self.sick("deaf", "a")
        self.first(("servers-back", "b"), ("servers-back", "a"))
        self.first(("robot-back", "b"), ("servers-back", "a"))
        self.first(("mac-server", "1"), ("servers-back", "a"))
        code, out = self.step("servers-back", "a")
        self.assertEqual((code, self.servers()), (0, (["mac", "mac", "aws"], [2, 2, 2])), out)

    def test_a_sick_server_on_the_mac_is_named_and_goes_first(self):
        self.all_out()
        self.lctl("bootout", "gui/1/com.percolator.livetest-orders0")
        for step in (("servers-back", "b"), ("servers-back", "a"), ("robot-back", "a")):
            self.first(step, ("mac-server", "1"))
        for step in (("mac-server", "1"), ("servers-back", "b")):
            code, out = self.step(*step)
            self.assertEqual(code, 0, out)

    def test_a_silent_robot_is_named_and_goes_first(self):
        self.all_out()
        self.sick("silent", "b")
        self.first(("servers-back", "a"), ("robot-back", "b"))
        self.first(("robot-back", "a"), ("robot-back", "b"))
        code, out = self.step("robot-back", "b")
        self.assertEqual((code, self.mac(2)), (0, True), out)
        self.lctl("bootout", "gui/1/com.percolator.pushfeed2-p0")
        self.first(("servers-back", "a"), ("mac-robot", "0"))
        (self.w / "watch-away").unlink()
        code, out = self.step("servers-back", "a", "anyway")
        self.assertEqual(code, 0, out)

    def test_a_robot_that_is_only_starting_is_waited_for(self):
        self.all_out()
        self.sick("silent", "b")
        t = threading.Timer(3, (self.w / "silent").unlink)
        t.start()
        code, out = self.step("servers-back", "a", FAKE_YOUNG="1")
        t.join()
        self.assertEqual((code, self.servers()), (0, (["mac", "mac", "aws"], [2, 2, 2])), out)

    def test_every_refusal_that_wants_another_step_says_next(self):
        self.robots_away("a")
        self.first(("servers-live", "b"), ("robot-live", "b"))
        self.assertEqual(self.step("servers-live", "a")[0], 0)
        self.first(("robot-image", OLD), ("servers-back", "a"))
        self.sick("deaf", "a")
        self.first(("servers-live", "a"), ("servers-back", "a"))
        self.sick("silent", "a")
        self.first(("robot-live", "a"), ("robot-back", "a"))

    def test_a_server_of_the_mac_that_fails_in_the_middle_of_a_step_is_named(self):
        """the server on AWS is sick, so nobody is asked before it comes back; then the Mac's server 1 has to start anew and does not come"""
        self.all_out()
        (self.w / "home/leanmig/lanes/live-test-1225/svc/run/orders-bundle.0").write_text(STOCK + "\n")
        self.sick("deaf")
        self.lctl("bootout", "gui/1/com.percolator.livetest-orders0")
        self.sick("bad-files", f"0 {STOCK}\n")
        code, out = self.step("servers-back", "b")
        self.assertEqual((code, out.strip().splitlines()[-1]), (3, "NEXT: mac-server 1"), out)

    # ---- the robots of this Mac: their start files, and other versions --------------------------------------------------------------------------------
    def starts(self, n, *words):
        """what launchd is told to start for the Mac's robot n; with words: write it as a hand would"""
        f = self.agents / f"com.percolator.pushfeed2-p{n}.plist"
        x = plistlib.loads(f.read_bytes())
        if words:
            x["ProgramArguments"] = list(words)
            f.write_bytes(plistlib.dumps(x))
        return x["ProgramArguments"]

    def version(self, sha):
        d = self.w / "home" / f"robots-{sha[:8]}"
        d.mkdir(exist_ok=True)
        (d / "HEAD").write_text(sha + "\n")
        (d / "pusher-run.sh").write_text("")
        return d

    def test_a_start_file_that_starts_nothing_is_seen_before_a_robot_goes(self):
        """as this Mac's own files were on 31 Dec: another script stands where the key's number belongs"""
        self.all_out()
        good = self.starts(1)
        self.starts(1, "/bin/bash", good[1], "/old/robots-b42b8a4c/pusher-run.sh", "1")
        code, out = self.step("look")
        self.assertIn("THE MAC'S ROBOT 1 CAN NOT START", out)
        folder = str(pathlib.Path(good[1]).parent)
        self.first(("robot-back", "a"), ("mac-robot", "1", folder))
        self.sick("silent", "a")
        self.first(("robot-back", "a"), ("mac-robot", "1", folder))
        for step in (("mac-robot", "1", folder), ("robot-back", "a")):
            code, out = self.step(*step)
            self.assertEqual(code, 0, out)
        self.assertEqual((self.starts(1), self.mac(1), self.seat("a")["LIVE"]), (good, True, "off"))
        self.starts(2, "/bin/bash", good[1], "/old/robots-b42b8a4c/pusher-run.sh", "2")  # a name alone: beside the folder in that file
        code, out = self.step("mac-robot", "2", self.version("c" * 40).name)
        self.assertEqual((code, self.starts(2)[2:], pathlib.Path(self.starts(2)[1]).parent.name), (0, ["2"], f"robots-{'c' * 8}"), out)

    def test_another_version_for_a_robot_of_the_mac(self):
        self.robots_away("a")
        self.sick("watch-away")
        new = self.version("c" * 40)
        n = (self.w / "mac").read_text()
        code, out = self.step("mac-robot", "1", str(new))
        self.assertEqual((code, self.starts(1), (self.w / "mac").read_text(), self.mac(1)), (0, ["/bin/bash", f"{new}/pusher-run.sh", "1"], n, False), out)
        code, out = self.step("mac-robot", "0", str(new))
        self.assertEqual((code, self.starts(0), standin.mac_runs(0)), (0, ["/bin/bash", f"{new}/pusher-run.sh", "0"], True), out)
        for bad in (("3",), (), ("0", str(self.w)), ("0", str(new), "x")):
            self.assertEqual(self.step("mac-robot", *bad)[0], 2)
        self.sick("bad-robots", f"robots-{'d' * 8}")
        code, out = self.step("mac-robot", "2", str(self.version("d" * 40)))
        self.assertEqual((code, standin.mac_runs(2), pathlib.Path(self.starts(2)[1]).parent.name), (3, True, f"robots-{ROBOT[:8]}"), out)
        self.sick("silent", "a")
        self.first(("mac-robot", "2", str(new)), ("robot-back", "a"))

    def test_the_macs_robot_that_does_not_come_is_named(self):
        self.all_out()
        self.sick("silent", "a")
        self.refuse("pushfeed2-p1", 60)
        code, out = self.step("robot-back", "a")
        self.assertEqual((code, out.strip().splitlines()[-1]), (3, "NEXT: mac-robot 1"), out)
        (self.w / "refuse-com.percolator.pushfeed2-p1").unlink()
        for step in (("mac-robot", "1"), ("robot-back", "a"), ("servers-back", "b")):
            code, out = self.step(*step)
            self.assertEqual(code, 0, out)

    def test_a_robot_that_comes_up_with_no_version_names_the_others(self):
        self.version("e" * 40)
        (self.w / "home/robots-empty").mkdir()
        self.sick("mute-0")
        code, out = self.step("mac-robot", "0")
        self.assertEqual((code, f"Another version: mac-robot 0 FOLDER, with one of those beside it: robots-{'e' * 8}\n" in out), (3, True), out)
        (self.w / "mute-0").unlink()
        code, out = self.step("mac-robot", "0", f"robots-{'e' * 8}")
        self.assertEqual(code, 0, out)

    def test_robot_live_names_the_version_that_the_seat_runs(self):
        self.prepared()
        self.starts(1, "/bin/bash", str(self.version("e" * 40) / "pusher-run.sh"), "1")
        self.first(("robot-live", "a"), ("mac-robot", "1", str(self.w / "home" / f"robots-{ROBOT[:8]}")))

    # ---- asked at the moment of the act: something else ends in the middle of a step --------------------------------------------------------------------
    def ends(self, name):
        return lambda: self.lctl("bootout", f"gui/1/com.percolator.{name}")

    def middle(self, step, did, last, **extra):
        """the step ends itself, nothing that works was taken away (self.step looks at WORLD/broken), and its last line is `last`"""
        code, out = self.step(*step, **extra)
        self.assertTrue(did, "the fault never came\n" + out)
        self.assertEqual((code, out.strip().splitlines()[-1]), (3, last), out)
        return out

    def anew(self, n):
        """order server n + 1 of the Mac was started anew: servers-live asked before that, and goes on after it"""
        f = self.w / f"job-com.percolator.livetest-orders{n}"
        was = f.read_text()
        return lambda: f.read_text() not in ("", was)

    def off(self, name):
        return lambda: (self.w / f"off-com.percolator.{name}").exists()

    def test_the_way_back_of_servers_live_leaves_the_last_two(self):
        self.robots_away("a", "b")
        self.sick("watch-away")
        did = self.when(lambda: (self.w / "dns-2").read_text().startswith("aws") and standin.fills(1), self.ends("livetest-orders0"))
        self.middle(("servers-live", "a"), did, "NEXT: mac-server 1")
        self.assertEqual((self.seat("a")["ORDERS"], self.seat("a")["desired"], self.mac(2, "livetest-orders")), ("live", 1, True))
        for step in (("mac-server", "1"), ("servers-live", "a")):
            code, out = self.step(*step)
            self.assertEqual(code, 0, out)
        self.assertEqual(self.servers(), (["mac", "aws", "mac"], [2, 2, 2]))

    def test_the_way_back_of_robot_live_leaves_the_last_two_servers(self):
        self.all_out()
        self.assertEqual(self.step("robot-back", "a")[0], 0)
        did = self.when(lambda: self.seat("a")["LIVE"] == "on" and standin.fills(1), self.ends("livetest-orders0"))
        self.sick("silent", "a")
        self.middle(("robot-live", "a"), did, "NEXT: mac-server 1")
        self.assertEqual((self.seat("a")["ORDERS"], self.seat("a")["desired"]), ("live", 1))

    def test_the_way_back_of_seat_size_leaves_the_last_two_servers(self):
        self.all_out()
        big = lambda: (lambda w: w["tds"][w["services"]["a"]["td"]]["cpu"])(self.state()) == "512" and standin.fills(1)
        did = self.when(big, lambda: (self.sick("silent", "a"), self.ends("livetest-orders0")()))
        self.middle(("seat-size", "a", "512"), did, "NEXT: mac-server 1")

    def test_the_way_back_of_mac_server_leaves_the_last_two(self):
        """server 1 comes up with the new file, but with fewer prices than before: the step fails, though it works. Meanwhile server 3 ended"""
        self.prepared()
        self.sick("watch-away")
        did = self.when(self.anew(0), lambda: (self.sick("stale", "0 1"), self.ends("livetest-orders2")()))
        self.middle(("mac-server", "1", STOCK), did, "NEXT: mac-server 3")
        self.assertEqual(((self.w / "home/leanmig/lanes/live-test-1225/svc/run/orders-bundle.0").read_text().strip(), self.mac(0, "livetest-orders")), (STOCK, True))

    def test_the_way_back_of_mac_robot_leaves_the_last_two(self):
        """the robot came up with the new version after all (or somebody interrupted the step), and meanwhile another one ended"""
        import ecs
        tried, refusal = [], "robot 2 does not post\nNEXT: mac-robot 2"

        def start(n, d):
            tried.append(d.name)
            raise ecs.Failed("after 3 min still no post")
        with tempfile.TemporaryDirectory() as t, mock.patch.multiple(ecs, folder_of=lambda n: pathlib.Path(t, "old"), head_of=lambda d: "c" * 40, mac_robot_with=start, posting=lambda n: (True, "posts"),
                                                                     others_post=mock.Mock(side_effect=[False, ecs.Refused(refusal)])):
            with self.assertRaises(ecs.Failed) as x:
                ecs.mac_robot_step("0", str(pathlib.Path(t, "new")))
        self.assertEqual((tried, str(x.exception).splitlines()[-1]), (["new"], "NEXT: mac-robot 2"))

    def test_already_is_not_said_of_a_seat_that_does_not_start(self):
        """the seat has the settings that the step asks for, and ECS tries in vain to start it with them: each of the three steps waits for it, then says so"""
        for args, lie in ((("robot-image", NEW), "seat a runs it already"), (("robot-back", "a"), "DONE"), (("seat-size", "a", "256"), "has 256 already")):
            with self.subTest(args[0]):
                self.prepared()
                w = self.state()
                w["services"]["a"]["state"] = "IN_PROGRESS"
                for t in w["tasks"].values():
                    if t["k"] == "a":
                        t["status"] = "STOPPED"
                (self.w / "ecs.json").write_text(json.dumps(w))
                code, out = self.step(*args, FAKE_BAD_IMAGE=IMG + NEW, STEP_WAIT="0")
                self.assertEqual((code, lie in out), (3, False), out)
                self.doCleanups()
                self.setUp()

    def test_already_means_that_the_seat_is_up_and_posts(self):
        """robot-image was cut off right after its update of seat a, and the new robot posts nothing: the same step again may not pass over that seat"""
        self.robots_away("a", "b")
        (self.w / "cut").write_text("2")
        self.assertEqual(self.step("robot-image", OLD, FAKE_CUT="1")[0], -signal.SIGKILL)
        self.assertEqual(self.seat("a")["image"], IMG + OLD)
        code, out = self.step("robot-image", OLD, FAKE_BAD_IMAGE=IMG + OLD)
        self.assertEqual((code, self.seat("a")["image"], self.seat("b")["image"]), (3, IMG + NEW, IMG + NEW), out)

    def test_the_new_image_again_with_a_silent_robot(self):
        self.robots_away("a", "b")
        self.sick("silent", "a")
        for _ in range(2):
            code, out = self.step("robot-image", NEW)
            self.assertEqual((code, out.strip().splitlines()[-1]), (3, "NEXT: robot-back a"), out)

    def test_a_seat_that_is_down_is_named(self):
        """a step was cut off, or `stop`: what is refused for that says what brings the seat up"""
        self.robots_away("a")
        self.assertEqual(self.step("stop")[0], 0)
        self.first(("servers-live", "a"), ("servers-back", "a"))
        self.first(("robot-image", OLD), ("servers-back", "a"))
        self.first(("robot-live", "b"), ("robot-back", "b"))
        for step in (("servers-back", "a"), ("robot-back", "b")):
            code, out = self.step(*step)
            self.assertEqual(code, 0, out)
        self.assertEqual([(self.seat(k)["desired"], self.seat(k)["LIVE"]) for k in "ab"], [(1, "on"), (1, "off")])

    def test_the_feed_comes_before_the_robot(self):
        self.prepared()
        self.assertEqual(self.step("feed", "all")[0], 0)
        self.first(("robot-live", "a"), ("feed", "one"))

    def test_a_server_that_ends_while_servers_live_starts_the_others(self):
        self.robots_away("a")
        self.sick("watch-away")
        did = self.when(self.anew(2), self.ends("livetest-orders0"))
        self.middle(("servers-live", "a"), did, "NEXT: mac-server 1")
        self.assertEqual((self.seat("a")["ORDERS"], self.mac(1, "livetest-orders")), ("dry", True))

    def test_a_robot_that_ends_while_servers_live_starts_the_others(self):
        self.robots_away("a")
        self.sick("watch-away")
        did = self.when(self.anew(2), self.ends("pushfeed2-p0"))
        self.middle(("servers-live", "a"), did, "NEXT: mac-robot 0")
        self.assertEqual((self.seat("a")["ORDERS"], self.mac(1, "livetest-orders")), ("dry", True))

    def test_a_robot_that_ends_after_the_macs_server_is_gone(self):
        self.robots_away("a")
        self.sick("watch-away")
        did = self.when(self.off("livetest-orders1"), self.ends("pushfeed2-p0"))
        code, out = self.step("servers-live", "a")
        self.assertTrue(did)
        self.assertEqual((code, self.servers()), (3, (["mac"] * 3, [2, 2, 2])), out)

    def test_a_server_that_ends_after_the_macs_robot_is_gone(self):
        self.all_out()
        self.assertEqual(self.step("robot-back", "a")[0], 0)
        did = self.when(self.off("pushfeed2-p1"), self.ends("livetest-orders0"))
        code, out = self.step("robot-live", "a")
        self.assertTrue(did)
        self.assertEqual((code, self.mac(1), self.seat("a")["LIVE"], self.seat("a")["ORDERS"]), (3, True, "off", "live"), out)

    def test_the_same_image_with_other_settings_is_asked_too(self):
        self.robots_away("a", "b")
        self.sick("watch-away")
        for f in FILES:
            (self.root / f).write_text('{"dex":"another text"}')
        self.lctl("bootout", "gui/1/com.percolator.pushfeed2-p0")
        n = [x for x in self.calls() if x.startswith("update")]
        code, out = self.step("robot-image", NEW)
        self.assertEqual((code, out.strip().splitlines()[-1], [x for x in self.calls() if x.startswith("update")]), (2, "NEXT: mac-robot 0", n), out)
        for step in (("mac-robot", "0"), ("robot-image", NEW)):
            code, out = self.step(*step)
            self.assertEqual(code, 0, out)

    # ---- what counts as an order server that works -------------------------------------------------------------------------------------------------------------
    def test_two_that_hear_only_the_one_that_goes_are_not_enough(self):
        """a step was killed: server 3 looks for the others on this Mac still, but server 2 is on AWS"""
        self.robots_away("a")
        self.assertEqual(self.step("servers-live", "a")[0], 0)
        f = self.w / "home/leanmig/lanes/live-test-1225/svc/run/orders-extra.2.json"
        f.write_text('{"via":"x"}')
        self.sick("watch-away")
        self.assertEqual(self.servers()[1], [2, 2, 1])
        self.first(("mac-server", "1"), ("mac-server", "3"))
        for step in (("mac-server", "3"), ("mac-server", "1")):
            code, out = self.step(*step)
            self.assertEqual((code, self.servers()[1]), (0, [2, 2, 2]), out)

    # ---- an old answer is no answer ------------------------------------------------------------------------------------------------------------------
    def waiting(self, pages=14):
        """for `when`: the step has asked the order servers' pages so often that it is waiting for the two others to hear each other"""
        Web.pages = 0
        return lambda: Web.pages >= pages

    def apart(self):
        """server 1 looks for the others on this Mac only, so the two that stay do not hear each other. -> what ends that"""
        f = self.w / "home/leanmig/lanes/live-test-1225/svc/run/orders-extra.0.json"
        was = f.read_text()
        f.write_text('{"via":"x"}')
        return lambda: f.write_text(was)

    def test_a_robot_of_the_mac_that_lands_nothing_does_not_count(self):
        """robot 0 runs, writes its file, and its count of landed posts is high and stands still"""
        self.all_out()
        self.sick("mute-0")
        code, out = self.step("look")
        self.assertEqual((code, "key 0: DOES NOT POST" in out, out.count(": posts. ")), (0, True, 2), out)
        for step in (("servers-back", "b"), ("servers-back", "a"), ("robot-back", "a"), ("seat-size", "a", "512")):
            self.first(step, ("mac-robot", "0"))
        (self.w / "watch-away").unlink()  # typed with `anyway`: the state in which both servers are here and the robot is sick
        for step in (("servers-back", "b"), ("servers-back", "a")):
            code, out = self.step(*step, "anyway")
            self.assertEqual(code, 0, out)
        self.sick("watch-away")
        code, out = self.step("robot-image", OLD)  # the definition is registered before it asks, and nothing runs with it
        self.assertEqual((code, out.strip().splitlines()[-1]), (2, "NEXT: mac-robot 0"), out)
        self.first(("servers-live", "a"), ("mac-robot", "0"))
        (self.w / "mute-0").unlink()
        for step in (("mac-robot", "0"), ("servers-live", "a")):
            code, out = self.step(*step)
            self.assertEqual(code, 0, out)

    def test_a_seat_whose_log_has_stopped_does_not_count(self):
        """ECS shows seat b's task as running, and the last line of its robot is 4 minutes old"""
        self.all_out()
        self.sick("hushed", "b 240")
        code, out = self.step("look")
        self.assertEqual((code, "key 2: DOES NOT POST" in out, out.count(": posts. ")), (0, True, 2), out)
        for step in (("servers-back", "a"), ("robot-back", "a"), ("seat-size", "a", "512")):
            self.first(step, ("robot-back", "b"))

    def test_a_seat_whose_log_is_late_is_asked_about_all_the_same(self):
        """the seat that goes: that its log is late does not prove that its robot posts nothing, so the others have to work"""
        self.all_out()
        self.sick("hushed", "a 240")
        self.lctl("bootout", "gui/1/com.percolator.pushfeed2-p0")
        self.first(("servers-back", "a"), ("mac-robot", "0"))

    def test_a_robot_that_stops_landing_before_robot_live(self):
        self.robots_away("a")
        self.sick("watch-away")
        self.sick("mute-0")
        self.first(("robot-live", "b"), ("mac-robot", "0"))

    def test_a_robot_of_the_mac_that_comes_up_and_lands_nothing(self):
        """the step that starts it may not call it good"""
        self.all_out()
        self.sick("mute-1")
        code, out = self.step("robot-back", "a")
        self.assertEqual((code, out.strip().splitlines()[-1]), (3, "NEXT: mac-robot 1"), out)

    def test_the_first_is_asked_again_after_the_wait_for_the_second(self):
        """seat b's robot is only starting and is waited for. Meanwhile robot 0 ends, or lands nothing any more"""
        for step in (("servers-back", "a"), ("robot-back", "a"), ("seat-size", "a", "512")):
            for fault in (self.ends("pushfeed2-p0"), lambda: self.sick("mute-0")):
                with self.subTest(f"{step[0]}"):
                    self.doCleanups()
                    self.setUp()
                    self.all_out()
                    self.sick("silent", "b")
                    late = threading.Timer(6, lambda: (self.w / "silent").unlink())
                    n = self.calls()
                    code, out = self.step(*step, told=("is only starting", lambda: (fault(), late.start()) and None), FAKE_YOUNG="1", STEP_WAIT="0.1")
                    late.join()
                    self.assertEqual((code, self.calls(), out.strip().splitlines()[-1]), (2, n, "NEXT: mac-robot 0"), out)

    def test_the_robots_are_asked_again_after_the_wait_for_the_servers(self):
        """the two servers that stay do not hear each other for some seconds. Meanwhile robot 0 ends"""
        self.robots_away("a")
        self.assertEqual(self.step("servers-live", "a")[0], 0)
        self.sick("watch-away")
        together = self.apart()
        did = self.when(self.waiting(), lambda: (self.ends("pushfeed2-p0")(), together()))
        n = self.calls()
        code, out = self.step("servers-back", "a", STEP_WAIT="0.2")
        self.assertTrue(did, out)
        self.assertEqual((code, self.calls(), out.strip().splitlines()[-1]), (2, n, "NEXT: mac-robot 0"), out)

    def test_the_servers_are_asked_again_after_the_wait_for_both(self):
        """the same wait; meanwhile the prices of server 3 grow old"""
        self.robots_away("a")
        self.assertEqual(self.step("servers-live", "a")[0], 0)
        together = self.apart()
        did = self.when(self.waiting(), lambda: (self.sick("stale", "2 2"), together()))
        n = self.calls()
        code, out = self.step("servers-back", "a", STEP_WAIT="0.2")
        self.assertTrue(did, out)
        self.assertEqual((code, self.calls(), out.strip().splitlines()[-1]), (2, n, "NEXT: mac-server 3"), out)

    def test_the_judge_goes_by_the_process(self):
        """a robot of the Mac outlives its job, and the seat starts to sign beside it: the stand-in says so, whatever launchd says of the job"""
        for job, name, value in (("pushfeed2-p1", "LIVE", "on"), ("livetest-orders1", "ORDERS", "live")):
            pid = int((self.w / f"job-com.percolator.{job}").read_text())
            self.addCleanup(lambda p=pid: os.kill(p, signal.SIGKILL))
            subprocess.run([sys.executable, str(HERE / "standin_ecs.py"), "launchctl", "bootout", f"gui/1/com.percolator.{job}"], env={**self.env, "STANDIN_FAULT": "1", "FAKE_ROBOT_STAYS": "1"}, check=True)
            self.assertFalse((self.w / f"job-com.percolator.{job}").exists())
            w = self.state()
            for e in w["tds"][w["services"]["a"]["td"]]["containerDefinitions"][0]["environment"]:
                e["value"] = {"LIVE": "off", "ORDERS": "dry", name: value}.get(e["name"], e["value"])
            for t in w["tasks"].values():
                t["status"] = "STOPPED" if t["k"] == "a" else t["status"]
            (self.w / "ecs.json").write_text(json.dumps(w))
            subprocess.run([sys.executable, str(HERE / "standin_ecs.py"), "aws", "ecs", "list-tasks", "--family", "percolator-devnet-seat-a", "--desired-status", "RUNNING", "--output", "json"], env=self.env, check=True, capture_output=True)
            self.assertIn("seat a starts to sign", (self.w / "broken").read_text(), job)
            (self.w / "broken").unlink()

    def test_a_server_with_old_prices_does_not_count(self):
        self.sick("stale", "2 2")
        self.first(("mac-server", "1"), ("mac-server", "3"))
        self.sick("stale", "2 1")
        self.assertEqual(self.step("mac-server", "1")[0], 0)

    def test_robot_back_is_done_when_the_seats_server_takes_orders(self):
        self.all_out()
        self.sick("young", "14")
        code, out = self.step("robot-back", "a")
        self.assertEqual((code, standin.fills(1)), (0, True), out)
        code, out = self.step("robot-live", "a")
        self.assertEqual((code, standin.fills(1)), (0, True), out)

    def test_the_seats_server_goes_on_when_the_macs_robot_does_not_come(self):
        self.all_out()
        self.sick("refuse-com.percolator.pushfeed2-p1", "999")
        code, out = self.step("robot-back", "a")
        self.assertEqual((code, self.seat("a")["LIVE"], self.seat("a")["ORDERS"], self.seat("a")["desired"]), (3, "off", "live", 1), out)

    def test_a_new_image_begins_with_the_robot_that_posts_nothing(self):
        self.robots_away("a", "b")
        self.sick("watch-away")
        self.sick("silent", "b")
        Web.robot = "a88337c9" + "0" * 32
        code, out = self.step("robot-image", OLD)
        self.assertEqual((code, [self.seat(k)["image"] for k in "ab"]), (0, [IMG + OLD] * 2), out)

    def test_the_servers_of_the_image_before_sign_too(self):
        self.robots_away("a")
        Web.labels = {"2": {"perc.orders.sha": "db2877d567a07184696929c1bbbd5250199a4718"}}
        code, out = self.step("servers-live", "a")
        self.assertEqual((code, self.servers()), (0, (["mac", "aws", "mac"], [2, 2, 2])), out)

    def test_another_file_for_the_macs_servers(self):
        self.robots_away("a")
        self.assertEqual(self.step("servers-live", "a")[0], 0)
        self.sick("watch-away")
        lt = self.w / "home/leanmig/lanes/live-test-1225"
        name, runs = lambda n: (lt / f"svc/run/orders-bundle.{n}").read_text().strip(), lambda n: (self.w / f"runs-{n}").read_text().strip()
        code, out = self.step("mac-server", "1", STOCK)
        self.assertEqual((code, runs(0), standin.fills(0)), (0, STOCK, True), out)
        code, out = self.step("mac-server", "2", STOCK)
        self.assertEqual((code, name(1), self.mac(1, "livetest-orders")), (0, STOCK, False), "AWS has its key: only the name")
        self.sick("bad-files", f"2 {STOCK}\n")
        code, out = self.step("mac-server", "3", STOCK)
        self.assertEqual((code, name(2), runs(2), self.servers()[1]), (3, SLIM, SLIM, [2, 2, 2]), out)
        self.assertIn("again and takes orders", out)
        for bad in (("4",), ("1", "orders-server-34.mjs"), ("1", STOCK, "x"), ()):
            self.first(("mac-server", *bad), None)
        (lt / "frozen/orders" / SLIM).write_text("other bytes")
        self.first(("mac-server", "1", SLIM), None)

    def test_look_says_when_a_name_does_not_lead_there(self):
        self.sick("dns-1", "nowhere")
        self.assertEqual(self.step("look")[1].count("NOT BY ITS PUBLIC NAME"), 0)
        self.sick("name-late", "1000000")
        self.assertIn("order server 1: trades, BUT NOT BY ITS PUBLIC NAME", self.step("look")[1])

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

    def test_a_program_more_comes_with_the_next_image_too(self):
        """and a program less, or another address, does not"""
        file = lambda **p: json.dumps({"programs": {n: {"id": i, "sha256": "x"} for n, i in p.items()}, "dex": "D"})
        pack = lambda t: base64.b64encode(gzip.compress(t.encode())).decode()
        text = lambda k, n: gzip.decompress(base64.b64decode(self.seat(k)[n])).decode()
        w = self.state()
        for k in "eab":
            w["tds"][w["services"][k]["td"]]["containerDefinitions"][0]["environment"] += [{"name": n, "value": pack(file(core="P", old="O"))} for n in ("MANIFEST_GZ_B64", "MANIFEST_MORE_GZ_B64")[:1 if k == "e" else 2]]
        (self.w / "ecs.json").write_text(json.dumps(w))

        def says(new):
            def change(k, td):
                for e in td["containerDefinitions"][0]["environment"]:
                    if e["name"].startswith("MANIFEST"):
                        e["value"] = pack(new)
            return change
        more = file(core="P", old="O", stake="S")
        for new, want in ((more, 0), (file(core="P", stake="S"), 2), (file(core="Q", old="O", stake="S"), 2)):
            code, out = self.step("file-check", **self.plan_of(says(new)))
            self.assertEqual(code, want, out)
        for f in FILES:
            (self.root / f).write_text(more)
        for a in (("main-image", NEW), ("robot-image", NEW)):
            code, out = self.step(*a)
            self.assertEqual(code, 0, out)
        self.assertEqual([text("e", "MANIFEST_GZ_B64")] + [text(k, n) for k in "ab" for n in ("MANIFEST_GZ_B64", "MANIFEST_MORE_GZ_B64")], [more] * 5)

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
        code, out = self.step("indexer-back", **bad)
        self.assertEqual((code, self.calls(), "DONE" in out), (2, n, False), out)
        for _ in range(3):
            self.step("look", **bad)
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

    def back_refused(self, pair):
        """typed twice: nothing is changed, the task stays on that pair, no DONE, and the text names it and the command that looks"""
        for _ in range(2):
            n = self.calls()
            code, out = self.step("indexer-back")
            self.assertEqual((code, self.calls(), self.pair(), "DONE" in out), (2, n, pair, False), out)
            for word in ("REFUSED, nothing changed", "ecs.py look", pair[0], pair[1]):
                self.assertIn(word, out)

    def back_to(self, pair):
        code, out = self.step("indexer-back")
        self.assertEqual((code, self.pair(), "DONE indexer-back" in out), (0, pair, True), out)
        self.back_refused(pair)

    def test_back_after_a_third_indexer_that_did_not_start(self):
        self.on_b()
        code, out = self.step("indexer-new", self.THIRD, self.COPY_C, FAKE_BAD_IMAGE=IMG + self.THIRD)
        self.assertEqual((code, self.pair()), (3, self.B), out)
        self.back_refused(self.B)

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
        self.back_refused(self.B)
        self.state(copies=[self.OLD_COPY])
        Web.indexer = self.OLD_COPY[5:13] + "0" * 32
        then = re.search(r"ecs\.py (indexer-new sha256:\S+ lean-[0-9a-f]{8}\.sqlite)", self.step("indexer-back")[1])
        self.assertIsNotNone(then)
        code, out = self.step(*then[1].split())
        self.assertEqual((code, self.pair()), (0, self.A), out)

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
        self.back_refused(("6782", self.NEW_COPY))

    def test_three_indexers_in_any_order(self):
        """steps, cuts, lost connections and images that do not start, by lot. Image and copy never come apart; the way back changes something only on the pair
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
                if r.random() < .3:
                    extra["FAKE_BAD_IMAGE"] = IMG + r.choice(list(pairs.values()))[0]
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
                    else:
                        self.assertEqual(code, 2, (lot, said, out))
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
