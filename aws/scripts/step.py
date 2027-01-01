#!/usr/bin/env python3
"""One command for each step of the switch on AWS, run by whoever applies, from their checkout, with AWS credentials in the environment.

  step.py plan                    plan only: what an apply of today's settings would change (expected: nothing)
  step.py seats-image sha256:..   both seats to that image (W4). The main task is not touched.
  step.py keeper-image sha256:..  the main task to that image (W5). Indexer and limit store are away some minutes.
  step.py indexer-new sha256:.. lean-<8 hex>.sqlite
                                  the main task to an image with a new indexer, on a NEW copy of its database that seed-indexer.py put there.
                                  The copy of before is left as it is: `back` reads it again. Indexer away some minutes.
  step.py keeper-live             the saver signs (W6)
  step.py helper-on PUBKEY        a helper beside the Mac's, DRY, with its own key (parameter helper-keypair). RUNBOOK-second-keeper.md
  step.py helper-live             that helper signs
  step.py quiet-watch role:name=address ..
                                  the keepers elsewhere that the task misses when they stop signing, and the alarm for it
  step.py manifest [FILE]         the public stack manifest of the switch (W6b). Main task and seats are replaced.
  step.py price-live a|b          a seat's robot posts (W7). First read the private page (aws/RUNBOOK-failures.md).
                                  A step that puts up a running seat asks the same look as ecs.py (the Mac's job for its robot or order
                                  server loaded = refused), so it runs on the Mac that runs those jobs.
  step.py orders-live a|b         a seat's price server takes over the Mac's (W7): Mac, then AWS, then DNS
  step.py back                    undo the last step

A step brings the checkout's code to origin/main (keeping what was applied), edits aws/devnet/devnet.tfvars, plans, and applies ONLY if the plan
changes what that step changes and nothing else. Then it reads the logs until it sees what it must see.
Exit: 0 done. 2 refused, nothing applied. 3 applied (or partly), a check failed: run `step.py back`, or send the output.
"""
import base64, datetime, fcntl, gzip, json, os, pathlib, re, shlex, subprocess, sys, tempfile, time, urllib.request

ROOT = pathlib.Path(__file__).resolve().parents[2]
TF, MANIFEST = "aws/devnet/devnet.tfvars", "hosts/manifest/devnet2/stack-manifest.public.json"
JOURNAL, LOCK, SAVED = "aws/devnet/.step-journal.json", "aws/devnet/.step-lock", "aws/devnet/.step-applied.bak"
REGION, CLUSTER = "eu-west-2", "percolator-devnet"
HOME = pathlib.Path(os.environ.get("STEP_HOME", os.path.expanduser("~")))
TOFU, AWSCLI, LAUNCHCTL = (shlex.split(os.environ.get(k, d)) for k, d in (("STEP_TOFU", "tofu"), ("STEP_AWSCLI", "aws"), ("STEP_LAUNCHCTL", "launchctl")))
CF = os.environ.get("STEP_CF", "https://api.cloudflare.com/client/v4")
REGISTRY = os.environ.get("STEP_REGISTRY", "https://ghcr.io")  # public: read for the labels of an image
PUBLIC = os.environ.get("STEP_PUBLIC", "https://devnet-price-{n}.percolator.trade/")
MAC = os.environ.get("STEP_MAC", "http://127.0.0.1:{port}/")
WAIT = float(os.environ.get("STEP_WAIT", "1"))  # 0 in tests
ZONE = "percolator.trade"
SEAT_IDX = {"a": 1, "b": 2}  # place of the seat's key in the price set; the Mac keeps 0
DIGEST = re.compile(r"sha256:[0-9a-f]{64}")
IMAGE = "ghcr.io/dcccrypto/percolator-devnet-one@"
COPY = re.compile(r"lean-[0-9a-f]{8}\.sqlite")  # a new copy of the indexer's database, named after its head
FORBIDDEN = [r"ALERT devnet-one", r"cannot write", r"PFP ALERT kind=no_list", r"PFP ALERT kind=key_not_live"]
PUBKEY = re.compile(r"[1-9A-HJ-NP-Za-km-z]{32,44}")
KEEPER_NAMED = re.compile(r"(saver|helper):[a-z0-9-]{1,20}=[1-9A-HJ-NP-Za-km-z]{32,44}")
HELPER_ENV = ("HELPER", "HELPER_LIVE", "HELPER_PUBKEY", "HELPER_NODES", "HELPER_RPC_PER_MIN")
QUIET_FOLLOWS = {"QUIET_KEEPERS": None}  # which AWS keepers are missed follows from which of them sign


class Refused(Exception):
    pass


class Failed(Exception):
    pass


def say(text):
    print(time.strftime("%H:%M:%SZ ", time.gmtime()) + text, flush=True)


# ---- the login -----------------------------------------------------------------------------------------------------------------------------
# A key handed over in the environment lives for minutes; a chain of steps, or one slow plan, outlives it (28 Dec: manifest stopped in the middle
# of its plan and left the state locked). So the step asks the profile itself, and again when little is left. STEP_PROFILE="" = leave it alone.
PROFILE = os.environ.get("STEP_PROFILE", "percolator")
KEYS = ("AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_SESSION_TOKEN")
until = 0.0  # when the keys fetched last run out


def login(margin=600):
    global until
    if not PROFILE or until - time.time() > margin:
        return
    env = {k: v for k, v in os.environ.items() if k not in KEYS}
    r = subprocess.run(AWSCLI + ["configure", "export-credentials", "--profile", PROFILE, "--format", "process"], capture_output=True, text=True, env=env)
    if r.returncode:  # stdout is never shown: it is where the keys are
        raise Failed(f"cannot get a fresh login for profile {PROFILE}: sign in again (login --profile {PROFILE}), then run the step again\n{r.stderr[-500:]}")
    got = json.loads(r.stdout)
    os.environ.update({k: got[f] for k, f in zip(KEYS, ("AccessKeyId", "SecretAccessKey", "SessionToken")) if got.get(f)})
    os.environ.pop("AWS_PROFILE", None)
    end = got.get("Expiration")
    until = datetime.datetime.fromisoformat(end.replace("Z", "+00:00")).timestamp() if end else float("inf")


def run(cmd, **kw):
    if cmd[:1] in (TOFU[:1], AWSCLI[:1]):
        login()
    r = subprocess.run(cmd, capture_output=True, text=True, **kw)
    if r.returncode:
        said = (r.stdout + r.stderr)[-3000:]
        if "ExpiredToken" in said:
            said += "\nthe login ran out: run the step again. If tofu then says the state is locked, nobody else is applying and the lock is yours: force-unlock it"
        raise Failed(f"{' '.join(cmd[:4])} ...: exit {r.returncode}\n{said}")
    return r.stdout


