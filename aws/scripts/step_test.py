"""step.py: the plan guard, and whole steps against stand-ins for tofu, the logs, launchctl, the Mac's servers and Cloudflare."""
import base64, json, os, pathlib, re, shutil, signal, subprocess, sys, tempfile, threading, time, unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

HERE = pathlib.Path(__file__).resolve().parent
OLD = "sha256:" + "1" * 64
NEW = "sha256:" + "2" * 64
IMG = "ghcr.io/dcccrypto/percolator-devnet-one@"
FEED = "7" * 44
TFVARS = f'''run    = true
live   = false # DRY
image  = "{IMG}{OLD}"
tunnel = true

seats = {{
  a = {{ pubkey = "5zKb", moved_key = true, tunnel = true, run = true, image = "{IMG}{OLD}" }}
  b = {{ pubkey = "F3Hi", moved_key = true, tunnel = true, run = true, image = "{IMG}{OLD}" }}
}}
snap_url = "https://example.invalid/api/lean/snapshot"
'''

# a stand-in for tofu: the "cloud" is a json file; a plan is the difference between it and what devnet.tfvars asks
FAKE_TOFU = r'''
import json, os, re, sys, pathlib
args = [a for a in sys.argv[1:]]
root = pathlib.Path(args[0].split("=", 1)[1]); cmd = args[1]; world = pathlib.Path(os.environ["FAKE_WORLD"])
if cmd in ("plan", "apply"):
    token = os.environ.get("AWS_SESSION_TOKEN", "")
    open(str(world) + ".tokens", "a").write(cmd + " " + token + "\n")
    if os.environ.get("FAKE_NEEDS_LOGIN") and not token.startswith("fetched-"):
        sys.exit("Error: ExpiredToken: the security token included in the request is expired")
hold = root / "hold.tf"
word = re.search(r'held = "([^"]*)"', hold.read_text())[1] if hold.exists() else ""
if cmd == "plan" and os.environ.get("FAKE_ROBOT_IN_PLAN"):  # somebody starts the Mac's robot while tofu plans
    open(str(world) + ".mac", "a").write("bootstrap gui/1 /x/com.percolator.pushfeed2-p" + os.environ["FAKE_ROBOT_IN_PLAN"] + ".plist\n")
if cmd == "plan" and word and f"-var=plan_read={word}" not in args:
    sys.exit("Error: HELD")
def want():
    t = (root / "devnet.tfvars").read_text(); m = (root / "../../hosts/manifest/devnet2/stack-manifest.public.json").resolve().read_text()
    top = lambda n: re.search(rf'(?m)^{n}[ \t]*=[ \t]*"?([^"\s#]*)', t).group(1)
    out = {"stack": {"image": top("image"), "env": {"LIVE": "on" if top("live") == "true" else "off", "MANIFEST_GZ_B64": m}, "run": top("run") == "true"}}
    copy = re.search(r'(?m)^indexer_copy[ \t]*=[ \t]*"([^"]*)"', t)
    out["stack"]["env"]["LITESTREAM_GZ_B64"] = copy.group(1) if copy else "lean-rewrite.sqlite"
    feeds = re.search(r'PFP_FIRST_FEEDS = "([^"]*)"', t)
    watch = re.search(r"(?m)^watch_pubkeys[ \t]*=[ \t]*\[([^\]]*)\]", t)
    if watch: out["stack"]["env"]["KEEPER_KEYS"] = ",".join(["own", *re.findall(r'"([^"]+)"', watch.group(1))])
    for k in ("a", "b"):
        line = re.search(rf"(?m)^[ \t]*{k} = \{{.*$", t).group(0)
        get = lambda n, d: (re.search(rf'\b{n} = "?([^",}}]*)"?', line) or [None, d])[1].strip()
        env = {"LIVE": "on" if get("live", "false") == "true" else "off", "ORDERS": "live" if get("orders_live", "false") == "true" else "dry", "MANIFEST_GZ_B64": m}
        if feeds: env["PFP_FIRST_FEEDS"] = feeds.group(1)
        out[k] = {"image": get("image", top("image")), "env": env, "run": get("run", "false") == "true"}
    said = lambda n: (re.search(rf'(?m)^{n}[ \t]*=[ \t]*"?([^"\s#]*)', t) or [None, ""])[1]
    s = out["stack"]; signs = said("live") == "true"; helps = said("helper") == "true"; helps_live = helps and said("helper_live") == "true"
    if helps:
        s["env"].update(HELPER="on", HELPER_LIVE="on" if helps_live else "off", HELPER_PUBKEY=said("helper_pubkey"), HELPER_NODES="n", HELPER_RPC_PER_MIN="60")
        s["secrets"] = ["HELPER_KEYPAIR"]
    if said("quiet_keepers"):
        s["env"]["QUIET_KEEPERS"] = ",".join([said("quiet_keepers"), *(["saver:aws=own"] if signs else []), *(["helper:aws=h"] if signs and helps_live else [])])
    return out
def td(s): return {"family": "f", "cpu": "256", "volume": [{"name": "data", "efs_volume_configuration": []}],
    "container_definitions": json.dumps([{"name": "c", "image": s["image"], "environment": [{"name": k, "value": v} for k, v in s["env"].items()], "secrets": [{"name": n, "valueFrom": "arn:" + n} for n in s.get("secrets", [])], "portMappings": []}])}
if cmd == "apply" and os.environ.get("FAKE_APPLY_FAIL"):
    sys.exit("Error: the apply fails")
if cmd == "fmt":  # as tofu fmt: the signs of neighbouring one-line settings are aligned
    f = root / args[2]; out, block = [], []
    def flush():
        w = max((len(n) for n, _ in block), default=0); out.extend(f"{n.ljust(w)} = {v}" for n, v in block); block.clear()
    for line in f.read_text().splitlines():
        m = re.match(r"^([a-z_]+)[ \t]*=[ \t]*(.*)$", line)
        if m and not m.group(2).endswith("{"): block.append((m.group(1), m.group(2)))
        else: flush(); out.append(line)
    flush(); f.write_text("\n".join(out) + "\n")
    sys.exit(0)
if cmd == "plan":
    out = [a for a in args if a.startswith("-out=")][0][5:]; pathlib.Path(out).write_text(json.dumps(want()))
elif cmd == "show":
    new = json.loads(pathlib.Path(args[-1]).read_text()); old = json.loads(world.read_text()); rc = []
    add = lambda a, actions, before=None, after=None, unknown=None: rc.append({"address": a, "change": {"actions": actions, "before": before, "after": after, "after_unknown": unknown or {}}})
    for k in ("stack", "a", "b"):
        o, n = old[k], new[k]; main = k == "stack"
        task = "aws_ecs_task_definition.stack" if main else f'aws_ecs_task_definition.seat["{k}"]'
        svc = "aws_ecs_service.stack" if main else f"aws_ecs_service.seat_{k}[0]"
        replaced = (o["image"], o["env"], o.get("secrets")) != (n["image"], n["env"], n.get("secrets"))
        if replaced: add(task, ["delete", "create"], td(o), td(n), {"arn": True})
        if main:
            has = lambda x, key: key in x["env"]
            if has(o, "HELPER") != has(n, "HELPER"):
                add("aws_iam_role_policy.exec", ["update"]); add("terraform_data.helper_ready[0]", ["create"] if has(n, "HELPER") else ["delete"])
            watched = lambda x, alarm: has(x, "QUIET_KEEPERS") and (x["run"] or not alarm)
            for address, alarm in ((f'aws_cloudwatch_{a}.quiet["{r}"]', a == "metric_alarm") for a in ("log_metric_filter", "metric_alarm") for r in ("saver", "helper")):
                if watched(o, alarm) != watched(n, alarm): add(address, ["create"] if watched(n, alarm) else ["delete"])
        if replaced or o["run"] != n["run"]:
            b = {"desired_count": int(o["run"]), "wait_for_steady_state": o["run"], "task_definition": "x"}
            add(svc, ["update"], b, {"desired_count": int(n["run"]), "wait_for_steady_state": n["run"], "task_definition": "x"}, {"task_definition": True} if replaced else {})
        if o["run"] != n["run"]:
            act = ["create"] if n["run"] else ["delete"]
            add("terraform_data.ready" if main else f'terraform_data.seats_ready["{k}"]', ["update"])
            for name in (("down", "memory") if main else ("seat_down", "seat_process")):
                add(f"aws_cloudwatch_metric_alarm.{name}[0]" if main else f'aws_cloudwatch_metric_alarm.{name}["{k}"]', act)
    extra = os.environ.get("FAKE_EXTRA")
    if extra: add(extra, ["delete"], {}, None)
    words = os.environ.get("FAKE_FILTER")
    if words and not pathlib.Path(str(world) + ".filtered").exists():
        for k in ("a", "b"):
            # the empty fields as the real provider shows them: null before, "" and {} after
            counts = lambda value, none, map_: [{"name": "m", "value": value, "default_value": none, "dimensions": map_}]
            add(f'aws_cloudwatch_log_metric_filter.seat["{k}"]', ["update"], {"name": "n", "pattern": "old", "metric_transformation": counts("1", None, None)},
                {"name": "other" if words == "name" else "n", "pattern": "new", "metric_transformation": counts("2" if words == "value" else "1", "", {})})
    print(json.dumps({"resource_changes": rc}))
elif cmd == "apply":
    if os.environ.get("FAKE_APPLY_SLOW"):
        import time
        pathlib.Path(str(world) + ".applying").write_text("1"); time.sleep(2)
    new = json.loads(pathlib.Path(args[-1]).read_text()); world.write_text(json.dumps(new))
    if os.environ.get("FAKE_FILTER"): pathlib.Path(str(world) + ".filtered").write_text("1")
    with open(str(world) + ".applies", "a") as f: f.write(json.dumps({k: [v["env"]["LIVE"], v["env"].get("ORDERS"), v["run"]] for k, v in new.items()}) + "\n")
'''

