#!/usr/bin/env python3
"""One command for each step of the switch on AWS, run by whoever applies, from their checkout, with AWS credentials in the environment.

  step.py plan                    plan only: what an apply of today's settings would change (expected: nothing)
  step.py seats-image sha256:..   both seats to that image (W4). The main task is not touched.
  step.py keeper-image sha256:..  the main task to that image (W5). Indexer and limit store are away some minutes.
  step.py keeper-live             the saver signs (W6)
  step.py manifest [FILE]         the public stack manifest of the switch (W6b). Main task and seats are replaced.
  step.py price-live a|b          a seat's robot posts (W7). The Mac's robot keeps running: the program takes either.
  step.py orders-live a|b         a seat's price server takes over the Mac's (W7): Mac, then AWS, then DNS
  step.py back                    undo the last step

A step brings the checkout's code to origin/main (keeping what was applied), edits aws/devnet/devnet.tfvars, plans, and applies ONLY if the plan
changes what that step changes and nothing else. Then it reads the logs until it sees what it must see.
Exit: 0 done. 2 refused, nothing applied. 3 applied (or partly), a check failed: run `step.py back`, or send the output.
"""
import base64, json, os, pathlib, re, shlex, subprocess, sys, tempfile, time, urllib.request

ROOT = pathlib.Path(__file__).resolve().parents[2]
TF, MANIFEST = "aws/devnet/devnet.tfvars", "hosts/manifest/devnet2/stack-manifest.public.json"
JOURNAL = "aws/devnet/.step-journal.json"
HOME = pathlib.Path(os.environ.get("STEP_HOME", os.path.expanduser("~")))
TOFU, AWSCLI, LAUNCHCTL = (shlex.split(os.environ.get(k, d)) for k, d in (("STEP_TOFU", "tofu"), ("STEP_AWSCLI", "aws"), ("STEP_LAUNCHCTL", "launchctl")))
CF = os.environ.get("STEP_CF", "https://api.cloudflare.com/client/v4")
PUBLIC = os.environ.get("STEP_PUBLIC", "https://devnet-price-{n}.percolator.trade/")
MAC = os.environ.get("STEP_MAC", "http://127.0.0.1:{port}/")
WAIT = float(os.environ.get("STEP_WAIT", "1"))  # 0 in tests
ZONE = "percolator.trade"
SEAT_IDX = {"a": 1, "b": 2}  # place of the seat's key in the price set; the Mac keeps 0
DIGEST = re.compile(r"sha256:[0-9a-f]{64}")
IMAGE = "ghcr.io/dcccrypto/percolator-devnet-one@"
FORBIDDEN = [r"ALERT devnet-one", r"cannot write", r"PFP ALERT kind=no_list", r"PFP ALERT kind=key_not_live"]


class Refused(Exception):
    pass


class Failed(Exception):
    pass


def say(text):
    print(time.strftime("%H:%M:%SZ ", time.gmtime()) + text, flush=True)


def run(cmd, **kw):
    r = subprocess.run(cmd, capture_output=True, text=True, **kw)
    if r.returncode:
        raise Failed(f"{' '.join(cmd[:4])} ...: exit {r.returncode}\n{(r.stdout + r.stderr)[-3000:]}")
    return r.stdout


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


def first_feeds(text):
    """The launch markets of the Mac's robots, served first on every home (public feed addresses). Kept if something else set pushfeed_env."""
    f = HOME / "leanmig/lanes/pushers-1225/switch/launch-feeds.txt"
    if not f.exists() or (re.search(r"(?m)^pushfeed_env\b", text) and not re.search(r"(?m)^pushfeed_env = \{ PFP_FIRST_FEEDS = ", text)):
        return text
    feeds = [x.strip() for x in f.read_text().splitlines() if x.strip()]
    if not feeds or not all(re.fullmatch(r"[1-9A-HJ-NP-Za-km-z]{32,44}", x) for x in feeds):
        raise Refused(f"{f}: not a list of feed addresses")
    line = f'pushfeed_env = {{ PFP_FIRST_FEEDS = "{",".join(feeds)}" }}'
    if re.search(r"(?m)^pushfeed_env\b", text):
        return re.sub(r"(?m)^pushfeed_env = .*$", lambda _: line, text)
    return text.rstrip("\n") + "\n" + line + "\n"