def run_to_the_end(cmd):
    """an apply is never cut short: tofu gets a session of its own, so ctrl-C (or whoever kills this script) leaves it to finish and unlock"""
    with tempfile.TemporaryFile("w+") as out:
        p = subprocess.Popen(cmd, stdout=out, stderr=subprocess.STDOUT, start_new_session=True)
        stopped = False
        while True:
            try:
                p.wait()
                break
            except KeyboardInterrupt:
                stopped = True
                say("interrupted: the apply is running and is let finish")
        out.seek(0)
        if p.returncode or stopped:
            raise Failed(f"{' '.join(cmd[:4])} ...: " + ("interrupted" if stopped else f"exit {p.returncode}") + f"\n{out.read()[-3000:]}")


# ---- devnet.tfvars -------------------------------------------------------------------------------------------------------------------------
def seat_line(text, seat):
    found = [m for m in re.finditer(rf"(?m)^[ \t]*{seat}[ \t]*=[ \t]*\{{.*\}}[ \t]*$", text)]
    if len(found) != 1:
        raise Refused(f"devnet.tfvars: expected one line `{seat} = {{ ... }}`, found {len(found)}")
    return found[0]


def seats_of(text):
    return [s for s in ("a", "b") if re.search(rf"(?m)^[ \t]*{s}[ \t]*=[ \t]*\{{[^\n]*pubkey", text)]


def seat_get(text, seat, key):
    m = re.search(rf'\b{key}[ \t]*=[ \t]*("[^"]*"|true|false)', seat_line(text, seat).group(0))
    return m.group(1) if m else None


def seat_set(text, seat, key, literal):
    m = seat_line(text, seat)
    line = m.group(0)
    if re.search(rf"\b{key}[ \t]*=", line):
        line = re.sub(rf'\b{key}[ \t]*=[ \t]*("[^"]*"|true|false)', lambda _: f"{key} = {literal}", line, count=1)
    else:
        line = re.sub(r"\{[ \t]*", lambda _: f"{{ {key} = {literal}, ", line, count=1)
    return text[: m.start()] + line + text[m.end():]


def top_set(text, name, literal):
    pat = re.compile(rf'(?m)^({name}[ \t]*=[ \t]*)("[^"]*"|true|false)')
    if len(pat.findall(text)) != 1:
        raise Refused(f"devnet.tfvars: expected one line `{name} = ...`")
    return pat.sub(lambda m: m.group(1) + literal, text)


def top_put(text, name, literal):
    """as top_set, but a setting that is not there yet is added"""
    if re.search(rf"(?m)^{name}\b", text):
        return top_set(text, name, literal)
    return text.rstrip("\n") + f"\n{name} = {literal}\n"


def first_feeds(text):
    """The launch markets of the Mac's robots, served first on every home (public feed addresses). Kept if something else set pushfeed_env."""
    f = HOME / "leanmig/lanes/pushers-1225/switch/launch-feeds.txt"
    ours = r"(?m)^pushfeed_env[ \t]*=[ \t]*\{[ \t]*PFP_FIRST_FEEDS[ \t]*="  # tofu fmt aligns the signs
    if not f.exists() or (re.search(r"(?m)^pushfeed_env\b", text) and not re.search(ours, text)):
        return text
    feeds = [x.strip() for x in f.read_text().splitlines() if x.strip()]
    if not feeds or not all(re.fullmatch(r"[1-9A-HJ-NP-Za-km-z]{32,44}", x) for x in feeds):
        raise Refused(f"{f}: not a list of feed addresses")
    line = f'pushfeed_env = {{ PFP_FIRST_FEEDS = "{",".join(feeds)}" }}'
    if re.search(r"(?m)^pushfeed_env\b", text):
        return re.sub(r"(?m)^pushfeed_env[ \t]*=.*$", lambda _: line, text)
    return text.rstrip("\n") + "\n" + line + "\n"


# ---- the plan: only what the step changes ------------------------------------------------------------------------------------------------
def norm(v):
    """as the provider and AWS see it: an empty list, map or null is the same as absent"""
    if isinstance(v, dict):
        return {k: x for k, x in ((k, norm(x)) for k, x in v.items()) if x not in (None, [], {})}
    if isinstance(v, list):
        return [norm(x) for x in v]
    return v


def filled(v):
    """norm, and "" as absent too: the provider writes null in one place and "" in the other"""
    if isinstance(v, dict):
        return {k: x for k, x in ((k, filled(x)) for k, x in v.items()) if x not in (None, "", [], {})}
    if isinstance(v, list):
        return [filled(x) for x in v]
    return v


def containers(text):
    out = {}
    for c in json.loads(text):
        c = dict(c)
        for key, val in (("environment", "value"), ("secrets", "valueFrom")):
            c[key] = {e["name"]: e[val] for e in c.get(key) or []}
        out[c["name"]] = norm(c)
    return out


def volumes(v):
    out = {}
    for x in v or []:
        efs = []
        for e in x.get("efs_volume_configuration") or []:
            auth = [{"access_point_id": a.get("access_point_id"), "iam": a.get("iam") or "DISABLED"} for a in e.get("authorization_config") or []]
            efs.append(norm({"file_system_id": e.get("file_system_id"), "root_directory": e.get("root_directory") or "/", "transit_encryption": e.get("transit_encryption"), "auth": auth}))
        out[x.get("name")] = efs
    return out


def check_task(address, change, rule):
    before, after = change.get("before") or {}, change.get("after") or {}
    problems = []
    if not before or not after:
        return [f"{address}: {change['actions']} (a task definition is only ever replaced by a step)"]
    ignore = {"arn", "arn_without_revision", "id", "revision", "enable_fault_injection", "tags", "tags_all", "container_definitions", "volume"}
    for key in sorted(set(before) | set(after)):
        was, will = (norm(x.get(key)) if x.get(key) != "" else None for x in (before, after))  # the state says "" where a plan says null (ipc_mode)
        if key not in ignore and was != will and not (change.get("after_unknown") or {}).get(key):
            problems.append(f"{address}: {key} changes")
    if volumes(before.get("volume")) != volumes(after.get("volume")):
        problems.append(f"{address}: its volumes change")
    if not after.get("container_definitions"):
        return problems + [f"{address}: the plan does not show the new containers"]
    old, new = containers(before["container_definitions"]), containers(after["container_definitions"])
    if set(old) != set(new):
        return problems + [f"{address}: other containers"]
    for name in old:
        a, b = old[name], new[name]
        for key in sorted(set(a) | set(b)):
            if a.get(key) == b.get(key):
                continue
            if key == "image" and rule.get("image") and b.get(key) == rule["image"]:
                continue
            if key == "secrets" and rule.get("secrets"):  # a step may add or take away exactly the ones it names; none is ever pointed elsewhere
                sa, sb = a.get(key, {}), b.get(key, {})
                for n in sorted(set(sa) | set(sb)):
                    if sa.get(n) != sb.get(n) and not (n in rule["secrets"] and None in (sa.get(n), sb.get(n))):
                        problems.append(f"{address}: secret {n} changes")
                continue
            if key == "environment":
                ea, eb = a.get(key, {}), b.get(key, {})
                for n in sorted(set(ea) | set(eb)):
                    if ea.get(n) == eb.get(n):
                        continue
                    allowed = rule.get("env", {})
                    if n in allowed and (allowed[n] is None or allowed[n] == eb.get(n)):
                        continue
                    problems.append(f"{address}: setting {n} changes")
                continue
            problems.append(f"{address}: {key} changes")
    return problems