# ECS and the logs of the tasks that these settings would run. A task's id follows its definition, so only a new task is "new".
FAKE_AWS = r'''
import base64, gzip, hashlib, json, os, sys, pathlib
world = os.environ["FAKE_WORLD"]; w = json.loads(pathlib.Path(world).read_text()); a = sys.argv[1:]
if a[:2] == ["configure", "export-credentials"]:
    import time
    if os.environ.get("FAKE_LOGIN_GONE"): sys.exit("Error: your session has expired")
    if os.environ.get("AWS_ACCESS_KEY_ID") or os.environ.get("AWS_SESSION_TOKEN"): sys.exit("stand-in: read the profile, not the keys in the environment")
    count = pathlib.Path(world + ".logins"); n = int(count.read_text()) + 1 if count.exists() else 1; count.write_text(str(n))
    until = time.strftime("%Y-%m-%dT%H:%M:%S+00:00", time.gmtime(time.time() + int(os.environ.get("FAKE_LOGIN_SECONDS", "3600"))))
    print(json.dumps({"Version": 1, "AccessKeyId": "id", "SecretAccessKey": "s3cr3t-never-shown", "SessionToken": f"fetched-{n}", "Expiration": until}))
    sys.exit(0)
if os.environ.get("FAKE_NEEDS_LOGIN") and not os.environ.get("AWS_SESSION_TOKEN", "").startswith("fetched-"):
    sys.exit("An error occurred (ExpiredTokenException)")
opt = lambda n: a[a.index(n) + 1]
if a[:2] == ["sts", "get-caller-identity"]:
    print("111122223333"); sys.exit(0)
if a[:2] == ["s3api", "list-objects-v2"]:
    assert opt("--bucket") == "percolator-devnet-indexer-111122223333"
    print(json.dumps({"Contents": [{"Key": "x"}]}) if opt("--prefix") == os.environ.get("FAKE_COPY", "") + "/" else ""); sys.exit(0)
if a[:2] == ["ssm", "describe-parameters"]:  # names only: a value is never asked for
    name = opt("--parameter-filters").split("Values=")[1]
    print(json.dumps([name] if os.environ.get("FAKE_PARAMETER") else [])); sys.exit(0)
def unit(family): return "stack" if family.endswith("-one") else family[-1]
def old():  # FAKE_ROLLBACK: ECS went back to the task before (the first state)
    return json.loads(pathlib.Path(world + ".first").read_text())
def state(u): return (old() if os.environ.get("FAKE_ROLLBACK") == u else w)[u]
def tid(u): return u + "-" + hashlib.sha1(json.dumps([state(u)["image"], state(u)["env"]], sort_keys=True).encode()).hexdigest()[:8]
if a[:2] == ["ecs", "list-tasks"]:
    u = unit(opt("--family")); counter = pathlib.Path(world + ".stopping")
    if opt("--desired-status") == "RUNNING":
        print(json.dumps({"taskArns": [f"arn:task/{tid(u)}"] if state(u)["run"] else []}))
    else:  # a task told to stop is still going down for the next two looks
        left = int(counter.read_text()) if counter.exists() else 2
        if not state(u)["run"] and left:
            counter.write_text(str(left - 1)); print(json.dumps({"taskArns": [f"arn:task/stopping-{u}"]}))
        else:
            if not state(u)["run"]:
                open(world + ".mac", "a").write("ecs: nothing left\n")
            print(json.dumps({"taskArns": []}))
elif a[:2] == ["ecs", "describe-services"]:
    u = unit(opt("--services"))
    print(json.dumps({"services": [{"status": "ACTIVE", "desiredCount": int(state(u)["run"]), "taskDefinition": f"td/{u}"}]}))
elif a[:2] == ["ecs", "describe-tasks"]:
    arn = opt("--tasks"); u = arn.split("/")[1].replace("stopping-", "")[0:1]; u = "stack" if u == "s" else u
    print(json.dumps({"tasks": [{"taskArn": arn, "taskDefinitionArn": f"td/{u}", "lastStatus": "DEACTIVATING" if "stopping-" in arn else "RUNNING"}]}))
elif a[:2] == ["ecs", "describe-task-definition"]:
    s = state(opt("--task-definition").split("/")[1]); env = dict(s["env"])
    env["MANIFEST_GZ_B64"] = base64.b64encode(gzip.compress(env["MANIFEST_GZ_B64"].encode())).decode()
    print(json.dumps({"taskDefinition": {"containerDefinitions": [{"image": s["image"], "environment": [{"name": k, "value": v} for k, v in env.items()]}]}}))
else:
    group = opt("--log-group-name"); u = "stack" if group.endswith("/one") else group[-1]; s = state(u)
    if not opt("--log-stream-names").endswith("/" + tid(u)):
        print("[]"); sys.exit(0)
    if u == "stack":
        lines = [f'[saver] {{"keeper":"saver","mode":"{"live" if s["env"]["LIVE"] == "on" else "dry"}","looks":3}}', '[outsider] {"keeper":"outsider"}']
        if s["env"].get("HELPER"): lines.append(f'[helper] {{"keeper":"helper","mode":"{"live" if s["env"]["LIVE"] == "on" and s["env"]["HELPER_LIVE"] == "on" else "dry"}","looks":3,"markets":{os.environ.get("FAKE_HELPER_MARKETS", "64")}}}')
        if not os.environ.get("FAKE_NO_INDEXER"): lines.append("[indexer] 2026-12-29T00:00:00Z lean *** on http://127.0.0.1:8791  coreRules rewrite-v1")  # as AWS writes it: the word is in its rpc path, so it masks it
    else:
        idx = {"a": 1, "b": 2}[u]
        lines = [f'[pushfeed] PFP START pusher=x keyIdx={idx} mode={"live" if s["env"]["LIVE"] == "on" else "dryrun"}', f'sup: price server slot=9 peers={2 if s["env"]["ORDERS"] == "live" else 0} markets=3 fresh=3']
        if s["env"]["LIVE"] == "on" and not os.environ.get("FAKE_NO_LAND"): lines.append("[pushfeed] PFP LAND sig=abc slot=9")
        if os.environ.get("FAKE_NO_DRY") == u and s["env"]["LIVE"] == "off": lines = ["ALERT devnet-one process=pushfeed"]
    print(json.dumps(lines))
'''