# ---- the plan: only what the step changes ------------------------------------------------------------------------------------------------
def norm(v):
    """as the provider and AWS see it: an empty list, map or null is the same as absent"""
    if isinstance(v, dict):
        return {k: x for k, x in ((k, norm(x)) for k, x in v.items()) if x not in (None, [], {})}
    if isinstance(v, list):
        return [norm(x) for x in v]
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
        elif rule["kind"] == "data" and actions != ["update"]:
            problems.append(f"{address}: {'/'.join(actions)}")
    return changed, problems


def main_rules(**task):
    return {"aws_ecs_task_definition.stack": {"kind": "task", **task}, "aws_ecs_service.stack": {"kind": "service"}}


def seat_rules(k, **task):
    return {f'aws_ecs_task_definition.seat["{k}"]': {"kind": "task", **task}, f"aws_ecs_service.seat_{k}[0]": {"kind": "service"}}


def run_rules(seat):
    """stopping or starting a task (run = false/true)"""
    keys = ("desired_count", "wait_for_steady_state")
    if seat is None:
        return {"aws_ecs_service.stack": {"kind": "service", "keys": keys}, "terraform_data.ready": {"kind": "data"},
                **{f"aws_cloudwatch_metric_alarm.{n}[0]": {"kind": "alarm"} for n in ("down", "memory")}}
    return {f"aws_ecs_service.seat_{seat}[0]": {"kind": "service", "keys": keys}, f'terraform_data.seats_ready["{seat}"]': {"kind": "data"},
            **{f'aws_cloudwatch_metric_alarm.{n}["{seat}"]': {"kind": "alarm"} for n in ("seat_down", "seat_process")}}


# ---- the steps: (new tfvars, plan rules, log checks) --------------------------------------------------------------------------------------
def seat_checks(k, *need, minutes=8):
    return (f"/percolator-devnet/seat-{k}", list(need), minutes)


def build(name, args, tf):
    need_seat = lambda: args[0] if args and args[0] in SEAT_IDX and args[0] in seats_of(tf) else (_ for _ in ()).throw(Refused("name the seat: a or b"))
    if name in ("seats-image", "keeper-image"):
        if not args or not DIGEST.fullmatch(args[0]):
            raise Refused("give the image digest: sha256:<64 hex>")
        image = IMAGE + args[0]
    if name == "seats-image":
        new, rules, checks = first_feeds(tf), {}, []
        for k in seats_of(tf):
            new = seat_set(new, k, "image", f'"{image}"')
            rules.update(seat_rules(k, image=image, env={"PFP_FIRST_FEEDS": None}))
            checks.append(seat_checks(k, rf"PFP START .*keyIdx={SEAT_IDX[k]}\b", r"sup: price server slot=\d+"))
        if not rules:
            raise Refused("devnet.tfvars has no seats")
    elif name == "keeper-image":
        new = top_set(tf, "image", f'"{image}"')
        rules, checks = main_rules(image=image), [("/percolator-devnet/one", [r'"keeper":"saver","mode":"(dry|live)"', r'"keeper":"outsider"'], 8)]
        for k in seats_of(tf):  # a seat that follows `image` moves with it: that is seats-image's step
            if seat_get(tf, k, "image") is None:
                raise Refused(f"seat {k} has no image of its own: it would move with the main task. Run seats-image first")
    elif name == "keeper-live":
        new = top_set(tf, "live", "true")
        rules, checks = main_rules(env={"LIVE": "on"}), [("/percolator-devnet/one", [r'"keeper":"saver","mode":"live"'], 8)]
    elif name == "manifest":
        new = tf
        rules = main_rules(env={"MANIFEST_GZ_B64": None})
        checks = [("/percolator-devnet/one", [r'"keeper":"saver","mode":"(dry|live)"'], 8)]
        for k in seats_of(tf):
            rules.update(seat_rules(k, env={"MANIFEST_GZ_B64": None}))
            checks.append(seat_checks(k, rf"PFP START .*keyIdx={SEAT_IDX[k]}\b"))
    elif name == "price-live":
        k = need_seat()
        new = seat_set(tf, k, "live", "true")
        rules, checks = seat_rules(k, env={"LIVE": "on"}), [seat_checks(k, rf"PFP START .*keyIdx={SEAT_IDX[k]}\b.*mode=live", r"PFP LAND ")]
    elif name == "orders-live":
        k = need_seat()
        new = seat_set(tf, k, "orders_live", "true")
        rules, checks = seat_rules(k, env={"ORDERS": "live"}), [seat_checks(k, r"price server slot=\d+ peers=2 ")]
    else:
        raise Refused(f"unknown step {name}")
    return new, rules, checks