def guard(plan, rules):
    """-> (addresses that change, problems). rules: address -> {"kind": task|service|alarm|data, ...}"""
    changed, problems = [], []
    for rc in plan.get("resource_changes", []):
        address, change = rc["address"], rc["change"]
        actions = change["actions"]
        if actions in (["no-op"], ["read"]):
            continue
        changed.append(address)
        rule = rules.get(address)
        if not rule:
            problems.append(f"{address}: {'/'.join(actions)} is no part of this step")
        elif rule["kind"] == "task":
            problems += check_task(address, change, rule) if sorted(actions) == ["create", "delete"] else [f"{address}: {'/'.join(actions)}"]
        elif rule["kind"] == "service":
            if actions != ["update"]:
                problems.append(f"{address}: {'/'.join(actions)} (a service is only updated)")
                continue
            before, after, unknown = change.get("before") or {}, change.get("after") or {}, change.get("after_unknown") or {}
            for key in sorted(set(before) | set(after) | {k for k, v in unknown.items() if v is True}):
                if key == "id" or (norm(before.get(key)) == norm(after.get(key)) and unknown.get(key) is not True):
                    continue
                if key != "task_definition" and key not in rule.get("keys", ()):
                    problems.append(f"{address}: {key} changes")
        elif rule["kind"] == "alarm" and actions not in (["create"], ["delete"]):
            problems.append(f"{address}: {'/'.join(actions)}")
        elif rule["kind"] == "filter":
            before, after = change.get("before") or {}, change.get("after") or {}
            other = sorted(k for k in set(before) | set(after) if k not in ("pattern", "id") and filled(before.get(k)) != filled(after.get(k)))
            if actions != ["update"] or other:
                problems.append(f"{address}: {'/'.join(actions)} {' '.join(other)} (only its words change in a step)")
        elif rule["kind"] == "data" and actions != ["update"]:
            problems.append(f"{address}: {'/'.join(actions)}")
    return changed, problems


# Merged, waiting for an apply, and no step of its own: the words the seats' alarm filter looks for, and the keys the outsider watches. step.py
# plans the whole module, so either would stop every step and the way back. Every step carries them; `plan` alone applies nothing.
def with_waiting(rules):
    out = dict(rules)
    for k in SEAT_IDX:
        out.setdefault(f'aws_cloudwatch_log_metric_filter.seat["{k}"]', {"kind": "filter"})
    task = out.get("aws_ecs_task_definition.stack") or {"kind": "task"}
    out["aws_ecs_task_definition.stack"] = {**task, "env": {**task.get("env", {}), "KEEPER_KEYS": None}}
    out.setdefault("aws_ecs_service.stack", {"kind": "service"})
    return out


def main_rules(**task):
    return {"aws_ecs_task_definition.stack": {"kind": "task", **task}, "aws_ecs_service.stack": {"kind": "service"}}


def seat_rules(k, **task):
    return {f'aws_ecs_task_definition.seat["{k}"]': {"kind": "task", **task}, f"aws_ecs_service.seat_{k}[0]": {"kind": "service"}}


def run_rules(seat):
    """stopping or starting a task (run = false/true)"""
    keys = ("desired_count", "wait_for_steady_state")
    if seat is None:
        return {"aws_ecs_service.stack": {"kind": "service", "keys": keys}, "terraform_data.ready": {"kind": "data"},
                **{f"aws_cloudwatch_metric_alarm.{n}[0]": {"kind": "alarm"} for n in ("down", "memory")},
                **{f'aws_cloudwatch_metric_alarm.quiet["{r}"]': {"kind": "alarm"} for r in ("saver", "helper")}}
    return {f"aws_ecs_service.seat_{seat}[0]": {"kind": "service", "keys": keys}, f'terraform_data.seats_ready["{seat}"]': {"kind": "data"},
            **{f'aws_cloudwatch_metric_alarm.{n}["{seat}"]': {"kind": "alarm"} for n in ("seat_down", "seat_process")}}


# ---- the steps: (new tfvars, plan rules, checks) ------------------------------------------------------------------------------------------
# a check: (seat or None for the main task, log lines its running task must show, what that task must be)
SAVER = r'"keeper":"saver","mode":"(dry|live)"'
INDEXER_UP = [SAVER, r'"keeper":"outsider"', r"lean (indexer|\*\*\*) on http"]  # it listens only once it has opened its database; it masks its own name


def start_line(k, mode=""):
    return rf"PFP START .*keyIdx={SEAT_IDX[k]}\b" + (rf".*mode={mode}" if mode else "")