FAKE_LAUNCHCTL = r'''
import os, sys
f = os.environ["FAKE_WORLD"] + ".mac"
if sys.argv[1] == "print":  # loaded, unless it was booted out and not in again; a price robot only once it was put in
    label = sys.argv[-1].rsplit("/", 1)[-1]
    there = not label.startswith("com.percolator.pushfeed2-")
    for l in open(f).read().splitlines() if os.path.exists(f) else []:
        if l.endswith("/" + label) or l.endswith("/" + label + ".plist"):
            there = {"bootout": False, "bootstrap": True}.get(l.split()[0], there)
    sys.exit(0 if there else 113)
open(f, "a").write(" ".join(sys.argv[1:]) + "\n")
'''


def mac_server_up(world, i):
    f, up = pathlib.Path(world + ".mac"), True
    for line in f.read_text().splitlines() if f.exists() else []:
        if line.endswith(f"com.percolator.livetest-orders{i}") or f"com.percolator.livetest-orders{i}.plist" in line:
            up = {"disable": False, "bootout": False, "enable": True, "bootstrap": True}.get(line.split()[0], up)
    return up


class Web(BaseHTTPRequestHandler):
    log = []  # (method, path, body)
    records = {}
    world = ""
    dns_broken = False

    def log_message(self, *a):
        pass

    def send(self, x):
        body = json.dumps(x).encode()
        self.send_response(200)
        self.send_header("content-length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        p = self.path
        if p.startswith("/registry/"):  # as ghcr.io: a token, the image's list of platforms, its manifest, its config with the labels
            if p.startswith("/registry/token?"):
                return self.send({"token": "t"})
            if self.headers.get("authorization") != "Bearer t":
                return self.send_error(401)
            kind, ref = p.split("/")[-2:]
            digit = ref[-1]
            if kind == "manifests" and ref.startswith("sha256:"):
                if ref.startswith("sha256:a"):
                    return self.send({"config": {"digest": "sha256:c" + digit}})
                return self.send({"manifests": [{"platform": {"architecture": "arm64"}, "digest": "sha256:a" + digit}]})
            head = {"1": "66326597", "2": "0123abcd", "3": "0123abcd"}[digit]
            return self.send({"config": {"Labels": {"perc.indexer.sha": head + "0" * 32}}})
        if p.startswith("/cf/zones?"):
            return self.send({"result": [{"id": "z1"}]})
        if p.startswith("/cf/zones/z1/dns_records?"):
            return self.send({"result": [{"id": p.split("name=")[1]}]})
        if p.startswith("/public/"):
            n = int(p.split("/")[2])
            if Web.records.get(f"devnet-price-{n}.percolator.trade", "").startswith("ecs-"):  # the AWS server answers: a dry one has no peers
                seat = json.loads(pathlib.Path(Web.world).read_text())["a" if n == 2 else "b"]
                return self.send({"idx": n - 1, "peers": 2 if seat["env"]["ORDERS"] == "live" else 0})
            if not mac_server_up(Web.world, n - 1):
                return self.send_error(502)
            return self.send({"idx": n - 1, "peers": 2})
        if p.startswith("/mac/"):
            i = int(p.split("/")[2]) - 24851
            if not mac_server_up(Web.world, i):
                return self.send_error(502)
            return self.send({"idx": i, "peers": 2})

    def do_PATCH(self):
        if Web.dns_broken:
            return self.send_error(403)
        body = json.loads(self.rfile.read(int(self.headers["content-length"])))
        Web.records[self.path.rsplit("/", 1)[1]] = body["content"]
        self.send({"success": True})


class Steps(unittest.TestCase):
    def setUp(self):
        self.tmp = pathlib.Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.tmp)
        server = ThreadingHTTPServer(("127.0.0.1", 0), Web)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        Web.records, Web.dns_broken, Web.world = {}, False, str(self.tmp / "world.json")
        base = f"http://127.0.0.1:{server.server_address[1]}"
        home = self.tmp / "home"
        self.run_dir = home / "leanmig/lanes/live-test-1225/svc/run"
        self.run_dir.mkdir(parents=True)
        (self.run_dir / "orders-extra.0.json").write_text('{"via":"cf-connecting-ip"}\n')
        for n in (0, 1, 2):
            (self.run_dir / f"orders-bundle.{n}").write_text("orders-server-34.mjs\n")
        cf = home / ".config/percolator-cloudflare"
        cf.mkdir(parents=True)
        (cf / "api.token").write_text("t\n")
        (cf / "devnet-launch-mac.id").write_text("mac-id\n")
        for n in (2, 3):
            (cf / f"aws-price-{n}.token").write_text(base64.b64encode(json.dumps({"a": "acc", "t": f"ecs-{n}", "s": "secret"}).encode()).decode())
        feeds = home / "leanmig/lanes/pushers-1225/switch"
        feeds.mkdir(parents=True)
        (feeds / "launch-feeds.txt").write_text(FEED + "\n")
        for name, code in (("tofu", FAKE_TOFU), ("awscli", FAKE_AWS), ("lctl", FAKE_LAUNCHCTL)):
            (self.tmp / f"{name}.py").write_text(code)
        self.world = self.tmp / "world.json"
        state = {"image": IMG + OLD, "env": {"LIVE": "off", "MANIFEST_GZ_B64": '{"programs":{}}', "LITESTREAM_GZ_B64": "lean-rewrite.sqlite"}, "run": True}
        seat = {"image": IMG + OLD, "env": {"LIVE": "off", "ORDERS": "dry", "MANIFEST_GZ_B64": '{"programs":{}}'}, "run": True}
        self.world.write_text(json.dumps({"stack": state, "a": seat, "b": seat}))
        pathlib.Path(str(self.world) + ".first").write_text(self.world.read_text())

        # the checkout: origin/main, and a clone of it where the steps run
        origin, self.root = self.tmp / "origin", self.tmp / "checkout"
        (origin / "aws/devnet").mkdir(parents=True)
        (origin / "aws/scripts").mkdir()
        (origin / "hosts/manifest/devnet2").mkdir(parents=True)
        (origin / "aws/devnet/devnet.tfvars").write_text(TFVARS)
        (origin / "hosts/manifest/devnet2/stack-manifest.public.json").write_text('{"programs":{}}')
        shutil.copy(HERE / "step.py", origin / "aws/scripts/step.py")
        self.git(origin, "init", "-q", "-b", "main")
        self.git(origin, "add", ".")
        self.git(origin, "commit", "-qm", "start")
        self.git(self.tmp, "clone", "-q", str(origin), str(self.root))
        self.origin = origin

        self.env = {"STEP_HOME": str(home), "STEP_TOFU": f"{sys.executable} {self.tmp}/tofu.py", "STEP_AWSCLI": f"{sys.executable} {self.tmp}/awscli.py",
                    "STEP_LAUNCHCTL": f"{sys.executable} {self.tmp}/lctl.py", "STEP_CF": base + "/cf", "STEP_PUBLIC": base + "/public/{n}/", "STEP_MAC": base + "/mac/{port}",
                    "STEP_WAIT": "0", "FAKE_WORLD": str(self.world), "STEP_REGISTRY": base + "/registry"}

    def git(self, cwd, *args):
        subprocess.run(["git", "-c", "user.name=t", "-c", "user.email=t@example.invalid", "-C", str(cwd), *args], check=True, capture_output=True)

    def step(self, *args, **extra):
        env = {**os.environ, **self.env, **extra}
        r = subprocess.run([sys.executable, str(self.root / "aws/scripts/step.py"), *args], env=env, capture_output=True, text=True, timeout=120)
        return r.returncode, r.stdout + r.stderr

    def tf(self):
        return (self.root / "aws/devnet/devnet.tfvars").read_text()

    def state(self):
        return json.loads(self.world.read_text())

    def applies(self):
        f = pathlib.Path(str(self.world) + ".applies")
        return [json.loads(x) for x in f.read_text().splitlines()] if f.exists() else []

    def tokens(self):
        return [x.split(" ", 1) for x in pathlib.Path(str(self.world) + ".tokens").read_text().splitlines()]

    def test_an_old_login_in_the_environment_is_replaced(self):
        code, out = self.step("seats-image", NEW, FAKE_NEEDS_LOGIN="1", AWS_ACCESS_KEY_ID="old", AWS_SESSION_TOKEN="old")
        self.assertEqual(code, 0, out)
        self.assertEqual(self.state()["a"]["image"], IMG + NEW)
        self.assertNotIn("s3cr3t", out)

    def test_a_login_that_is_gone_is_said_and_nothing_changes(self):
        code, out = self.step("seats-image", NEW, FAKE_LOGIN_GONE="1")
        self.assertEqual((code, self.applies(), self.tf()), (2, [], TFVARS), out)
        self.assertIn("sign in again", out)

    def test_a_login_about_to_run_out_is_renewed_before_the_apply(self):
        code, out = self.step("seats-image", NEW, FAKE_LOGIN_SECONDS="60")
        self.assertEqual(code, 0, out)
        used = {cmd: int(token.split("-")[1] or 0) for cmd, token in self.tokens() if "-" in token}
        self.assertIn("apply", used, out)
        self.assertGreater(used["apply"], used["plan"])

    def test_a_login_with_time_left_is_fetched_once(self):
        code, out = self.step("seats-image", NEW)
        self.assertEqual(code, 0, out)
        self.assertEqual(pathlib.Path(str(self.world) + ".logins").read_text(), "1")

    def mac(self):
        f = pathlib.Path(str(self.world) + ".mac")
        return [x.replace(f"gui/{os.getuid()}", "gui").split("/Library/")[0] for x in f.read_text().splitlines()] if f.exists() else []

    def test_nothing_to_change(self):
        code, out = self.step("plan")
        self.assertEqual((code, self.applies()), (0, []), out)
        self.assertIn("nothing to change", out)

    def hold(self, word):
        """main holds tofu (hold.tf); this stand-in for tofu says no to a plan without the word, as the real one"""
        (self.origin / "aws/devnet/hold.tf").write_text(f'# why\nlocals {{ held = "{word}" }}\n')
        self.git(self.origin, "add", ".")
        self.git(self.origin, "commit", "-qm", "hold")

    def test_no_step_and_no_way_back_while_tofu_is_held(self):
        code, out = self.step("price-live", "a")
        self.assertEqual(code, 0, out)
        before, applied, journal = self.state(), len(self.applies()), (self.root / "aws/devnet/.step-journal.json").read_text()
        self.hold("ecs-1")
        for args in (("seats-image", NEW), ("price-live", "b"), ("orders-live", "a"), ("manifest",), ("back",)):
            code, out = self.step(*args)
            self.assertEqual((code, self.state(), len(self.applies())), (2, before, applied), out)
            self.assertIn("When EC2 answers again", out)
        self.assertEqual((self.root / "aws/devnet/.step-journal.json").read_text(), journal)
        self.assertEqual([x for x in self.mac() if not x.startswith("ecs:")], [])
        code, out = self.step("plan")  # it is read, never applied
        self.assertEqual((code, len(self.applies())), (0, applied), out)
        self.hold("")
        code, out = self.step("back")
        self.assertEqual(code, 0, out)

    def test_a_held_plan_with_a_change_is_shown_and_not_applied(self):
        self.hold("ecs-1")
        w = self.state()
        w["b"] = {**w["b"], "env": {**w["b"]["env"], "LIVE": "on"}}
        self.world.write_text(json.dumps(w))
        code, out = self.step("plan")
        self.assertEqual((code, self.applies()), (2, []), out)
        self.assertIn('seat["b"]', out)

    def test_seats_image_and_back(self):
        code, out = self.step("seats-image", NEW)
        self.assertEqual(code, 0, out)
        w = self.state()
        self.assertEqual((w["a"]["image"], w["b"]["image"], w["stack"]["image"]), (IMG + NEW, IMG + NEW, IMG + OLD))
        self.assertEqual(w["a"]["env"]["PFP_FIRST_FEEDS"], FEED)
        code, out = self.step("back")
        self.assertEqual(code, 0, out)
        self.assertEqual((self.state()["a"]["image"], self.tf()), (IMG + OLD, TFVARS))

    def test_a_plan_that_does_more_is_refused_and_nothing_changes(self):
        for extra in ('aws_efs_file_system.seat["a-keep"]', "aws_ecs_service.stack"):
            code, out = self.step("price-live", "a", FAKE_EXTRA=extra)
            self.assertEqual((code, self.applies(), self.tf()), (2, [], TFVARS), out)
            self.assertIn(extra, out)

    def test_a_stale_setting_is_not_slipped_in(self):
        # the cloud signs on seat b; a checkout that lost it must not put it back to dry inside another step
        w = self.state()
        w["b"] = {**w["b"], "env": {**w["b"]["env"], "LIVE": "on"}}
        self.world.write_text(json.dumps(w))
        code, out = self.step("price-live", "a")
        self.assertEqual((code, self.applies()), (2, []), out)
        self.assertIn('seat["b"]', out)

    def test_price_live_and_back_stops_signing_before_the_setting(self):
        code, out = self.step("price-live", "a")
        self.assertEqual(code, 0, out)
        code, out = self.step("back")
        self.assertEqual(code, 0, out)
        a = [x["a"] for x in self.applies()]
        # live on; then: stopped (still live), off while stopped, running dry
        self.assertEqual(a, [["on", "dry", True], ["off", "dry", False], ["off", "dry", True]])
        self.assertEqual([x for x in self.mac() if not x.startswith("ecs:")], [], "a price step touches nothing on the Mac")

    def robot_in(self, n):
        with open(str(self.world) + ".mac", "a") as f:
            f.write(f"bootstrap gui/1 /x/com.percolator.pushfeed2-p{n}.plist\n")

    def refused_by_the_look(self, args, n, applies, **extra):
        before = self.tf()
        code, out = self.step(*args, **extra)
        self.assertEqual((code, len(self.applies()), self.tf()), (2, applies, before), out)
        self.assertIn(f"the Mac's com.percolator.pushfeed2-p{n} is loaded", out)

    def test_price_live_asks_the_same_look_as_ecs(self):
        for k, n in (("a", 1), ("b", 2)):
            self.robot_in(n)
            self.refused_by_the_look(("price-live", k), n, 0)
            self.assertEqual(self.step("back")[0], 2, "no way back is written for a step that did not begin")

    def test_the_look_is_at_the_robot_of_that_seat_only(self):
        self.robot_in(2)
        code, out = self.step("price-live", "a")
        self.assertEqual(code, 0, out)

    def test_a_seat_with_its_own_key_is_not_asked(self):
        (self.origin / "aws/devnet/devnet.tfvars").write_text(TFVARS.replace("moved_key = true", "moved_key = false"))
        self.git(self.origin, "commit", "-qam", "own keys")
        self.robot_in(1)
        code, out = self.step("price-live", "a")
        self.assertEqual(code, 0, out)

    def test_the_look_is_made_again_just_before_the_apply(self):
        self.refused_by_the_look(("price-live", "a"), 1, 0, FAKE_ROBOT_IN_PLAN="1")
        self.assertEqual(self.step("back")[0], 2, "no way back is written for a step that applied nothing")

    def test_a_second_run_of_price_live_asks_too(self):
        self.assertEqual(self.step("price-live", "a")[0], 0)
        self.robot_in(1)
        self.refused_by_the_look(("price-live", "a"), 1, 1)

    def test_every_step_that_replaces_a_live_seat_asks(self):
        self.assertEqual(self.step("price-live", "a")[0], 0)
        self.robot_in(1)
        new = self.tmp / "manifest.json"
        new.write_text('{"programs":{"x":{}}}')
        for args in (("seats-image", NEW), ("manifest", str(new)), ("orders-live", "a")):
            self.refused_by_the_look(args, 1, 1)
        self.assertFalse(self.disabled(1), "the Mac's order server is as before")

    def test_the_main_task_steps_do_not_ask(self):
        self.assertEqual(self.step("price-live", "a")[0], 0)
        self.robot_in(1)
        code, out = self.step("keeper-live")
        self.assertEqual(code, 0, out)

    def test_the_way_back_to_dry_is_never_stopped_by_the_look(self):
        self.assertEqual(self.step("price-live", "a")[0], 0)
        self.robot_in(1)
        code, out = self.step("back")
        self.assertEqual((code, self.state()["a"]["env"]["LIVE"], self.state()["a"]["run"]), (0, "off", True), out)

    def robot_out(self, n):
        with open(str(self.world) + ".mac", "a") as f:
            f.write(f"bootout gui/1/com.percolator.pushfeed2-p{n}\n")

    def test_the_way_back_of_the_order_step_stops_the_seat_and_asks_before_it_starts_it_again(self):
        self.assertEqual(self.step("price-live", "a")[0], 0)
        self.assertEqual(self.step("orders-live", "a")[0], 0)
        self.robot_in(1)
        code, out = self.step("back")  # the stop goes through; the seat, whose price setting stays on, is not put up again
        self.assertEqual((code, self.state()["a"]["run"], self.state()["a"]["env"]["ORDERS"]), (3, False, "dry"), out)
        self.assertIn("the Mac's com.percolator.pushfeed2-p1 is loaded", out)
        self.assertIn("it was not put up", out)
        self.robot_out(1)
        code, out = self.step("back")
        self.assertEqual((code, self.state()["a"]["run"], self.state()["a"]["env"]["ORDERS"]), (0, True, "dry"), out)

    def test_a_refused_way_back_of_an_image_goes_through_once_the_robot_is_out(self):
        self.assertEqual(self.step("price-live", "a")[0], 0)
        self.assertEqual(self.step("seats-image", NEW)[0], 0)
        applied = self.tf()
        self.robot_in(1)
        code, out = self.step("back")
        self.assertEqual((code, self.state()["a"]["image"], self.tf()), (2, IMG + NEW, applied), out)
        self.assertEqual(self.step("keeper-live")[0], 0, "another step is not in the way of a refused one")
        self.assertEqual(self.step("back")[0], 0)
        self.robot_out(1)
        code, out = self.step("back")
        self.assertEqual((code, self.state()["a"]["image"]), (0, IMG + OLD), out)

    def test_a_seat_that_fills_orders_is_asked_about_the_order_server_too(self):
        self.assertEqual(self.step("orders-live", "a")[0], 0)
        with open(str(self.world) + ".mac", "a") as f:
            f.write("bootstrap gui/1 /x/com.percolator.livetest-orders1.plist\n")
        before, n = self.tf(), len(self.applies())
        code, out = self.step("seats-image", NEW)
        self.assertEqual((code, len(self.applies()), self.tf()), (2, n, before), out)
        self.assertIn("the Mac's com.percolator.livetest-orders1 is loaded", out)

    def test_a_refused_order_step_has_moved_no_server_of_the_mac(self):
        self.assertEqual(self.step("price-live", "a")[0], 0)
        self.robot_in(1)
        had = self.mac()
        self.refused_by_the_look(("orders-live", "a"), 1, 1)
        self.assertEqual([x for x in self.mac()[len(had):] if not x.startswith("ecs:")], [])

    def test_without_launchctl_a_seat_step_is_refused_and_writes_nothing(self):
        code, out = self.step("price-live", "a", STEP_LAUNCHCTL=str(self.tmp / "none"))
        self.assertEqual((code, self.applies(), self.tf()), (2, [], TFVARS), out)
        self.assertIn("cannot ask launchctl", out)

    def test_a_failed_check_says_so_and_back_undoes(self):
        code, out = self.step("price-live", "b", FAKE_NO_LAND="1")
        self.assertEqual(code, 3, out)
        self.assertIn("Way back", out)
        code, out = self.step("back")
        self.assertEqual((code, self.state()["b"]["env"]["LIVE"], self.tf()), (0, "off", TFVARS.replace('b = { pubkey', 'b = { live = false, pubkey')), out)

    def test_indexer_new_takes_image_and_copy_together_and_back(self):
        code, out = self.step("indexer-new", NEW, "lean-0123abcd.sqlite", FAKE_COPY="lean-0123abcd.sqlite")
        self.assertEqual(code, 0, out)
        self.assertEqual((self.state()["stack"]["image"], self.state()["stack"]["env"]["LITESTREAM_GZ_B64"]), (IMG + NEW, "lean-0123abcd.sqlite"))
        self.assertIn('indexer_copy = "lean-0123abcd.sqlite"', self.tf())
        self.assertEqual(self.state()["a"]["image"], IMG + OLD)
        code, out = self.step("back")
        self.assertEqual(code, 0, out)
        self.assertEqual((self.state()["stack"]["image"], self.state()["stack"]["env"]["LITESTREAM_GZ_B64"]), (IMG + OLD, "lean-rewrite.sqlite"))
        self.assertEqual(self.tf(), TFVARS)

    def test_indexer_new_is_refused_without_a_copy_or_with_the_old_name(self):
        for args, extra in ((("lean-0123abcd.sqlite",), {}), (("lean-rewrite.sqlite",), {"FAKE_COPY": "lean-rewrite.sqlite"}), ((), {})):
            code, out = self.step("indexer-new", NEW, *args, **extra)
            self.assertEqual((code, self.applies(), self.tf()), (2, [], TFVARS), out)

    def test_indexer_new_is_not_done_if_the_indexer_does_not_start(self):
        code, out = self.step("indexer-new", NEW, "lean-0123abcd.sqlite", FAKE_COPY="lean-0123abcd.sqlite", FAKE_NO_INDEXER="1")
        self.assertEqual(code, 3, out)
        self.assertIn("on http", out)

    def test_indexer_new_takes_only_an_image_of_the_indexer_the_copy_is_named_after(self):
        code, out = self.step("indexer-new", OLD, "lean-0123abcd.sqlite", FAKE_COPY="lean-0123abcd.sqlite")  # the indexer of before
        self.assertEqual((code, self.applies(), self.tf()), (2, [], TFVARS), out)
        self.assertIn("66326597", out)
        self.assertEqual(self.step("indexer-new", NEW, "lean-0123abcd.sqlite", FAKE_COPY="lean-0123abcd.sqlite")[0], 0)
        tf = self.tf()
        self.assertEqual(self.step("indexer-new", OLD, "lean-0123abcd.sqlite", FAKE_COPY="lean-0123abcd.sqlite")[0], 2)
        self.assertEqual(self.tf(), tf)
        code, out = self.step("indexer-new", "sha256:" + "3" * 64, "lean-0123abcd.sqlite", FAKE_COPY="lean-0123abcd.sqlite")  # another image, same indexer
        self.assertEqual(code, 0, out)

    def test_no_plain_image_step_on_a_new_copy(self):
        self.assertEqual(self.step("indexer-new", NEW, "lean-0123abcd.sqlite", FAKE_COPY="lean-0123abcd.sqlite")[0], 0)
        tf = self.tf()
        code, out = self.step("keeper-image", OLD)
        self.assertEqual((code, self.tf(), self.state()["stack"]["image"]), (2, tf, IMG + NEW), out)
        self.assertIn("lean-0123abcd.sqlite", out)

    def test_keeper_live_and_back(self):
        code, out = self.step("keeper-live")
        self.assertEqual((code, self.state()["stack"]["env"]["LIVE"]), (0, "on"), out)
        code, out = self.step("back")
        self.assertEqual((code, self.state()["stack"]["env"]["LIVE"], self.state()["stack"]["run"]), (0, "off", True), out)

    HELPER = "H" * 44
    WATCHED = ("saver:mac=" + "S" * 44, "helper:mac=" + "M" * 44)

    def settings(self):
        return self.state()["stack"]["env"]

    def test_the_helper_starts_dry_then_signs_and_each_step_goes_back(self):
        code, out = self.step("helper-on", self.HELPER, FAKE_PARAMETER="1")
        self.assertEqual((code, self.settings()["HELPER"], self.settings()["HELPER_LIVE"], self.state()["stack"]["secrets"]), (0, "on", "off", ["HELPER_KEYPAIR"]), out)
        self.assertEqual(self.step("keeper-live")[0], 0)
        code, out = self.step("helper-live")
        self.assertEqual((code, self.settings()["HELPER_LIVE"]), (0, "on"), out)
        code, out = self.step("back")
        self.assertEqual((code, self.settings()["HELPER_LIVE"], self.settings()["LIVE"], self.state()["stack"]["run"]), (0, "off", "on", True), out)
        self.assertEqual(self.step("back")[0], 0)  # keeper-live
        code, out = self.step("back")
        self.assertEqual((code, "HELPER" in self.settings(), self.state()["stack"].get("secrets")), (0, False, None), out)

    def test_no_helper_without_its_parameter_or_address(self):
        for args, said in ((("helper-on", self.HELPER), "there is no parameter"), (("helper-on", "x"), "PUBLIC address"), (("helper-live",), "helper-on first")):
            code, out = self.step(*args)
            self.assertEqual((code, self.applies(), self.tf()), (2, [], TFVARS), out)
            self.assertIn(said, out)

    def test_a_helper_that_sees_no_market_does_not_pass(self):
        code, out = self.step("helper-on", self.HELPER, FAKE_PARAMETER="1", FAKE_HELPER_MARKETS="0")
        self.assertEqual(code, 3, out)
        self.assertIn("Way back", out)

    def test_no_live_helper_on_a_task_that_signs_nothing(self):
        self.assertEqual(self.step("helper-on", self.HELPER, FAKE_PARAMETER="1")[0], 0)
        code, out = self.step("helper-live")
        self.assertEqual((code, self.settings()["HELPER_LIVE"]), (2, "off"), out)

    def test_the_quiet_watch_goes_on_follows_who_signs_and_goes_back(self):
        code, out = self.step("quiet-watch", *self.WATCHED)
        self.assertEqual((code, self.settings()["QUIET_KEEPERS"]), (0, ",".join(self.WATCHED)), out)
        code, out = self.step("keeper-live")
        self.assertEqual((code, self.settings()["QUIET_KEEPERS"].split(",")[-1]), (0, "saver:aws=own"), out)
        code, out = self.step("back")
        self.assertEqual((code, self.settings()["LIVE"], self.settings()["QUIET_KEEPERS"]), (0, "off", ",".join(self.WATCHED)), out)
        code, out = self.step("back")
        self.assertEqual((code, "QUIET_KEEPERS" in self.settings()), (0, False), out)

    def test_quiet_watch_wants_named_keepers(self):
        code, out = self.step("quiet-watch", "S" * 44)
        self.assertEqual((code, self.applies()), (2, []), out)

    def main_adds(self, line):
        f = self.origin / "aws/devnet/devnet.tfvars"
        f.write_text(f.read_text() + line + "\n")
        self.git(self.origin, "commit", "-qam", "a merged change that waits for an apply")

    def filtered(self):
        return pathlib.Path(str(self.world) + ".filtered").exists()

    def test_what_waits_for_an_apply_rides_along_with_a_step(self):
        new = self.tmp / "manifest.json"
        new.write_text('{"programs":{},"launcherCfg":"x"}')
        for args in (("keeper-live",), ("manifest", str(new)), ("seats-image", NEW), ("price-live", "a")):
            with self.subTest(step=args[0]):
                self.setUp()
                self.main_adds('watch_pubkeys = ["one", "two"]')
                code, out = self.step(*args, FAKE_FILTER="words")
                self.assertEqual((code, self.state()["stack"]["env"].get("KEEPER_KEYS"), self.filtered()), (0, "own,one,two", True), out)

    def test_the_way_back_is_open_while_something_waits(self):
        self.assertEqual(self.step("keeper-live")[0], 0)
        self.main_adds('watch_pubkeys = ["one"]')
        code, out = self.step("back", FAKE_FILTER="words")
        self.assertEqual((code, self.state()["stack"]["env"]["LIVE"], self.state()["stack"]["env"].get("KEEPER_KEYS"), self.filtered()), (0, "off", "own,one", True), out)

    def test_only_the_words_of_the_alarm_filter_ride_along(self):
        for what in ("name", "value"):
            code, out = self.step("keeper-live", FAKE_FILTER=what)
            self.assertEqual((code, self.applies()), (2, []), out)
            self.assertIn("log_metric_filter", out)

    def test_plan_alone_applies_nothing_that_waits(self):
        self.main_adds('watch_pubkeys = ["one"]')
        code, out = self.step("plan", FAKE_FILTER="words")
        self.assertEqual((code, self.applies(), self.filtered()), (2, [], False), out)

    def test_orders_live_moves_mac_then_cloud_then_name_and_back(self):
        code, out = self.step("orders-live", "a")
        self.assertEqual(code, 0, out)
        self.assertEqual(self.state()["a"]["env"]["ORDERS"], "live")
        self.assertEqual(Web.records, {"devnet-price-2.percolator.trade": "ecs-2.cfargotunnel.com"})
        self.assertEqual(json.loads((self.run_dir / "orders-extra.0.json").read_text())["peers"][1], "wss://devnet-price-2.percolator.trade")
        self.assertIn("disable gui/com.percolator.livetest-orders1", self.mac())
        self.assertNotIn("secret", out)
        code, out = self.step("back")
        self.assertEqual(code, 0, out)
        self.assertEqual(self.state()["a"]["env"]["ORDERS"], "dry")
        self.assertEqual(Web.records, {"devnet-price-2.percolator.trade": "mac-id.cfargotunnel.com"})
        self.assertNotIn("peers", json.loads((self.run_dir / "orders-extra.0.json").read_text()))
        m = self.mac()
        self.assertGreater(m.index("enable gui/com.percolator.livetest-orders1"), m.index("disable gui/com.percolator.livetest-orders1"))
        self.assertIn("enable gui/com.percolator.livetest-servers-watch", m)
        # the Mac's server comes back only after nothing of the seat was left running on AWS
        self.assertLess(m.index("ecs: nothing left"), m.index("enable gui/com.percolator.livetest-orders1"))

    def test_orders_live_refused_puts_the_mac_back(self):
        code, out = self.step("orders-live", "a", FAKE_EXTRA="aws_ecs_service.stack")
        self.assertEqual((code, self.tf(), Web.records), (2, TFVARS, {}), out)
        self.assertIn("enable gui/com.percolator.livetest-orders1", self.mac())
        self.assertNotIn("peers", json.loads((self.run_dir / "orders-extra.0.json").read_text()))

    def test_orders_live_waits_for_the_new_servers_on_the_mac(self):
        (self.run_dir / "orders-bundle.1").unlink()
        code, out = self.step("orders-live", "a")
        self.assertEqual((code, self.applies(), self.tf()), (2, [], TFVARS), out)
        self.assertNotIn("disable gui/com.percolator.livetest-orders1", self.mac())

    def disabled(self, i=1):
        return not mac_server_up(str(self.world), i)

    def test_orders_live_run_again_and_refused_leaves_the_mac_server_stopped(self):
        self.assertEqual(self.step("orders-live", "a")[0], 0)
        code, out = self.step("orders-live", "a", FAKE_EXTRA="aws_ecs_service.stack")
        self.assertEqual((code, self.state()["a"]["env"]["ORDERS"], self.disabled()), (2, "live", True), out)

    def test_an_apply_that_failed_then_worked_is_undone_to_dry(self):
        for name, key in (("orders-live", "ORDERS"), ("price-live", "LIVE")):
            self.assertEqual(self.step(name, "a", FAKE_APPLY_FAIL="1")[0], 3)
            self.assertEqual(self.step(name, "a")[0], 0)
            code, out = self.step("back")
            self.assertEqual((code, self.state()["a"]["env"][key]), (0, "dry" if key == "ORDERS" else "off"), out)
            self.assertNotIn("orders_live = true", self.tf())
            self.assertNotIn("live = true", self.tf().split("seats")[1])
            self.assertFalse(self.disabled())
            self.assertEqual(self.step("back")[0], 2, "one step, one way back")

    def test_back_after_an_apply_that_changed_nothing(self):
        self.assertEqual(self.step("orders-live", "a", FAKE_APPLY_FAIL="1")[0], 3)
        self.assertTrue(self.disabled())
        code, out = self.step("back")
        self.assertEqual((code, self.state()["a"]["env"]["ORDERS"], self.disabled()), (0, "dry", False), out)

    def test_a_task_that_will_not_come_up_dry_is_left_stopped(self):
        self.assertEqual(self.step("price-live", "a")[0], 0)
        code, out = self.step("back", FAKE_NO_DRY="a")
        self.assertEqual((code, self.state()["a"]["run"], self.state()["a"]["env"]["LIVE"]), (3, False, "off"), out)
        self.assertIn("left STOPPED", out)

    def test_a_rolled_back_task_is_not_done(self):
        for name, unit in (("price-live", "a"), ("keeper-live", "stack")):
            code, out = self.step(name, *(["a"] if unit == "a" else []), FAKE_ROLLBACK=unit)
            self.assertEqual(code, 3, out)
            self.assertIn("no running task has these settings", out)
            self.assertEqual(self.step("back")[0], 0)

    def test_dns_that_can_not_be_changed_back_is_said(self):
        self.assertEqual(self.step("orders-live", "a")[0], 0)
        Web.dns_broken = True
        code, out = self.step("back")
        self.assertEqual((code, self.disabled()), (3, False), out)
        self.assertIn("still points at AWS", out)

    def test_dns_set_back_by_hand_lets_back_finish(self):
        self.assertEqual(self.step("orders-live", "a")[0], 0)
        Web.dns_broken = True
        self.assertEqual(self.step("back")[0], 3)
        Web.records["devnet-price-2.percolator.trade"] = "mac-id.cfargotunnel.com"  # the token still cannot
        code, out = self.step("back")
        self.assertEqual((code, self.disabled()), (0, False), out)

    def test_no_mac_server_is_started_for_a_key_aws_can_still_sign_with(self):
        # a: moved; its way back fails at the apply
        self.assertEqual(self.step("orders-live", "a")[0], 0)
        self.assertEqual(self.step("back", FAKE_APPLY_FAIL="1")[0], 3)
        self.assertEqual(self.state()["a"]["env"]["ORDERS"], "live")
        code, out = self.step("orders-live", "b")
        self.assertEqual((self.state()["a"]["env"]["ORDERS"], self.disabled(1)), ("live", True), out)

    def test_a_lost_setting_does_not_start_the_mac_server(self):
        self.assertEqual(self.step("orders-live", "a")[0], 0)
        (self.root / "aws/devnet/devnet.tfvars").write_text(TFVARS)
        code, out = self.step("orders-live", "b")
        self.assertEqual((code, self.state()["a"]["env"]["ORDERS"], self.disabled(1)), (2, "live", True), out)

    def test_an_interrupted_apply_is_let_finish(self):
        env = {**os.environ, **self.env, "FAKE_APPLY_SLOW": "1"}
        p = subprocess.Popen([sys.executable, str(self.root / "aws/scripts/step.py"), "price-live", "a"], env=env,
                             stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, start_new_session=True)
        marker = pathlib.Path(str(self.world) + ".applying")
        for _ in range(600):
            if marker.exists():
                break
            time.sleep(0.05)
        os.killpg(p.pid, signal.SIGINT)  # as ctrl-C in a terminal: the whole group
        out = p.communicate(timeout=60)[0]
        self.assertEqual((p.returncode, self.state()["a"]["env"]["LIVE"]), (3, "on"), out)
        self.assertIn("interrupted", out)
        self.assertEqual(self.step("back")[0], 0)
        self.assertEqual(self.state()["a"]["env"]["LIVE"], "off")

    def test_applied_settings_left_aside_by_a_killed_run_come_back(self):
        self.assertEqual(self.step("seats-image", NEW)[0], 0)
        applied = self.tf()
        (self.root / "aws/devnet/.step-applied.bak").write_text(json.dumps({"aws/devnet/devnet.tfvars": applied}))
        (self.root / "aws/devnet/devnet.tfvars").write_text(TFVARS)  # killed between checkout and write-back
        code, out = self.step("plan")
        self.assertEqual((code, self.tf()), (0, applied), out)

    def test_what_a_step_writes_is_formatted_and_the_next_step_still_edits_it(self):
        self.assertEqual(self.step("seats-image", NEW)[0], 0)
        self.assertIn("pushfeed_env = {", self.tf())
        self.assertRegex(self.tf(), r"(?m)^snap_url     = ")  # aligned with pushfeed_env under it
        feeds = self.tmp / "home/leanmig/lanes/pushers-1225/switch/launch-feeds.txt"
        feeds.write_text("8" * 44 + "\n")
        code, out = self.step("seats-image", OLD)
        self.assertEqual((code, self.state()["a"]["env"]["PFP_FIRST_FEEDS"]), (0, "8" * 44), out)

    def test_manifest_replaces_all_three(self):
        new = self.tmp / "manifest.json"
        new.write_text('{"programs":{},"launcherCfg":"x"}')
        code, out = self.step("manifest", str(new))
        self.assertEqual(code, 0, out)
        self.assertEqual({k: v["env"]["MANIFEST_GZ_B64"] for k, v in self.state().items()}, {k: new.read_text() for k in ("stack", "a", "b")})

    def test_the_way_back_of_a_second_manifest_is_the_first_one(self):
        # one place, new content each time, as the switch's file is taken (no argument)
        new = self.tmp / "manifest.json"
        first, second = '{"programs":{},"launcherCfg":"first"}', '{"programs":{},"launcherCfg":"second"}'
        for text in (first, second, second):  # the third run has nothing new: the way back stays
            new.write_text(text)
            code, out = self.step("manifest", str(new))
            self.assertEqual(code, 0, out)
        code, out = self.step("back")
        self.assertEqual(code, 0, out)
        self.assertEqual({k: v["env"]["MANIFEST_GZ_B64"] for k, v in self.state().items()}, {k: first for k in ("stack", "a", "b")}, out)

    def test_the_checkout_follows_main_and_keeps_what_was_applied(self):
        self.assertEqual(self.step("seats-image", NEW)[0], 0)
        # main records the same, and adds a line of its own
        (self.origin / "aws/devnet/devnet.tfvars").write_text(self.tf() + "sentry = false\n")
        self.git(self.origin, "commit", "-qam", "record")
        code, out = self.step("price-live", "a")
        self.assertEqual(code, 0, out)
        self.assertRegex(self.tf(), r"(?m)^sentry += false$")
        self.assertIn(NEW, self.tf())
        self.assertIn("live = true", self.tf())

    def test_a_main_that_says_otherwise_stops_the_step(self):
        self.assertEqual(self.step("seats-image", NEW)[0], 0)
        other = TFVARS.replace(OLD, "sha256:" + "3" * 64)
        (self.origin / "aws/devnet/devnet.tfvars").write_text(other)
        self.git(self.origin, "commit", "-qam", "another image")
        before, n = self.tf(), len(self.applies())
        for again in range(2):  # refused the second time too
            code, out = self.step("price-live", "a")
            self.assertEqual((code, len(self.applies()), self.tf()), (2, n, before), out)

    def test_settings_committed_in_the_checkout_are_not_dropped(self):
        self.assertEqual(self.step("seats-image", NEW)[0], 0)
        self.git(self.root, "commit", "-qam", "applied")  # as on 29 Dec: recorded here and not yet on main
        (self.origin / "later.txt").write_text("x\n")
        self.git(self.origin, "add", ".")
        self.git(self.origin, "commit", "-qm", "main moves")
        code, out = self.step("price-live", "a")
        self.assertEqual(code, 0, out)
        self.assertIn(NEW, self.tf())
        self.assertIn("live = true", self.tf())
        self.assertIn("a commit that is not on main", out)

    def test_another_file_committed_in_the_checkout_stops_the_step_by_name(self):
        (self.root / "local-note.txt").write_text("mine\n")
        self.git(self.root, "add", "local-note.txt")
        self.git(self.root, "commit", "-qm", "local")
        code, out = self.step("seats-image", NEW)
        self.assertEqual((code, self.applies()), (2, []), out)
        self.assertIn("local-note.txt", out)
        self.assertIn("a commit that is not on main", out)

    def test_back_of_an_image_for_seats_that_had_none_of_their_own(self):
        plain = TFVARS.replace(f', image = "{IMG}{OLD}" }}', " }")
        (self.origin / "aws/devnet/devnet.tfvars").write_text(plain)
        self.git(self.origin, "commit", "-qam", "seats follow image")
        w = self.state()
        self.assertEqual(self.step("plan")[0], 0)
        self.assertEqual(self.step("seats-image", NEW)[0], 0)
        code, out = self.step("back")
        self.assertEqual((code, self.state()["a"]["image"], self.tf()), (0, IMG + OLD, plain), out)