# ---- tofu, logs ----------------------------------------------------------------------------------------------------------------------------
def plan_apply(root, rules, label):
    """plan, look at what it would change, apply that very plan. -> True if something was applied"""
    d = [f"-chdir={root / 'aws/devnet'}"]
    with tempfile.TemporaryDirectory() as tmp:
        out = os.path.join(tmp, "step.plan")
        try:
            run(TOFU + d + ["plan", "-input=false", "-no-color", "-var-file=devnet.tfvars", f"-out={out}"])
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
            run(TOFU + d + ["apply", "-input=false", "-no-color", out])
        except Failed as e:
            raise Failed(f"the apply did not finish (ECS rolls a failed deployment back):\n{e}")
    return True


def log_lines(group, since_ms):
    return json.loads(run(AWSCLI + ["logs", "filter-log-events", "--region", "eu-west-2", "--log-group-name", group, "--start-time", str(since_ms),
                                    "--output", "json", "--query", "events[].message"]) or "[]")


def check_logs(checks, since_ms):
    for group, need, minutes in checks:
        end = time.time() + minutes * 60 * WAIT
        while True:
            lines = log_lines(group, since_ms)
            bad = [l for l in lines for p in FORBIDDEN if re.search(p, l)]
            if bad:
                raise Failed(f"{group}: {bad[0].strip()[:300]}")
            missing = [p for p in need if not any(re.search(p, l) for l in lines)]
            if not missing:
                say(f"OK {group}: seen {' and '.join(need)}; no alert")
                break
            if time.time() >= end:
                raise Failed(f"{group}: after {minutes} min not seen: {' / '.join(missing)}")
            time.sleep(30 * WAIT)


# ---- the checkout: code from origin/main, what was applied stays ---------------------------------------------------------------------------
def git(root, *args):
    return run(["git", "-C", str(root), *args])


def sync(root):
    dirty = [l[3:] for l in git(root, "status", "--porcelain", "--untracked-files=no").splitlines()]
    other = [p for p in dirty if p not in (TF, MANIFEST)]
    if other:
        raise Refused(f"the checkout has other changes: {', '.join(other)}")
    git(root, "fetch", "-q", "origin", "main")
    keep = {p: (root / p).read_text() for p in dirty}
    old = git(root, "rev-parse", "HEAD").strip()
    if dirty:
        git(root, "checkout", "-q", "--", *dirty)
    git(root, "checkout", "-q", "--detach", "origin/main")
    for p, ours in keep.items():
        theirs = (root / p).read_text()
        if p == MANIFEST:  # one writer (the switch); what was applied wins
            (root / p).write_text(ours)
            continue
        base = git(root, "show", f"{old}:{p}")
        mine, was, main = (set(x.splitlines()) for x in (ours, base, theirs))
        if mine - was <= main and not (was - mine) & main:
            continue  # main records everything that was applied here (and may say more): main's file
        with tempfile.TemporaryDirectory() as tmp:
            files = [pathlib.Path(tmp) / n for n in ("applied", "base", "main")]
            for f, text in zip(files, (ours, base, theirs)):
                f.write_text(text)
            r = subprocess.run(["git", "merge-file", "-p", *map(str, files)], capture_output=True, text=True)
        if r.returncode:
            (root / p).write_text(ours)
            raise Refused(f"{p}: origin/main and what was applied here disagree")
        (root / p).write_text(r.stdout)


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
    end = time.time() + minutes * 60 * WAIT
    while True:
        ok, got = probe()
        if ok:
            say(f"OK {what}: {got}")
            return
        if time.time() >= end:
            raise Failed(f"{what}: after {minutes} min still {got}")
        time.sleep(5 * WAIT)


def lctl(*args, must=True):
    r = subprocess.run(LAUNCHCTL + list(args), capture_output=True, text=True)
    if r.returncode and must:
        raise Failed(f"launchctl {' '.join(args)}: exit {r.returncode} {r.stderr.strip()}")


def mac_stop(label):
    u = f"gui/{os.getuid()}"
    lctl("disable", f"{u}/{label}")
    lctl("bootout", f"{u}/{label}", must=False)  # not loaded = already out
    say(f"Mac: {label} disabled and stopped")


def mac_start(label):
    u = f"gui/{os.getuid()}"
    lctl("enable", f"{u}/{label}")
    lctl("bootstrap", u, str(HOME / f"Library/LaunchAgents/{label}.plist"), must=False)  # loaded already = fine
    say(f"Mac: {label} enabled and started")