def build(name, args, tf):
    def need_seat():
        if not args or args[0] not in SEAT_IDX or args[0] not in seats_of(tf):
            raise Refused("name the seat: a or b")
        return args[0]

    running = lambda k: seat_get(tf, k, "run") == "true"
    if name in ("seats-image", "keeper-image", "indexer-new"):
        if not args or not DIGEST.fullmatch(args[0]):
            raise Refused("give the image digest: sha256:<64 hex>")
        image = IMAGE + args[0]
    if name == "seats-image":
        new, rules, checks = first_feeds(tf), {}, []
        for k in seats_of(tf):
            new = seat_set(new, k, "image", f'"{image}"')
            rules.update(seat_rules(k, image=image, env={"PFP_FIRST_FEEDS": None, "MANIFEST_MORE_GZ_B64": None}))
            if running(k):
                checks.append((k, [start_line(k), r"sup: price server slot=\d+"], {"image": image}))
        if not rules:
            raise Refused("devnet.tfvars has no seats")
    elif name in ("keeper-image", "indexer-new"):
        for k in seats_of(tf):  # a seat that follows `image` moves with it: that is seats-image's step
            if seat_get(tf, k, "image") is None:
                raise Refused(f"seat {k} has no image of its own: it would move with the main task. Run seats-image first")
        new = top_set(tf, "image", f'"{image}"')
        rules, checks = main_rules(image=image), [(None, [SAVER, r'"keeper":"outsider"'], {"image": image})]
        copy = re.search(r'(?m)^indexer_copy[ \t]*=[ \t]*"([^"]*)"', tf)
        if name == "keeper-image" and copy:  # an indexer of before does not know the file's mark and would write into it
            raise Refused(f"the task writes {copy[1]}, made by a newer indexer: give an image of that indexer with `indexer-new sha256:.. {copy[1]}`, or go `back`")
        if name == "indexer-new":
            if len(args) != 2 or not COPY.fullmatch(args[1]):
                raise Refused("name the new copy too: lean-<8 hex>.sqlite (seed-indexer.py)")
            new = top_put(new, "indexer_copy", f'"{args[1]}"')
            rules = main_rules(image=image, env={"LITESTREAM_GZ_B64": None})
            checks = [(None, INDEXER_UP, {"image": image})]
    elif name == "keeper-live":
        new = top_set(tf, "live", "true")
        rules, checks = main_rules(env={"LIVE": "on", **QUIET_FOLLOWS}), [(None, [r'"keeper":"saver","mode":"live"'], {"env": {"LIVE": "on"}})]
    elif name == "helper-on":
        if len(args) != 1 or not PUBKEY.fullmatch(args[0]):
            raise Refused("give the helper's PUBLIC address (new-keys.mjs DIR helper-keypair prints it)")
        new = top_put(top_put(tf, "helper", "true"), "helper_pubkey", f'"{args[0]}"')
        rules = main_rules(env=dict.fromkeys(HELPER_ENV), secrets=("HELPER_KEYPAIR",))
        rules.update({"aws_iam_role_policy.exec": {"kind": "data"}, "terraform_data.helper_ready[0]": {"kind": "alarm"}})  # alarm: made or removed, never changed
        # (markets that it sees, not only that it started: one whose lists are refused runs and says markets 0)
        checks = [(None, [SAVER, r'"keeper":"helper","mode":"dry",[^\n]*"markets":[1-9]'], {"env": {"HELPER": "on", "HELPER_LIVE": "off"}})]
    elif name == "helper-live":
        if not re.search(r"(?m)^helper[ \t]*=[ \t]*true\b", tf):
            raise Refused("there is no helper yet: helper-on first")
        if not re.search(r"(?m)^live[ \t]*=[ \t]*true\b", tf):
            raise Refused("live = false: no keeper of this task signs (keeper-live first)")
        new = top_put(tf, "helper_live", "true")
        rules = main_rules(env={"HELPER_LIVE": "on", **QUIET_FOLLOWS})
        checks = [(None, [r'"keeper":"helper","mode":"live"'], {"env": {"HELPER_LIVE": "on"}})]
    elif name == "quiet-watch":
        if not args or not all(KEEPER_NAMED.fullmatch(a) for a in args):
            raise Refused("name the keepers elsewhere, each as role:name=address (role saver or helper)")
        new = top_put(tf, "quiet_keepers", f'"{",".join(args)}"')
        rules = main_rules(env=dict(QUIET_FOLLOWS))
        rules.update({f'aws_cloudwatch_{a}.quiet["{r}"]': {"kind": "alarm"} for a in ("log_metric_filter", "metric_alarm") for r in ("saver", "helper")})
        checks = [(None, [SAVER], {})]
    elif name == "manifest":
        new = tf
        rules, checks = main_rules(env={"MANIFEST_GZ_B64": None}), [(None, [SAVER], {})]
        for k in seats_of(tf):
            rules.update(seat_rules(k, env={"MANIFEST_GZ_B64": None}))
            if running(k):
                checks.append((k, [start_line(k)], {}))
    elif name == "price-live":
        k = need_seat()
        new = seat_set(tf, k, "live", "true")
        rules, checks = seat_rules(k, env={"LIVE": "on"}), [(k, [start_line(k, "live"), r"PFP LAND "], {"env": {"LIVE": "on"}})]
    elif name == "orders-live":
        k = need_seat()
        new = seat_set(tf, k, "orders_live", "true")
        rules, checks = seat_rules(k, env={"ORDERS": "live"}), [(k, [r"price server slot=\d+ peers=2 "], {"env": {"ORDERS": "live"}})]
    else:
        raise Refused(f"unknown step {name}")
    return new, rules, checks


def same_look_as_ecs(tf, rules, orders=True):
    """before a step replaces or starts a seat that runs: ecs.py's look at the Mac's jobs that sign for it, the price robot of a moved key that
    posts and the order server of a seat that fills. Loaded = refused. orders=False: orders-live stops that server itself first"""
    for k in seats_of(tf):
        if f"aws_ecs_service.seat_{k}[0]" not in rules or seat_get(tf, k, "run") != "true":
            continue
        on = lambda s: seat_get(tf, k, s) == "true"
        jobs = [f"com.percolator.pushfeed2-p{SEAT_IDX[k]}"] if on("moved_key") and on("live") else []
        jobs += [f"com.percolator.livetest-orders{SEAT_IDX[k]}"] if orders and on("orders_live") else []
        for name in jobs:
            try:
                loaded = is_in(name)
            except OSError as e:
                raise Refused(f"cannot ask launchctl about {name} ({type(e).__name__}): this step runs on the Mac that runs those jobs")
            if loaded:
                raise Refused(f"seat {k} is NOT started: the Mac's {name} is loaded")


# ---- tofu, logs ----------------------------------------------------------------------------------------------------------------------------
def held(root):
    """the word in hold.tf while tofu's state is older than what runs; "" when nothing is held"""
    f = root / "aws/devnet/hold.tf"
    if not f.exists():
        return ""
    m = re.search(r'(?m)^locals \{ held = "([^"]*)" \}$', f.read_text())
    if not m:
        raise Refused("aws/devnet/hold.tf does not say whether tofu is held")
    return m[1]


def plan_apply(root, rules, label):
    """plan, look at what it would change, apply that very plan. -> True if something was applied"""
    d = [f"-chdir={root / 'aws/devnet'}"]
    word = [f"-var=plan_read={held(root)}"] if not rules and held(root) else []  # without rules any change is refused: that plan is only read
    rules = with_waiting(rules) if rules else rules
    with tempfile.TemporaryDirectory() as tmp:
        out = os.path.join(tmp, "step.plan")
        try:
            run(TOFU + d + ["fmt", "devnet.tfvars"])  # what a step writes is recorded in the repo, and CI wants it formatted
            run(TOFU + d + ["plan", "-input=false", "-no-color", "-var-file=devnet.tfvars", *word, f"-out={out}"])
            changed, problems = guard(json.loads(run(TOFU + d + ["show", "-json", out])), rules)
        except Failed as e:
            raise Refused(f"the plan failed:\n{e}")
        if problems:
            raise Refused("the plan does more than this step:\n  " + "\n  ".join(problems))
        if not changed:
            say(f"{label}: nothing to change (already applied)")
            return False
        say(f"{label}: applying {', '.join(changed)}")
        try:
            login()  # a slow plan can use up most of it
        except Failed as e:
            raise Refused(str(e))
        same_look_as_ecs((root / TF).read_text(), rules)  # last, as ecs.py: a plan takes minutes
        try:
            run_to_the_end(TOFU + d + ["apply", "-input=false", "-no-color", out])
        except Failed as e:
            raise Failed(f"the apply did not finish (ECS rolls a failed deployment back):\n{e}")
    return True


def ecs(*args):
    return json.loads(run(AWSCLI + ["ecs", *args, "--region", REGION, "--output", "json"]))


def family(seat):
    return f"{CLUSTER}-one" if seat is None else f"{CLUSTER}-seat-{seat}"