class Guard(unittest.TestCase):
    def setUp(self):
        sys.path.insert(0, str(HERE))
        self.addCleanup(sys.path.remove, str(HERE))
        import step
        self.s = step

    def task(self, before, after, **rule):
        c = lambda d: {"family": "f", "volume": d.pop("volume", []), "container_definitions": json.dumps([{"name": "c", "image": "i", **d}])}
        plan = {"resource_changes": [{"address": "t", "change": {"actions": ["delete", "create"], "before": c(before), "after": c(after), "after_unknown": {}}}]}
        return self.s.guard(plan, {"t": {"kind": "task", **rule}})[1]

    def test_empty_is_absent_and_iam_default_is_disabled(self):
        efs = lambda iam: [{"name": "keep", "efs_volume_configuration": [{"file_system_id": "fs", "authorization_config": [{"access_point_id": "ap", "iam": iam}]}]}]
        self.assertEqual(self.task({"portMappings": [], "linuxParameters": {"capabilities": {"add": []}}, "volume": efs("")},
                                   {"linuxParameters": {"capabilities": {}}, "volume": efs("DISABLED")}), [])

    def test_as_a_real_plan_shows_an_unchanged_attribute(self):
        d = {"family": "f", "container_definitions": json.dumps([{"name": "c", "image": "i"}])}
        plan = {"resource_changes": [{"address": "t", "change": {"actions": ["delete", "create"], "before": {**d, "ipc_mode": "", "pid_mode": ""}, "after": {**d, "ipc_mode": None}, "after_unknown": {}}}]}
        self.assertEqual(self.s.guard(plan, {"t": {"kind": "task"}})[1], [])

    def test_anything_else_is_named(self):
        self.assertIn("setting LIVE changes", self.task({"environment": [{"name": "LIVE", "value": "off"}]}, {"environment": [{"name": "LIVE", "value": "on"}]})[0])
        self.assertIn("image changes", self.task({}, {"image": "j"}, image="k")[0])
        self.assertIn("secrets changes", self.task({}, {"secrets": [{"name": "K", "valueFrom": "arn"}]})[0])
        self.assertIn("volumes change", self.task({"volume": [{"name": "keep"}]}, {"volume": []})[0])
        key = lambda n, arn: {"secrets": [{"name": n, "valueFrom": arn}]}
        self.assertEqual(self.task({}, key("H", "arn"), secrets=("H",)), [])
        self.assertIn("secret K changes", self.task({}, key("K", "arn"), secrets=("H",))[0])
        self.assertIn("secret H changes", self.task(key("H", "arn"), key("H", "other"), secrets=("H",))[0])  # never pointed elsewhere
        self.assertIn("setting LIVE changes", self.task({"environment": [{"name": "LIVE", "value": "on"}]}, {"environment": [{"name": "LIVE", "value": "off"}]}, env={"LIVE": "on"})[0])


class RunbookCommands(unittest.TestCase):
    def test_a_script_the_runbook_calls_by_its_path_can_be_run(self):
        repo = HERE.parent.parent
        bare = set()
        for doc in ("aws/RUNBOOK.md", "aws/README.md"):
            for runner, path in re.findall(r"(?<![\w/.-])(?:(node|python3|bash|sh) +)?(aws/scripts/[\w.-]+\.(?:py|sh|mjs))", (repo / doc).read_text()):
                if not runner:
                    bare.add(path)
        self.assertIn("aws/scripts/step.py", bare)
        self.assertEqual([p for p in sorted(bare) if not os.access(repo / p, os.X_OK)], [])


if __name__ == "__main__":
    unittest.main()