def mac_peers(public):
    """Mac server 1 finds the other two by their public names (True), or on this machine as before (False)"""
    run_dir = HOME / "leanmig/lanes/live-test-1225/svc/run"
    f = run_dir / "orders-extra.0.json"
    extra = json.loads(f.read_text()) if f.exists() else {}
    want = ["ws://127.0.0.1:24851", "wss://devnet-price-2.percolator.trade", "wss://devnet-price-3.percolator.trade"] if public else None
    if extra.get("peers") == want:
        return
    old = f.read_text() if f.exists() else None
    extra.pop("peers", None)
    if want:
        extra["peers"] = want

    def put(text):
        (run_dir / "servers.planned").touch()
        if text is None:
            f.unlink(missing_ok=True)
        else:
            f.write_text(text)
        lctl("kickstart", "-k", f"gui/{os.getuid()}/com.percolator.livetest-orders0")

    put(json.dumps(extra) + "\n")
    try:
        wait_for("Mac server 1 has both other servers", lambda: ((s := status_of(MAC.format(port=24851)))[1] == 2, f"idx/peers {s}"), 2)
    except Failed:
        put(old)
        raise
    say("Mac server 1: peers by " + ("public names" if public else "this machine"))


def tunnel_id(seat, back):
    d = HOME / ".config/percolator-cloudflare"
    if back:
        return (d / "devnet-launch-mac.id").read_text().strip()
    raw = (d / f"aws-price-{SEAT_IDX[seat] + 1}.token").read_text().strip()
    return json.loads(base64.b64decode(raw + "=" * (-len(raw) % 4)))["t"]  # the tunnel's id is in its token; nothing else is read


def dns(seat, back):
    name = f"devnet-price-{SEAT_IDX[seat] + 1}.{ZONE}"
    want = f"{tunnel_id(seat, back)}.cfargotunnel.com"
    try:
        h = {"authorization": "Bearer " + (HOME / ".config/percolator-cloudflare/api.token").read_text().strip(), "content-type": "application/json"}
        zone = get_json(f"{CF}/zones?name={ZONE}", h)["result"][0]["id"]
        rec = get_json(f"{CF}/zones/{zone}/dns_records?type=CNAME&name={name}", h)["result"][0]
        get_json(f"{CF}/zones/{zone}/dns_records/{rec['id']}", h, json.dumps({"content": want}).encode(), "PATCH")
        say(f"DNS: {name} -> {want}")
    except Exception as e:  # noqa: BLE001 - the token may not edit DNS; the check that follows waits for a hand
        say(f"DNS NOT CHANGED ({type(e).__name__}). Do it by hand NOW: CNAME {name} -> {want} (proxied). Waiting for it.")


WATCH = "com.percolator.livetest-servers-watch"


def orders_before(k):
    n = SEAT_IDX[k]
    bundle = HOME / f"leanmig/lanes/live-test-1225/svc/run/orders-bundle.{n}"
    if not bundle.exists():
        raise Refused("the Mac's price servers are not on the new build yet (switch step 01): AWS can not sign beside them")
    mac_peers(True)
    mac_stop(WATCH)  # it looks at this machine's ports and would call a moved server gone (the outside watch looks at the public names)
    mac_stop(f"com.percolator.livetest-orders{n}")


def orders_undo_mac(k, tf):
    """the Mac's server of this seat again (AWS is not signing with its key); with no seat left on AWS, the peers and the watch as before"""
    mac_start(f"com.percolator.livetest-orders{SEAT_IDX[k]}")
    if not any(seat_get(tf, x, "orders_live") == "true" for x in seats_of(tf)):
        mac_peers(False)
        mac_start(WATCH)


def orders_after(k):
    n = SEAT_IDX[k]
    dns(k, back=False)
    wait_for(f"public devnet-price-{n + 1}", lambda: ((s := status_of(PUBLIC.format(n=n + 1))) == (n, 2), f"idx/peers {s}"), 10)
    wait_for("public devnet-price-1", lambda: ((s := status_of(PUBLIC.format(n=1))) == (0, 2), f"idx/peers {s}"), 3)
    say("now place one test order: it has to fill. If it does not: step.py back")


# ---- way back ------------------------------------------------------------------------------------------------------------------------------
SIGNING = {"keeper-live": (None, "live", "false"), "price-live": ("a|b", "live", "false"), "orders-live": ("a|b", "orders_live", "false")}


def run_set(tf, seat, value):
    return top_set(tf, "run", value) if seat is None else seat_set(tf, seat, "run", value)