def tasks_of(seat, desired):
    arns = ecs("list-tasks", "--cluster", CLUSTER, "--family", family(seat), "--desired-status", desired)["taskArns"]
    return [t for i in range(0, len(arns), 100) for t in ecs("describe-tasks", "--cluster", CLUSTER, "--tasks", *arns[i:i + 100])["tasks"]]


def wait_stopped(seat):
    """until ECS shows no task of this unit that could still be running (an apply with run = false returns before that)"""
    def probe():
        left = [t["lastStatus"] for d in ("RUNNING", "STOPPED") for t in tasks_of(seat, d) if t["lastStatus"] != "STOPPED"]
        return not left, ", ".join(left) or "none"
    wait_for(f"no task of {family(seat)} left", probe, 6)


def definition(arn):
    c = ecs("describe-task-definition", "--task-definition", arn)["taskDefinition"]["containerDefinitions"][0]
    return c["image"], {e["name"]: e["value"] for e in c.get("environment") or []}


def signing_on_aws():
    """places in the price set whose key AWS can sign orders with NOW: a task not yet stopped, or a service that would start one, with ORDERS=live.
    Asked of ECS itself, not of devnet.tfvars. No answer from ECS = the step stops."""
    out = set()
    for k in SEAT_IDX:
        arns = {t["taskDefinitionArn"] for d in ("RUNNING", "STOPPED") for t in tasks_of(k, d) if t["lastStatus"] != "STOPPED"}
        services = ecs("describe-services", "--cluster", CLUSTER, "--services", family(k)).get("services") or []
        arns |= {s["taskDefinition"] for s in services if s.get("status") == "ACTIVE" and s.get("desiredCount", 0) > 0}
        if any(definition(a)[1].get("ORDERS") == "live" for a in arns):
            out.add(SEAT_IDX[k])
    return out


def running_task(seat, expect):
    """the id of the running task whose definition is what `expect` says, else None (an old or a rolled-back one does not count)"""
    for t in tasks_of(seat, "RUNNING"):
        if t["lastStatus"] != "RUNNING":
            continue
        image, env = definition(t["taskDefinitionArn"])
        if expect.get("image") and image != expect["image"]:
            continue
        if any(env.get(n) != v for n, v in expect.get("env", {}).items()):
            continue
        if "manifest" in expect and gzip.decompress(base64.b64decode(env.get("MANIFEST_GZ_B64", ""))).decode() != expect["manifest"]:
            continue
        return t["taskArn"].rsplit("/", 1)[1]
    return None


def log_lines(seat, task):
    container = "stack" if seat is None else "seat"
    group = f"/{CLUSTER}/one" if seat is None else f"/{CLUSTER}/seat-{seat}"
    try:
        return json.loads(run(AWSCLI + ["logs", "filter-log-events", "--region", REGION, "--log-group-name", group, "--log-stream-names",
                                        f"{container}/{container}/{task}", "--output", "json", "--query", "events[].message"]) or "[]")
    except Failed as e:
        if "ResourceNotFound" in str(e):
            return []  # the new task has written nothing yet
        raise


def check(seat, need, expect, minutes=8):
    for left in range(int(minutes * 2), -1, -1):  # a look every 30 s
        task = running_task(seat, expect)
        lines = log_lines(seat, task) if task else []
        bad = [l for l in lines for p in FORBIDDEN if re.search(p, l)]
        if bad:
            raise Failed(f"{family(seat)}: {bad[0].strip()[:300]}")
        missing = [p for p in need if not any(re.search(p, l) for l in lines)]
        if task and not missing:
            say(f"OK {family(seat)} task {task}: seen {' and '.join(need)}; no alert")
            return
        if left:
            time.sleep(30 * WAIT)
    raise Failed(f"{family(seat)}: after {minutes} min " + (f"not seen: {' / '.join(missing)}" if task else "no running task has these settings (rolled back, or not started)"))


# ---- the checkout: code from origin/main, what was applied stays ---------------------------------------------------------------------------
def git(root, *args):
    return run(["git", "-C", str(root), *args])


def sync(root):
    saved = root / SAVED
    if saved.exists():  # the last run was killed while the files were away
        for p, text in json.loads(saved.read_text()).items():
            (root / p).write_text(text)
        saved.unlink()
        say("put back what was applied (the last run was cut off while updating the checkout)")
    dirty = [l[3:] for l in git(root, "status", "--porcelain", "--untracked-files=no").splitlines()]
    other = [p for p in dirty if p not in (TF, MANIFEST)]
    if other:
        raise Refused(f"the checkout has other changes: {', '.join(other)}")
    git(root, "fetch", "-q", "origin", "main")
    # a commit made here would be left behind by the move to main: its settings are kept like an uncommitted change, anything else stops the step
    base = git(root, "merge-base", "HEAD", "origin/main").strip()
    own = git(root, "diff", "--name-only", base, "HEAD").splitlines()
    if own:
        head = git(root, "rev-parse", "--short", "HEAD").strip()
        said = f"the checkout has a commit that is not on main ({head})"
        other = [p for p in own if p not in (TF, MANIFEST)]
        if other:
            raise Refused(f"{said}, changing {', '.join(other)}: a step would drop it")
        say(f"{said}: its {', '.join(own)} is kept, as an uncommitted change; record it on main by a pull request")
    keep = {p: (root / p).read_text() for p in dict.fromkeys(dirty + own)}
    merged = {p: merge(root, p, ours, base) for p, ours in keep.items()}  # refused here: nothing has moved
    if keep:
        (root / SAVED).write_text(json.dumps(keep))  # what was applied, on disk while the files are away
    try:
        if dirty:
            git(root, "checkout", "-q", "--", *dirty)
        git(root, "checkout", "-q", "--detach", "origin/main")
    except Failed:
        merged = keep
        raise
    finally:
        for p, text in merged.items():
            (root / p).write_text(text)
        (root / SAVED).unlink(missing_ok=True)


def merge(root, p, ours, since):
    """what the file says after the checkout moves to origin/main: main's, with what was applied here"""
    if p == MANIFEST:  # one writer (the switch); what was applied wins
        return ours
    base, theirs = git(root, "show", f"{since}:{p}"), git(root, "show", f"origin/main:{p}")
    mine, was, main = (set(x.splitlines()) for x in (ours, base, theirs))
    if mine - was <= main and not (was - mine) & main:
        return theirs  # main records everything that was applied here (and may say more)
    with tempfile.TemporaryDirectory() as tmp:
        files = [pathlib.Path(tmp) / n for n in ("applied", "base", "main")]
        for f, text in zip(files, (ours, base, theirs)):
            f.write_text(text)
        r = subprocess.run(["git", "merge-file", "-p", *map(str, files)], capture_output=True, text=True)
    if r.returncode:
        raise Refused(f"{p}: origin/main and what was applied here disagree")
    return r.stdout


def journal(root):
    f = root / JOURNAL
    return json.loads(f.read_text()) if f.exists() else []


def write_journal(root, entries):
    (root / JOURNAL).write_text(json.dumps(entries, indent=1))


# ---- orders: the Mac and the DNS name ------------------------------------------------------------------------------------------------------
def get_json(url, headers=None, data=None, method=None):
    req = urllib.request.Request(url, data=data, method=method, headers={"user-agent": "devnet-step", **(headers or {})})
    with urllib.request.urlopen(req, timeout=15) as r:
        return json.load(r)


def status_of(url):
    try:
        x = get_json(url)
        return x.get("idx"), x.get("peers")
    except Exception as e:  # noqa: BLE001 - any failure is "no answer"
        return None, type(e).__name__


def wait_for(what, probe, minutes):
    for left in range(int(minutes * 12), -1, -1):  # a look every 5 s
        ok, got = probe()
        if ok:
            say(f"OK {what}: {got}")
            return
        if left:
            time.sleep(5 * WAIT)
    raise Failed(f"{what}: after {minutes} min still {got}")


def lctl(*args, must=True):
    r = subprocess.run(LAUNCHCTL + list(args), capture_output=True, text=True)
    if r.returncode and must:
        raise Failed(f"launchctl {' '.join(args)}: exit {r.returncode} {r.stderr.strip()}")


def is_in(label):
    return subprocess.run(LAUNCHCTL + ["print", f"gui/{os.getuid()}/{label}"], capture_output=True, text=True).returncode == 0


def job_in(label):
    """the job is loaded, also when launchd refuses it at first (error 5 while the old one is not quite gone): a try every 5 s for a minute"""
    def probe():
        if not is_in(label):
            lctl("bootstrap", f"gui/{os.getuid()}", str(HOME / f"Library/LaunchAgents/{label}.plist"), must=False)
        return is_in(label), "in launchd" if is_in(label) else "launchd does not take it yet"
    wait_for(f"{label} is loaded", probe, 1)


def pids(name):
    """the job's process and all below it (the robot itself is a child of the one that launchd started)"""
    r = subprocess.run(LAUNCHCTL + ["print", f"gui/{os.getuid()}/{name}"], capture_output=True, text=True)
    m = re.search(r"(?m)^\s*pid = (\d+)", r.stdout) if r.returncode == 0 else None
    if not m:
        return set()
    child = {}
    for l in subprocess.run(["ps", "-axo", "pid=,ppid="], capture_output=True, text=True).stdout.splitlines():
        p, q = map(int, l.split())
        child.setdefault(q, []).append(p)
    out, todo = set(), [int(m[1])]
    while todo:
        p = todo.pop()
        if p not in out:
            out.add(p)
            todo += child.get(p, [])
    return out


def alive(p):
    """a process that ended and waits to be collected signs nothing"""
    r = subprocess.run(["ps", "-o", "stat=", "-p", str(p)], capture_output=True, text=True).stdout.strip()
    return bool(r) and not r.startswith("Z")


def answers(i):
    return status_of(MAC.format(port=24851 + i))[0] == i


def mac_stop(label, server=None):
    u = f"gui/{os.getuid()}"
    lctl("disable", f"{u}/{label}")
    lctl("bootout", f"{u}/{label}", must=False)  # not loaded = already out; the port says whether it is
    if server is not None:
        wait_for(f"Mac server {server + 1} is gone", lambda: (not answers(server), "its port " + ("answers" if answers(server) else "is shut")), 1)
    say(f"Mac: {label} disabled and stopped")


def mac_start(label, server=None):
    if server is not None and server in signing_on_aws():
        raise Failed(f"Mac server {server + 1} is NOT started: AWS can sign with its key. Run `step.py back` (or set that seat's run = false) first")
    u = f"gui/{os.getuid()}"
    lctl("enable", f"{u}/{label}")
    job_in(label)
    if server is not None:
        wait_for(f"Mac server {server + 1} answers", lambda: (answers(server), "answers" if answers(server) else "no answer"), 2)
    say(f"Mac: {label} enabled and started")


def mac_peers(i, public):
    """a Mac server finds the other two by their public names (True), or on this machine as before (False)"""
    run_dir = HOME / "leanmig/lanes/live-test-1225/svc/run"
    f = run_dir / f"orders-extra.{i}.json"
    extra = json.loads(f.read_text()) if f.exists() else {}
    want = [f"ws://127.0.0.1:{24851 + n}" if n == i else f"wss://devnet-price-{n + 1}.{ZONE}" for n in range(3)] if public else None
    if extra.get("peers") == want:
        return
    old, was = f.read_text() if f.exists() else None, pids(f"com.percolator.livetest-orders{i}")
    extra.pop("peers", None)
    if want:
        extra["peers"] = want

    def put(text):
        (run_dir / "servers.planned").touch()
        if text is None:
            f.unlink(missing_ok=True)
        else:
            f.write_text(text)
        lctl("kickstart", "-k", f"gui/{os.getuid()}/com.percolator.livetest-orders{i}")

    put(json.dumps(extra) + "\n")
    def back():
        left = [p for p in was if alive(p)]  # the old one may still answer for a moment
        s = status_of(MAC.format(port=24851 + i))
        return not left and s[0] == i and (s[1] or 0) >= 1, f"the old one runs still {left}" if left else f"idx/peers {s}"

    try:  # one at a time: it is back, and with another, before the next is touched
        wait_for(f"Mac server {i + 1} is back with another", back, 2)
    except Failed:
        put(old)
        raise
    say(f"Mac server {i + 1}: peers by " + ("public names" if public else "this machine"))


def on_aws(tf):
    return {SEAT_IDX[k] for k in seats_of(tf) if seat_get(tf, k, "orders_live") == "true"}


WATCH = "com.percolator.livetest-servers-watch"


def mac_is(moved):
    """the Mac as it must be when the servers `moved` (places in the set) sign on AWS: the others run and find each other, those do not run"""
    moved = moved | signing_on_aws()  # whatever the settings say
    for i in (i for i in range(3) if i not in moved):
        if not answers(i):
            mac_start(f"com.percolator.livetest-orders{i}", i)
        mac_peers(i, bool(moved))
    if moved:
        mac_stop(WATCH)  # it looks at this machine's ports and would call a moved server gone (the outside watch looks at the public names)
        for i in sorted(moved):
            mac_stop(f"com.percolator.livetest-orders{i}", i)
    else:
        mac_start(WATCH)


def tunnel_id(seat, back):
    d = HOME / ".config/percolator-cloudflare"
    if back:
        return (d / "devnet-launch-mac.id").read_text().strip()
    raw = (d / f"aws-price-{SEAT_IDX[seat] + 1}.token").read_text().strip()
    return json.loads(base64.b64decode(raw + "=" * (-len(raw) % 4)))["t"]  # the tunnel's id is in its token; nothing else is read