def back(root):
    entries = journal(root)
    if not entries:
        raise Refused("nothing to undo here")
    e = entries[-1]
    name, args, before = e["step"], e["args"], e["before"]
    since = int(time.time() * 1000)
    say(f"back: undoing {name} {' '.join(args)}")
    tf = (root / TF).read_text()
    _, rules, _ = build(name, args, tf) if name != "manifest" else build(name, [], tf)
    if name in SIGNING:
        # stop signing in this order: a failed deployment rolls back to the last good one, which is the signing one
        seat = args[0] if SIGNING[name][0] else None
        (root / TF).write_text(run_set(tf, seat, "false"))
        plan_apply(root, run_rules(seat), "back 1/3: stop the task")
        if name == "orders-live":  # nothing on AWS signs now: the Mac's server and the name go back at once
            orders_undo_mac(seat, before[TF])
            dns(seat, back=True)
        (root / TF).write_text(run_set(before[TF], seat, "false"))
        env = {"LIVE": "off"} if name != "orders-live" else {"ORDERS": "dry"}
        plan_apply(root, main_rules(env=env) if seat is None else seat_rules(seat, env=env), "back 2/3: the setting off")
        (root / TF).write_text(before[TF])
        plan_apply(root, run_rules(seat), "back 3/3: start it again, dry")
        group = "/percolator-devnet/one" if seat is None else f"/percolator-devnet/seat-{seat}"
        dry = {"keeper-live": r'"keeper":"saver","mode":"dry"', "price-live": r"PFP START .*mode=dryrun", "orders-live": r"price server slot=\d+ peers=0 "}[name]
        check_logs([(group, [dry], 8)], since)
    else:
        for p, text in before.items():
            (root / p).write_text(text)
        if name in ("seats-image", "keeper-image"):
            prev = before[TF]
            if name == "keeper-image":
                rules = main_rules(image=re.search(r'(?m)^image[ \t]*=[ \t]*"([^"]*)"', prev).group(1))
            else:
                rules = {}
                for k in seats_of(prev):
                    rules.update(seat_rules(k, image=(seat_get(prev, k, "image") or '""').strip('"'), env={"PFP_FIRST_FEEDS": None}))
        plan_apply(root, rules, "back")
    write_journal(root, entries[:-1])
    say("back: done")


def step(root, name, args):
    before = {TF: (root / TF).read_text()}
    if name == "manifest":
        src = pathlib.Path(args[0] if args else HOME / "leanmig/lanes/live-test-1225/out/stack-manifest.closed.public.json")
        before[MANIFEST] = (root / MANIFEST).read_text()
        text = src.read_text()
        if "programs" not in json.loads(text):
            raise Refused(f"{src} is not a stack manifest")
    new, rules, checks = build(name, args, before[TF])
    since = int(time.time() * 1000)
    entries = journal(root)

    def put_back():
        for p, t in before.items():
            (root / p).write_text(t)
        write_journal(root, entries)

    try:
        (root / TF).write_text(new)
        if name == "manifest":
            (root / MANIFEST).write_text(text)
        if name == "orders-live":
            try:
                orders_before(args[0])
            except Failed as e:
                raise Refused(str(e))
        write_journal(root, entries + [{"step": name, "args": args, "before": before}])
        applied = plan_apply(root, rules, name)
    except Refused:
        put_back()
        if name == "orders-live":
            orders_undo_mac(args[0], before[TF])
        raise
    if not applied:
        write_journal(root, journal(root)[:-1])
    check_logs(checks, since if applied else since - 3_600_000)
    if name == "orders-live":
        orders_after(args[0])
    say(f"DONE {name} {' '.join(args)}. Way back: {sys.argv[0]} back")


def main(argv, root=ROOT):
    if not argv or argv[0] in ("-h", "--help"):
        print(__doc__)
        return 2
    name, args = argv[0], argv[1:]
    try:
        sync(root)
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
    # the code must be that of origin/main before it runs: bring the checkout up first, and start again if this file moved
    if os.environ.get("STEP_SYNCED") != "1" and len(sys.argv) > 1 and sys.argv[1] not in ("-h", "--help"):
        mine = pathlib.Path(__file__).read_bytes()
        try:
            sync(ROOT)
        except (Refused, Failed) as e:
            say(f"REFUSED, nothing applied: {e}")
            sys.exit(2)
        if pathlib.Path(__file__).read_bytes() != mine:
            os.environ["STEP_SYNCED"] = "1"
            os.execv(sys.executable, [sys.executable, __file__, *sys.argv[1:]])
    sys.exit(main(sys.argv[1:]))