def dns(seat, back):
    """-> True when the record was changed"""
    name = f"devnet-price-{SEAT_IDX[seat] + 1}.{ZONE}"
    want = f"{tunnel_id(seat, back)}.cfargotunnel.com"
    try:
        h = {"authorization": "Bearer " + (HOME / ".config/percolator-cloudflare/api.token").read_text().strip(), "content-type": "application/json"}
        zone = get_json(f"{CF}/zones?name={ZONE}", h)["result"][0]["id"]
        rec = get_json(f"{CF}/zones/{zone}/dns_records?type=CNAME&name={name}", h)["result"][0]
        get_json(f"{CF}/zones/{zone}/dns_records/{rec['id']}", h, json.dumps({"content": want}).encode(), "PATCH")
        say(f"DNS: {name} -> {want}")
        return True
    except Exception as e:  # noqa: BLE001 - the token may not edit DNS
        say(f"DNS NOT CHANGED ({type(e).__name__}). Do it by hand NOW: CNAME {name} -> {want} (proxied).")
        return False


def orders_before(k, tf):
    n = SEAT_IDX[k]
    run_dir = HOME / "leanmig/lanes/live-test-1225/svc/run"
    if not all((run_dir / f"orders-bundle.{i}").exists() for i in range(3)):
        raise Refused("the Mac's price servers are not on the new build yet (switch step 01): AWS can not sign beside them")
    mac_is(on_aws(tf) | {n})


def orders_after(k):
    n = SEAT_IDX[k]
    dns(k, back=False)  # by hand if it failed: the check waits for it
    wait_for(f"public devnet-price-{n + 1}", lambda: ((s := status_of(PUBLIC.format(n=n + 1))) == (n, 2), f"idx/peers {s}"), 10)
    wait_for("public devnet-price-1", lambda: ((s := status_of(PUBLIC.format(n=1))) == (0, 2), f"idx/peers {s}"), 3)
    say("now place one test order: it has to fill. If it does not: step.py back")


# ---- way back ------------------------------------------------------------------------------------------------------------------------------
# step -> (setting, the task's variable, its dry value, the line a dry task logs)
SIGNING = {"keeper-live": ("live", "LIVE", "off", lambda k: r'"keeper":"saver","mode":"dry"'),
           "helper-live": ("helper_live", "HELPER_LIVE", "off", lambda k: r'"keeper":"helper","mode":"dry"'),
           "price-live": ("live", "LIVE", "off", lambda k: start_line(k, "dryrun")),
           "orders-live": ("orders_live", "ORDERS", "dry", lambda k: r"price server slot=\d+ peers=0 ")}


def run_get(tf, seat):
    return re.search(r"(?m)^run[ \t]*=[ \t]*(true|false)", tf).group(1) if seat is None else seat_get(tf, seat, "run")


def run_set(tf, seat, value):
    return top_set(tf, "run", value) if seat is None else seat_set(tf, seat, "run", value)


def back_signing(root, name, seat, before):
    """Stop, and change the setting while stopped.
    Ends with the task dry, or stopped; only then does anything of the Mac start again."""
    setting, variable, dry, line = SIGNING[name]
    now = (root / TF).read_text()
    off = top_set(now, setting, "false") if seat is None else seat_set(now, seat, setting, "false")  # off, whatever `before` said
    task = main_rules(env={variable: dry, **QUIET_FOLLOWS}) if seat is None else seat_rules(seat, env={variable: dry})
    stop_rules = {**task, **run_rules(seat)}
    (root / TF).write_text(run_set(off, seat, "false"))
    try:
        plan_apply(root, stop_rules, "back 1/2: stop the task, the setting off")
    except Refused:
        (root / TF).write_text(now)
        raise
    wait_stopped(seat)
    left = None
    if run_get(before, seat) == "true":
        try:
            (root / TF).write_text(run_set(off, seat, "true"))
            plan_apply(root, stop_rules, "back 2/2: start it again, dry")
            check(seat, [line(seat)], {"env": {variable: dry}})
        except (Refused, Failed) as e:
            what = "was not put up" if isinstance(e, Refused) else "did not come up dry"
            say(f"it {what}: stopping it again\n{e}")
            (root / TF).write_text(run_set(off, seat, "false"))
            plan_apply(root, stop_rules, "stop it again")
            wait_stopped(seat)
            left = f"{family(seat)} is left STOPPED (run = false): it {what}"
    if name == "orders-live":
        mac_is(on_aws((root / TF).read_text()))
        dns(seat, back=True)  # if it could not, the check below waits for a hand
        n = SEAT_IDX[seat]
        try:
            wait_for(f"public devnet-price-{n + 1} is the Mac's again", lambda: (((s := status_of(PUBLIC.format(n=n + 1)))[0] == n and (s[1] or 0) >= 1), f"idx/peers {s}"), 5)
        except Failed as e:
            left = f"devnet-price-{n + 1} still points at AWS: set its CNAME to the Mac's tunnel by hand (line above), then `step.py back` again\n{e}"
    return left


def back(root):
    entries = journal(root)
    if not entries:
        raise Refused("nothing to undo here")
    e = entries[-1]
    name, args, before = e["step"], e["args"], e["before"]
    say(f"back: undoing {name} {' '.join(args)}")
    if name in SIGNING:
        left = back_signing(root, name, args[0] if name in ("price-live", "orders-live") else None, before[TF])
        if left:
            raise Failed(left)
    else:
        _, rules, checks = build(name, args, (root / TF).read_text())
        prev = before[TF]
        top = re.search(r'(?m)^image[ \t]*=[ \t]*"([^"]*)"', prev).group(1)
        if name == "keeper-image":
            rules, checks = main_rules(image=top), [(None, [SAVER], {"image": top})]
        elif name == "indexer-new":
            rules, checks = main_rules(image=top, env={"LITESTREAM_GZ_B64": None}), [(None, INDEXER_UP, {"image": top})]
        elif name in ("helper-on", "quiet-watch"):  # the rules of the step let what it made go again
            checks = [(None, [SAVER], {})]
        elif name == "seats-image":
            rules, checks = {}, []
            for k in seats_of(prev):
                image = (seat_get(prev, k, "image") or f'"{top}"').strip('"')
                rules.update(seat_rules(k, image=image, env={"PFP_FIRST_FEEDS": None, "MANIFEST_MORE_GZ_B64": None}))
                if run_get(prev, k) == "true":
                    checks.append((k, [start_line(k)], {"image": image}))
        else:  # the manifest
            checks = [(k, need, {"manifest": before[MANIFEST]}) for k, need, _ in checks]
        now = {p: (root / p).read_text() for p in before}
        for p, text in before.items():
            (root / p).write_text(text)
        try:
            plan_apply(root, rules, "back")
        except Refused:  # nothing applied: the files say again what runs
            for p, text in now.items():
                (root / p).write_text(text)
            raise
        for c in checks:
            check(*c)
    write_journal(root, entries[:-1])
    say("back: done")


def seeded(copy):
    """is there a copy under that name, and did seed-indexer.py find it good? Its record is there only in the checkout that seeded it: another one, and a copy without a record, go by the bucket alone"""
    record = ROOT / f"aws/devnet/.step-seed-{copy}.json"
    if record.exists():
        try:
            r = json.loads(record.read_text())
            refused, whole = r["refused"], r["whole"]
        except (ValueError, KeyError, TypeError) as e:
            raise Refused(f"the record of the seed of {copy} can not be read ({type(e).__name__}): {record}")
        if refused:
            raise Refused(f"{copy} was refused by seed-indexer.py at {refused}. It stays refused: take another name")
        if whole is not True:
            raise Refused(f"{copy} was not read back whole: its seed was cut off, or a later run could not read it or found it different. seed-indexer.py {copy} FILLED again says how it is")
    try:
        login()
        account = run(AWSCLI + ["sts", "get-caller-identity", "--query", "Account", "--output", "text"]).strip()
        got = run(AWSCLI + ["s3api", "list-objects-v2", "--region", REGION, "--bucket", f"{CLUSTER}-indexer-{account}", "--prefix", f"{copy}/",
                            "--max-items", "1", "--output", "json"])
    except Failed as e:
        raise Refused(f"cannot look for the new copy:\n{e}")
    if not (json.loads(got.strip() or "null") or {}).get("Contents"):
        raise Refused(f"there is no copy at {copy}: the indexer would start with an empty history. Run seed-indexer.py {copy} FILLED first")


def parameter_there(name):
    """that the parameter exists, by its name only: its value is never asked for"""
    try:
        login()
        got = run(AWSCLI + ["ssm", "describe-parameters", "--region", REGION, "--parameter-filters", f"Key=Name,Values=/{CLUSTER}/{name}",
                            "--query", "Parameters[].Name", "--output", "json"])
    except Failed as e:
        raise Refused(f"cannot look for the parameter {name}:\n{e}")
    if f"/{CLUSTER}/{name}" not in (json.loads(got.strip() or "null") or []):
        raise Refused(f"there is no parameter /{CLUSTER}/{name}: make the key and put-secrets.sh first")


def registry(path, token=None):
    req = urllib.request.Request(f"{REGISTRY}/{path}", headers={"user-agent": "devnet-step", "accept": "application/vnd.oci.image.index.v1+json, "
                                 "application/vnd.oci.image.manifest.v1+json, application/vnd.docker.distribution.manifest.list.v2+json, application/vnd.docker.distribution.manifest.v2+json"})
    if token:  # not carried along to where a blob is redirected: that host refuses it
        req.add_unredirected_header("authorization", f"Bearer {token}")
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.load(r)


def of_that_indexer(digest, copy):
    """the image's indexer is the one the copy is named after: an older one does not know the file's mark and would write into it"""
    repo = IMAGE.removeprefix("ghcr.io/").removesuffix("@")
    try:
        token = registry(f"token?scope=repository:{repo}:pull")["token"]
        m = registry(f"v2/{repo}/manifests/{digest}", token)
        if "manifests" in m:
            m = registry(f"v2/{repo}/manifests/" + next(x["digest"] for x in m["manifests"] if x["platform"]["architecture"] == "arm64"), token)
        head = registry(f"v2/{repo}/blobs/{m['config']['digest']}", token)["config"]["Labels"]["perc.indexer.sha"]
    except Exception as e:  # noqa: BLE001 - not known is not good enough
        raise Refused(f"cannot read which indexer {digest[:19]} holds: {type(e).__name__}: {e}")
    if head[:8] != copy.removeprefix("lean-")[:8]:
        raise Refused(f"the image holds indexer {head[:8]}, the copy {copy} is of another: the digest or the name is wrong")


def step(root, name, args):
    files = {TF: (root / TF).read_text()}
    if name == "manifest":
        src = pathlib.Path(args[0] if args else HOME / "leanmig/lanes/live-test-1225/out/stack-manifest.closed.public.json")
        files[MANIFEST] = (root / MANIFEST).read_text()
        text = src.read_text()
        if "programs" not in json.loads(text):
            raise Refused(f"{src} is not a stack manifest")
    new, rules, checks = build(name, args, files[TF])
    same_look_as_ecs(new, rules, orders=name != "orders-live")  # before anything is written or moved, also when there is nothing left to apply
    if name == "helper-on":
        parameter_there("helper-keypair")  # without it the whole task would not start: the indexer too
    if name == "indexer-new":
        of_that_indexer(args[0], args[1])
        seeded(args[1])  # before anything changes: on an empty name the indexer would start with no history
    if name == "manifest":
        checks = [(k, need, {"manifest": text}) for k, need, _ in checks]
    entries = journal(root)
    # run again: the way back stays that of the first try. A manifest is named by no argument, so another file is another step with its own way back
    retry = bool(entries) and (entries[-1]["step"], entries[-1]["args"]) == (name, args) and (name != "manifest" or text == files[MANIFEST])
    if not retry:
        write_journal(root, entries + [{"step": name, "args": args, "before": files}])  # before anything changes

    try:
        (root / TF).write_text(new)
        if name == "manifest":
            (root / MANIFEST).write_text(text)
        if name == "orders-live":
            try:
                orders_before(args[0], files[TF])
            except Failed as e:
                raise Refused(str(e))
        applied = plan_apply(root, rules, name)
    except Refused:
        for p, t in files.items():
            (root / p).write_text(t)
        write_journal(root, entries)
        if name == "orders-live" and SEAT_IDX[args[0]] not in on_aws(files[TF]):
            mac_is(on_aws(files[TF]))  # this run moved the Mac and nothing on AWS changed
        raise
    if not applied and not retry and new == files[TF]:
        write_journal(root, entries)  # nothing was changed: nothing to undo
    for c in checks:
        check(*c)
    if name == "orders-live":
        orders_after(args[0])
    say(f"DONE {name} {' '.join(args)}. Way back: {sys.argv[0]} back")


def main(argv, root=ROOT):
    if not argv or argv[0] in ("-h", "--help"):
        print(__doc__)
        return 2
    name, args = argv[0], argv[1:]
    lock = open(root / LOCK, "w")
    try:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError:
            raise Refused("another step is running from this checkout")
        mine = (root / "aws/scripts/step.py").read_bytes()
        try:
            login()
        except Failed as e:
            raise Refused(str(e))
        sync(root)
        if (root / "aws/scripts/step.py").read_bytes() != mine and os.environ.get("STEP_SYNCED") != "1":
            os.environ["STEP_SYNCED"] = "1"  # main brought a newer step.py: that one runs (the lock goes with this process image)
            os.execv(sys.executable, [sys.executable, str(root / "aws/scripts/step.py"), *argv])
        if held(root) and name != "plan":
            raise Refused("ecs.py changed what runs and tofu's state is older: no step and no `back` until a plan was read (aws/RUNBOOK-ecs.md, When EC2 answers again). "
                          "Until then: aws/scripts/ecs.py")
        if name == "plan":
            plan_apply(root, {}, "plan")
        elif name == "back":
            back(root)
        else:
            step(root, name, args)
        return 0
    except Refused as e:
        say(f"REFUSED, nothing applied: {e}")
        return 2
    except Failed as e:
        say(f"FAILED: {e}\nWay back: {sys.argv[0]} back")
        return 3


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
