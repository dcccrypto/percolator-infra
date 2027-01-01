#!/usr/bin/env python3
"""The move of the price robots from the Mac to the two seats on AWS, by ECS alone: a new task definition and an update of the service. For a time in
which the account's EC2 calls fail, so that no tofu plan can run (30 Dec 2026). Run by whoever holds the AWS login, on the Mac that runs the robots.

  ecs.py look                   what runs where; changes nothing
  ecs.py file-check             is devnet.tfvars what runs? Changes nothing. Needs tofu, not EC2
  ecs.py robot-image sha256:..  both seats, a then b, to that image (robots of the Mac's version). They stay as they are: dry, or signing
  ecs.py robot-check a|b        may this seat's robot take over? Changes nothing. Good about 15 minutes after robot-image
  ecs.py feed one|all           the Mac's orders feed reads the list of robot 0 alone (needed before a robot leaves the Mac), or of all three as before
  ecs.py robot-live a|b         the Mac's robot stops, then the seat's robot signs with that key. If it does not post, all goes back by itself
  ecs.py robot-back a|b         the seat's robot stops signing, then the Mac's starts. Works from every state
  ecs.py servers-live a|b       the Mac's order server of that key ends, then the seat's server signs with it, and its public name points to AWS. By itself back on failure
  ecs.py servers-back a|b       the seat's server stops signing, then the Mac's starts and has its name again. The seat's robot goes on. Works from every state
  ecs.py seat-size a|b 256|512  that seat's share of a CPU (1024 = one); it starts anew while the others work
  ecs.py stop | start           the emergency stop of both seats, and back as they were. The Mac's own: live-test-1225/scripts/stop-all.sh
  ecs.py main-image sha256:..   the main task (saver, outsider, indexer, limit store) to that image; its indexer has to be the one of today
                                robot-image and main-image take along the program hashes of this checkout's address files
  ecs.py indexer-new sha256:.. lean-<8 hex>.sqlite   the main task to an image with ANOTHER indexer and to its own, already filled copy of the
                                database (seed-indexer.py), both in one step. The copy in use is not touched
  ecs.py indexer-back           undoes the last indexer-new of this checkout: the image and the copy of before it, both. Only while the main task runs what that step
                                brought; else nothing is changed (exit 2; 3 if it is back already and not seen to work), and the text says what leads on
  ecs.py helper-allow           the main task's start role may read the parameter helper-keypair (one line more in its one policy, nothing else)
  ecs.py helper-on PUBKEY       a helper beside the Mac's, DRY, with its own new key (parameter helper-keypair)
  ecs.py helper-live            that helper signs
  ecs.py helper-back            no helper on AWS, from every state
                                main-image, the indexer steps and each helper step start the main task anew: about 5 minutes without its indexer and limit store

One key signs in one place: a key moves only when the side that had it is seen stopped. ECS starts a seat's new task after the old one is gone
(maximumPercent 100). The settings that a seat falls back to are the dry ones.
When something fails: percolator-ops (private), runbooks/infra/RUNBOOK-failures.md.
What was changed by ECS is not in tofu's state: aws/RUNBOOK-ecs.md, "When EC2 answers again".
Exit: 0 done. 2 refused, nothing changed. 3 a step failed: the text says whether something was changed, and how it stands.
"""
import base64, fcntl, gzip, json, os, pathlib, plistlib, re, subprocess, sys, tempfile, time

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import step as S
from step import Failed, Refused, SEAT_IDX, say

ROOT = S.ROOT
MORE = "hosts/manifest/devnet2/stack-manifest.earlier.public.json"
FILES = {"MANIFEST_GZ_B64": "hosts/manifest/devnet2/stack-manifest.public.json", "MANIFEST_MORE_GZ_B64": MORE}  # setting: the address file that it carries, packed
RUN = S.HOME / "leanmig/svc/lean-devnet2/push/run"          # the Mac robots' files
AGENTS = S.HOME / "Library/LaunchAgents"
FEED, FEED_URL = "com.percolator.livetest-feed", os.environ.get("ECS_FEED", "http://127.0.0.1:24860/")
QUIET = S.HOME / "leanmig/lanes/QUIET"
CHECKS = 12  # good looks at the markets since the start, one a minute: a market counts as gone in the eleventh that does not find it
# what register-task-definition takes of what describe-task-definition says
TAKES = ("family", "taskRoleArn", "executionRoleArn", "networkMode", "containerDefinitions", "volumes", "placementConstraints", "requiresCompatibilities",
         "cpu", "memory", "pidMode", "ipcMode", "proxyConfiguration", "ephemeralStorage", "runtimePlatform", "enableFaultInjection")


def label(n):
    return f"com.percolator.pushfeed2-p{n}"


def server(n):
    return f"com.percolator.livetest-orders{n}"


# ---- ECS -----------------------------------------------------------------------------------------------------------------------------------
def service(k):
    found = S.ecs("describe-services", "--cluster", S.CLUSTER, "--services", S.family(k)).get("services") or []
    if len(found) != 1 or found[0].get("status") != "ACTIVE":
        raise Failed(f"ECS shows no service {S.family(k)}")
    most = (found[0].get("deploymentConfiguration") or {}).get("maximumPercent")
    if most != 100:
        raise Refused(f"{S.family(k)} may run {most} % of its tasks, not 100")
    return found[0]


def definition(arn):
    return S.ecs("describe-task-definition", "--task-definition", arn)["taskDefinition"]


def env_of(td):
    return {e["name"]: e["value"] for e in td["containerDefinitions"][0].get("environment") or []}


def secrets_of(td):
    return {e["name"]: e["valueFrom"] for e in td["containerDefinitions"][0].get("secrets") or []}


def changed(td, image=None, env=None, secrets=None, cpu=None, first=lambda: None):
    """that definition with another image, another CPU share, other settings and other secrets (None = without it), registered. -> its arn (the same one when nothing differs).
    `first` is called when something differs, before anything is changed"""
    new = json.loads(json.dumps({x: td[x] for x in TAKES if td.get(x) not in (None, [], "")}))
    box = new["containerDefinitions"][0]
    box["image"] = image or box["image"]
    box["environment"] = [{"name": n, "value": v} for n, v in sorted({**env_of(td), **(env or {})}.items()) if v is not None]
    if secrets:
        box["secrets"] = [{"name": n, "valueFrom": v} for n, v in sorted({**secrets_of(td), **secrets}.items()) if v is not None]
    new["cpu"] = cpu or td["cpu"]
    if (box["image"], env_of(new), secrets_of(new), new["cpu"]) == (td["containerDefinitions"][0]["image"], env_of(td), secrets_of(td), td["cpu"]):
        return td["taskDefinitionArn"]
    first()
    with tempfile.NamedTemporaryFile("w", suffix=".json") as f:  # addresses of secrets, never their values
        json.dump(new, f)
        f.flush()
        return S.ecs("register-task-definition", "--cli-input-json", f"file://{f.name}")["taskDefinition"]["taskDefinitionArn"]


def only_hashes(a, b):
    """do two address files differ in nothing but what the program files are (their hash and length)?"""
    def rest(x):
        x = json.loads(x)
        return {**x, "programs": {n: {i: v for i, v in p.items() if i not in ("sha256", "len")} for n, p in x["programs"].items()}}
    try:
        return a != b and rest(a) == rest(b)
    except (ValueError, KeyError, TypeError, AttributeError):
        return False


def new_hashes(td):
    """the address files of this checkout for a task that starts anyway: after a program update their hashes are others. Another address is no matter of this step"""
    out = {}
    for n, f in FILES.items():
        if env_of(td).get(n):
            text = (ROOT / f).read_bytes()
            if only_hashes(gzip.decompress(base64.b64decode(env_of(td)[n])), text):
                out[n] = base64.b64encode(gzip.compress(text, 9, mtime=0)).decode()
    return out


def deploy(k, arn, count, minutes=12):
    """the service on that definition with so many tasks, and settled; ECS going back to another one is a failure at once"""
    n, e = SEAT_IDX.get(k), env_of(definition(arn)) if count and k in SEAT_IDX else {}
    for job, signing in ((label, e.get("LIVE") == "on"), (server, e.get("ORDERS") == "live")):
        if signing and pids(job(n)):
            raise Failed(f"seat {k} is NOT started: the Mac's {job(n)} is loaded")
    S.ecs("update-service", "--cluster", S.CLUSTER, "--service", S.family(k), "--task-definition", arn, "--desired-count", str(count))
    try:
        settles(k, arn, count, minutes)
    except Refused as e:
        raise Failed(str(e))  # refused is what changed nothing, and this did


def settles(k, arn, count, minutes=12):
    def probe():
        s = service(k)
        if s["taskDefinition"] != arn:
            raise Failed(f"{S.family(k)} did not come up on {short(arn)}: ECS went back to {short(s['taskDefinition'])}")
        d = s.get("deployments") or []
        return len(d) == 1 and d[0].get("rolloutState") == "COMPLETED" and s["runningCount"] == count, f"{s['runningCount']} running, {'/'.join(str(x.get('rolloutState')) for x in d)}"
    S.wait_for(f"{S.family(k)} on {short(arn)} with {count} task(s)", probe, minutes)


def short(arn):
    return arn.rsplit("/", 1)[-1]


def signs(k, name, value):
    """can AWS sign with this seat's key NOW: a task that is not yet stopped, or a service that would start one, with that setting"""
    arns = {t["taskDefinitionArn"] for d in ("RUNNING", "STOPPED") for t in S.tasks_of(k, d) if t["lastStatus"] != "STOPPED"}
    s = service(k)
    if s["desiredCount"] > 0:
        arns |= {s["taskDefinition"]} | {d["taskDefinition"] for d in s.get("deployments") or [] if d.get("desiredCount", 0) > 0}
    return any(env_of(definition(a)).get(name) == value for a in arns)


def lines(k, minutes=6):
    """what the running task of the service's own definition wrote lately; None = there is no such task"""
    arn = service(k)["taskDefinition"]
    task = next((t["taskArn"].rsplit("/", 1)[1] for t in S.tasks_of(k, "RUNNING") if t["lastStatus"] == "RUNNING" and t["taskDefinitionArn"] == arn), None)
    if not task:
        return None
    try:
        return json.loads(S.run(S.AWSCLI + ["logs", "filter-log-events", "--region", S.REGION, "--log-group-name", f"/{S.CLUSTER}/seat-{k}", "--log-stream-names", f"seat/seat/{task}",
                                            "--start-time", str(int((time.time() - 60 * minutes) * 1000)), "--output", "json", "--query", "events[].message"]) or "[]") or []
    except Failed as e:
        if "ResourceNotFound" in str(e):
            return []
        raise


# ---- the robots, on either side ------------------------------------------------------------------------------------------------------------
def aws_robot(k):
    """the last two lines a minute that the seat says of its robot (stack.mjs, robotLine)"""
    out = []
    for l in lines(k) or []:
        m = re.search(r"sup: robot (idx=.*)$", l.strip())
        if m:
            r = dict(x.split("=", 1) for x in m[1].split(" ") if "=" in x)
            out.append({**r, "held": {x for x in r.get("held", "").split(",") if x}, "landed": int(r["landed"]), "good": int(r["good"]), "age": int(r["age"]) if re.fullmatch(r"-?\d+", r["age"]) else 10 ** 6, "sol": float(r["sol"])})
    return out[-2:]


def mac_robot(n):
    f = RUN / f"health-p{n}.json"
    try:
        h = json.loads(f.read_text())
        return {"age": time.time() - f.stat().st_mtime, "live": h.get("dryRun") is False, "landed": h["txLanded"], "held": {x[:6] for x in h["tokens"]["served"]}, "sol": h["payerLamports"] / 1e9}
    except (OSError, ValueError, KeyError, TypeError):
        return None


pids, alive = S.pids, S.alive


def posting(n):
    """does the robot of key n post, wherever it is? -> (yes, what is seen)"""
    k = next((s for s, i in SEAT_IDX.items() if i == n), None)
    if k and signs(k, "LIVE", "on"):
        r = aws_robot(k)
        ok = len(r) == 2 and r[1]["mode"] == "live" and r[1]["age"] < 60 and r[1]["landed"] > r[0]["landed"]
        return ok, f"AWS seat {k}: " + (f"{r[-1]['mode']}, {r[-1]['landed']} posts landed, {r[-1]['places']} places" if r else "says nothing of its robot yet")
    r = mac_robot(n)
    ok = bool(r) and r["age"] < 40 and r["live"] and r["landed"] > 0 and bool(pids(label(n)))
    return ok, "Mac: " + (f"{r['landed']} posts landed, last word {r['age']:.0f} s ago, {len(r['held'])} places, {r['sol']:.2f} SOL" if r else "no health file")


def others_post(n):
    for i in range(3):
        if i != n:
            ok, seen = posting(i)
            if not ok:
                raise Refused(f"robot {i} does not post ({seen}): first bring it back, then take robot {n} away")


def mac_away(n):
    """the Mac's robot is stopped, stays stopped after a restart of the Mac, and none of its processes is left"""
    was = pids(label(n))
    S.mac_stop(label(n))
    S.wait_for(f"the Mac's robot {n} is gone", lambda: (not (left := [p for p in was | pids(label(n)) if alive(p)]), f"processes left: {left or 'none'}"), 1)


def mac_again(n):
    k = next((s for s, i in SEAT_IDX.items() if i == n), None)
    if k and signs(k, "LIVE", "on"):
        raise Failed(f"the Mac's robot {n} is NOT started: AWS can sign with its key")
    since = (mac_robot(n) or {}).get("landed")
    S.mac_start(label(n))
    S.wait_for(f"the Mac's robot {n} posts", lambda: ((r := posting(n))[0] and mac_robot(n)["landed"] != since, r[1]), 3)


def ready(k):
    """why this seat's robot may not take over now (Refused), or its last line"""
    n = SEAT_IDX[k]
    r = aws_robot(k)
    if not r:
        raise Refused(f"seat {k} says nothing of its robot: is it on the new image, and up for some minutes?")
    r, mac = r[-1], mac_robot(n)
    if r["idx"] != str(n) or r["age"] > 60:
        raise Refused(f"seat {k}: its robot is at place {r['idx']}, its health is {r['age']} s old")
    if r["good"] < CHECKS or r["lastcheck"] != "good":
        raise Refused(f"seat {k}: not known yet, wait. {r['good']} good looks at the markets since the start, {CHECKS} are needed; the last one was {r['lastcheck']}")
    if not mac:
        raise Refused(f"the Mac's robot {n} has no health file to compare with")
    if r["held"] != mac["held"]:
        raise Refused(f"seat {k} serves other tokens than the Mac's robot {n}. Only on the Mac: {', '.join(sorted(mac['held'] - r['held'])) or 'none'}; only on AWS: {', '.join(sorted(r['held'] - mac['held'])) or 'none'}")
    if r["sol"] < 0.35:
        raise Refused(f"price key {n} holds {r['sol']:.2f} SOL: fill it first")
    return r


def same_robot(k):
    """the image's robot is the commit that the Mac's robot of this key runs (the folder of its start script is named after it)"""
    path = plistlib.loads((AGENTS / f"{label(SEAT_IDX[k])}.plist").read_bytes())["ProgramArguments"][1]
    mac = pathlib.Path(path).parent / "HEAD"
    want = mac.read_text().split()[0] if mac.exists() else ""
    have = labels(definition(service(k)["taskDefinition"])["containerDefinitions"][0]["image"].rsplit("@", 1)[1]).get("perc.price.sha", "")
    if len(want) < 8 or have[:len(want)] != want[:len(have)] or not have:
        raise Refused(f"seat {k} runs robot {have[:8] or '?'}, the Mac {want[:8] or '?'}")


def labels(digest):
    repo = S.IMAGE.removeprefix("ghcr.io/").removesuffix("@")
    try:
        token = S.registry(f"token?scope=repository:{repo}:pull")["token"]
        m = S.registry(f"v2/{repo}/manifests/{digest}", token)
        if "manifests" in m:
            m = S.registry(f"v2/{repo}/manifests/" + next(x["digest"] for x in m["manifests"] if x["platform"]["architecture"] == "arm64"), token)
        return S.registry(f"v2/{repo}/blobs/{m['config']['digest']}", token)["config"]["Labels"]
    except Exception as e:  # noqa: BLE001 - not known is not good enough
        raise Refused(f"cannot read what {digest[:19]} holds: {type(e).__name__}: {e}")


# ---- the Mac's orders feed -------------------------------------------------------------------------------------------------------------------
def feed_lists():
    return (plistlib.loads((AGENTS / f"{FEED}.plist").read_bytes()).get("EnvironmentVariables") or {}).get("FEEDS")


def feed_state():
    try:
        m = S.get_json(FEED_URL)["markets"]
        return sum(1 for x in m.values() if x.get("ageMs") is not None and x["ageMs"] < 20_000)
    except Exception:  # noqa: BLE001 - any failure is "no answer"
        return 0


FEED_OFF = f"THE MAC'S FEED IS OFF: start it now. Again `feed one` (or `feed all`), or by hand: launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/{FEED}.plist"


def feed_set(lists):
    f = AGENTS / f"{FEED}.plist"
    d = plistlib.loads(f.read_bytes())
    e = d.setdefault("EnvironmentVariables", {})
    e.pop("FEEDS", None)
    if lists:
        e["FEEDS"] = lists
    new = f.with_suffix(".plist.new")
    new.write_bytes(plistlib.dumps(d))
    os.replace(new, f)
    u = f"gui/{os.getuid()}"
    was = pids(FEED)
    S.lctl("bootout", f"{u}/{FEED}", must=False)
    S.wait_for("the old feed is gone", lambda: (not any(alive(p) for p in was), "still there"), 1)
    S.job_in(FEED)


def feed(which):
    """a robot that left the Mac writes its list no more; the Mac's feed then has to read the list of robot 0 alone"""
    if which not in ("one", "all"):
        raise Refused("feed one, or feed all")
    want, was = (str(RUN / "user-feeds-0.json") if which == "one" else None), feed_lists()
    on = S.is_in(FEED)
    if not on:
        say("THE MAC'S FEED IS OFF: it is started")
    if want == was and on:
        return say(f"the Mac's feed reads {'the list of robot 0' if want else 'all three lists'} already")
    if which == "all":
        for k, n in SEAT_IDX.items():
            if signs(k, "LIVE", "on"):
                raise Refused(f"robot {n} is on AWS: its list on this Mac is old")
    before = feed_state()
    if on and not before:
        raise Refused("the Mac's feed has no fresh price now: nothing changed")
    least = max(1, before * 0.95)
    try:
        feed_set(want)
        S.wait_for("the Mac's feed has its prices again", lambda: ((n := feed_state()) >= least, f"{n} markets with a fresh price, had {before}"), 2)
    except (Failed, KeyboardInterrupt) as x:
        say(f"NOT GOOD: {x}\nthe feed as before")
        try:
            feed_set(was)
            S.wait_for("the feed as before", lambda: ((n := feed_state()) >= least, f"{n} markets with a fresh price"), 2)
        except (Failed, KeyboardInterrupt) as y:
            raise Failed(f"{y}\n" + ("the feed is loaded, but has too few prices" if S.is_in(FEED) else FEED_OFF))
        raise Failed("the feed did not come back with that list; it runs as before again")
    say(f"DONE feed {which}")


# ---- the steps -----------------------------------------------------------------------------------------------------------------------------
def look():
    for k, n in SEAT_IDX.items():
        s = service(k)
        td = definition(s["taskDefinition"])
        e = env_of(td)
        say(f"seat {k}: {short(s['taskDefinition'])}, {s['runningCount']} of {s['desiredCount']} running, {td.get('cpu')} CPU {td.get('memory')} MB, robot {'SIGNS' if e.get('LIVE') == 'on' else 'dry'}, order server {'SIGNS' if e.get('ORDERS') == 'live' else 'dry'}, {td['containerDefinitions'][0]['image'][-64:][:12]}")
        for r in aws_robot(k)[-1:]:
            say(f"  its robot: {r['mode']}, {r['places']} places, {r['good']} good looks, last {r['lastcheck']}, {r['landed']} posts landed, {r['sol']} SOL")
    for n in range(3):
        ok, seen = posting(n)
        say(f"key {n}: {'posts' if ok else 'DOES NOT POST'}. {seen}")
    for n in range(3):
        ok, seen = trades(n)
        say(f"order server {n + 1}: {'trades' if ok else 'DOES NOT TRADE'}. {seen}")
    try:
        s = service(None)
        td = definition(s["taskDefinition"])
        try:
            history = copy_of(td)[1]
        except Refused:
            history = "unknown"
        say(f"main task: {short(s['taskDefinition'])}, {s['runningCount']} of {s['desiredCount']} running, {td['containerDefinitions'][0]['image'][-64:][:12]}, history {history}")
    except (Failed, Refused, *UNREAD) as x:  # the seats and the Mac are said all the same
        say(f"main task: not known ({told(x).splitlines()[0][:160]})")
    if not S.is_in(FEED):
        say(FEED_OFF)
    say(f"the Mac's feed reads {'the list of robot 0' if feed_lists() else 'all three lists'}, {feed_state()} markets with a fresh price")


# ---- devnet.tfvars against what runs ---------------------------------------------------------------------------------------------------------------
TASKS = {None: ("aws_ecs_task_definition.stack", "aws_ecs_service.stack"), **{k: (f'aws_ecs_task_definition.seat["{k}"]', f"aws_ecs_service.seat_{k}[0]") for k in SEAT_IDX}}


def bare(v):
    """without what ECS fills in by itself and what tofu writes as nothing: 0, "", false, empty lists"""
    if isinstance(v, dict):
        return {k: x for k, x in ((k, bare(x)) for k, x in v.items()) if x not in (None, "", 0, [], {})}
    return [bare(x) for x in v] if isinstance(v, list) else v


def flat(text, more):
    """a task as {what: value}. Packed settings are unpacked: tofu and Python pack the same text to other bytes"""
    out = dict(more)
    boxes = S.containers(text)
    for name, c in boxes.items():
        for n, v in c.pop("environment", {}).items():
            try:
                out[f"setting {n}"] = gzip.decompress(base64.b64decode(v)) if n.endswith("_GZ_B64") else v
            except (ValueError, OSError, EOFError):
                out[f"setting {n}"] = v
        out.update({f"secret {n}": v for n, v in c.pop("secrets", {}).items()})
        out.update({f"{name}'s {n}": v for n, v in bare(c).items()})
    return out


def of_file(account):
    """what tofu makes of devnet.tfvars, task by task: an offline plan (no state, no cloud)"""
    with tempfile.TemporaryDirectory() as tmp:
        f = os.environ.get("ECS_PLAN") or f"{tmp}/plan.json"  # a ready one in tests
        if not os.environ.get("ECS_PLAN"):
            S.run([str(ROOT / "aws/scripts/offline-plan.sh"), f, "-var", f"account_id={account}"])
        plan = {r["address"]: r["change"]["after"] for r in json.loads(pathlib.Path(f).read_text())["resource_changes"]}
    out = {}
    for k, (address, unit) in TASKS.items():
        td, count = plan.get(address) or {}, (plan.get(unit) or {}).get("desired_count")
        if not td.get("container_definitions") or count is None:
            raise Refused(f"the offline plan does not show {address} and {unit}")
        out[k] = flat(td["container_definitions"], {"tasks": count, "cpu": td["cpu"], "memory": td["memory"], "volumes": sorted(v["name"] for v in td.get("volume") or [])})
    return out


def file_check():
    """an apply of a file that differs from what runs would undo a move: a key with nobody, or the old image"""
    now = {k: service(k) for k in TASKS}
    run = {k: definition(s["taskDefinition"]) for k, s in now.items()}
    try:
        file = of_file(run[None]["executionRoleArn"].split(":")[4])
        may = readable(role_policy())
    except Failed as e:
        raise Refused(str(e))
    off = []
    for k, td in run.items():
        have = flat(json.dumps(td["containerDefinitions"]), {"tasks": now[k]["desiredCount"], "cpu": td["cpu"], "memory": td["memory"], "volumes": sorted(v["name"] for v in td.get("volumes") or [])})
        for n in sorted(set(have) | set(file[k])):
            a, b = have.get(n), file[k].get(n)
            if a == b:
                continue
            if n == "setting KEEPER_KEYS" and a and b and set(a.split(",")) <= set(b.split(",")):
                say(f"{S.family(k)}: the file lets the outsider watch {len(set(b.split(',')) - set(a.split(',')))} keys more; that waits for the apply")  # S.with_waiting
                continue
            if n.removeprefix("setting ") in FILES and isinstance(a, bytes) and isinstance(b, bytes) and only_hashes(a, b):
                say(f"{S.family(k)}: the file names other hashes of programs ({n.removeprefix('setting ')}); nothing that runs reads them, and its next image brings them")
                continue
            off.append(f"{S.family(k)}, {n}: runs {show(a)}, the file says {show(b)}")
    want = {v for n, v in file[None].items() if n.startswith("secret ")}
    if set(may) != want:
        off.append("the main task's start role may read other parameters: " + ", ".join(sorted(x.rsplit("/", 1)[-1] for x in set(may) ^ want)))
    if off:
        raise Refused("devnet.tfvars is NOT what runs. No apply; correct the file by a pull request:\n  " + "\n  ".join(off))
    say("GOOD: devnet.tfvars is what runs (both seats and the main task)")


def show(v):
    return "nothing" if v is None else "another text" if isinstance(v, bytes) else re.sub(r"\d{12}", "<account>", str(v)[-120:])


def robot_image(digest):
    if not S.DIGEST.fullmatch(digest):
        raise Refused("give the image digest: sha256:<64 hex>")
    held = labels(digest)
    more = subprocess.run([sys.executable, "-c", "import base64,gzip,sys;print(base64.b64encode(gzip.compress(open(sys.argv[1],'rb').read(),9,mtime=0)).decode())", str(ROOT / MORE)], capture_output=True, text=True, check=True).stdout.strip()
    touched = False
    for k, n in SEAT_IDX.items():
        td = definition(service(k)["taskDefinition"])
        e = env_of(td)
        if e.get("ORDERS") == "live":
            raise (Failed if touched else Refused)(f"seat {k}'s order server signs: a new image for it is another step")
        if service(k)["desiredCount"] != 1:
            raise (Failed if touched else Refused)(f"seat {k} is down: `start` or `robot-back {k}` first")
        if e.get("LIVE") == "on":
            try:
                others_post(n)
            except Refused as x:
                raise (Failed if touched else Refused)(str(x))
        arn = changed(td, image=S.IMAGE + digest, env={**new_hashes(td), "MANIFEST_MORE_GZ_B64": more})
        if arn == td["taskDefinitionArn"]:
            say(f"seat {k} runs it already")
            continue
        remember(k, td["taskDefinitionArn"])
        touched = True
        deploy(k, arn, 1)
        S.check(k, [S.start_line(k), rf"sup: robot idx={n} "], {"image": S.IMAGE + digest})
        if e.get("LIVE") == "on":  # the next seat waits for this one
            S.wait_for(f"robot {n} posts again", lambda: posting(n), 5)
    say(f"DONE robot-image: robot {held.get('perc.price.sha', '?')[:8]}. In 15 minutes: {sys.argv[0]} robot-check a")


def robot_live(k):
    n = SEAT_IDX[k]
    if QUIET.exists():
        raise Refused("lanes/QUIET exists: not now")
    s = service(k)
    td = definition(s["taskDefinition"])
    if env_of(td).get("LIVE") == "on":
        ok, seen = posting(n)
        if ok and not pids(label(n)):
            return say(f"seat {k}'s robot signs already: {seen}")
        raise Refused(f"seat {k} is set to sign ({seen}; the Mac's robot {'RUNS' if pids(label(n)) else 'is off'}): robot-back {k} first")
    if feed_lists() != str(RUN / "user-feeds-0.json"):
        raise Refused("the Mac's feed still wants two of three lists: `feed one` first")
    same_robot(k)
    ready(k)
    others_post(n)
    arn = changed(td, env={"LIVE": "on"})  # ready before the Mac's robot stops
    remember(k, td["taskDefinitionArn"])
    began = time.time()
    try:
        mac_away(n)
        deploy(k, arn, 1)
        S.check(k, [S.start_line(k, "live"), r"PFP LAND "], {"env": {"LIVE": "on"}})
        S.wait_for(f"robot {n} posts from AWS", lambda: posting(n), 4)
    except (Failed, KeyboardInterrupt) as e:
        say(f"NOT GOOD: {e}\nback to the Mac")
        robot_back(k)
        raise Failed(f"seat {k}'s robot did not take over; the Mac's robot {n} posts again")
    say(f"DONE robot-live {k}: key {n} posts from AWS, checked {time.time() - began:.0f} s after the Mac's robot was stopped. Way back: {sys.argv[0]} robot-back {k}")


def robot_back(k):
    n = SEAT_IDX[k]
    s = service(k)
    td = definition(s["taskDefinition"])
    dry = changed(td, env={"LIVE": "off"})  # also for a seat that is down after `stop`
    if signs(k, "LIVE", "on"):
        # stopped first. Then the dry settings while it is stopped
        S.ecs("update-service", "--cluster", S.CLUSTER, "--service", S.family(k), "--desired-count", "0")
        S.wait_stopped(k)
        deploy(k, dry, 0)
        if signs(k, "LIVE", "on"):
            raise Failed(f"seat {k} can still sign: the Mac's robot {n} is NOT started")
    elif dry != td["taskDefinitionArn"]:
        deploy(k, dry, 0)  # the dry settings first, then the Mac's robot
    mac_again(n)
    if service(k)["desiredCount"] != 1 or service(k)["taskDefinition"] != dry:
        deploy(k, dry, 1)
    say(f"DONE robot-back {k}: key {n} posts from the Mac, seat {k} is dry")


# ---- the order servers -----------------------------------------------------------------------------------------------------------------------
SERVERS = "db2877d567a07184696929c1bbbd5250199a4718"  # percolator-lean: the servers and the relay of the image (ORDERS_SHA in images.yml)
WITH_THEM = ("orders-server-35.mjs", "orders-server-slim.mjs", "orders-server-slim2.mjs")  # the Mac's files that sign together with them (the first two: lane orders-slim-1230, its mixed rows; slim2 is SERVERS itself, built for the Mac)
PEERS = os.environ.get("ECS_PEERS", ",".join(f"wss://devnet-price-{n + 1}.{S.ZONE}" for n in range(3)))


def seat_of(n):
    return next((k for k, i in SEAT_IDX.items() if i == n), None)


def trades(n, least=1, sees=1, by_name=False):
    """does order server n + 1 work, wherever it is: its place in the set, so many markets with a fresh price, a line to the chain, and others that it hears. by_name: as everybody sees it, also when it is the Mac's"""
    aws = seat_of(n) and signs(seat_of(n), "ORDERS", "live")
    try:
        x = S.get_json(S.PUBLIC.format(n=n + 1) if aws or by_name else S.MAC.format(port=24851 + n))
        m = x["markets"]
        fresh = sum(1 for y in m if y.get("priceAgeMs") is not None and y["priceAgeMs"] < 20_000)
        ok = x["idx"] == n and x["peers"] >= sees and x.get("ws") != "down" and fresh >= least
        return ok, f"{'AWS' if aws else 'Mac'}: {len(m)} markets, {fresh} with a fresh price, hears {x['peers']} of 2, line {x.get('ws')}"
    except Exception as e:  # noqa: BLE001 - any failure is "does not work"
        return False, f"{'AWS' if aws else 'Mac'}: no answer ({type(e).__name__})"


def markets_of(n):
    try:
        return len(S.get_json(S.MAC.format(port=24851 + n))["markets"])
    except Exception:  # noqa: BLE001
        return 0


def server_ready(k):
    """why this seat's server may not take over now (Refused). It says one line in 5 minutes"""
    seen = [m for l in lines(k, 7) or [] if (m := re.search(r"sup: price server slot=\d+ peers=\d+ markets=(\d+) fresh=(\d+) websocket=(\S+)", l))]
    if not seen:
        raise Refused(f"seat {k} has not said yet how its order server is: within 5 minutes of its start")
    have, fresh, line = int(seen[-1][1]), int(seen[-1][2]), seen[-1][3]
    want = markets_of(SEAT_IDX[k])
    if not want or have < want or fresh < 0.95 * have or line != "paid":
        raise Refused(f"seat {k}'s order server has {have} markets, {fresh} with a fresh price, line {line}; the Mac's server {SEAT_IDX[k] + 1} has {want}")


def same_servers(k):
    td = definition(service(k)["taskDefinition"])
    if labels(td["containerDefinitions"][0]["image"].rsplit("@", 1)[1]).get("perc.orders.sha") != SERVERS:
        raise Refused(f"seat {k}'s image has other order servers than {SERVERS[:8]}: robot-image first")
    if "TUNNEL_TOKEN" not in secrets_of(td) or env_of(td).get("ORDERS_PEERS") != PEERS:
        raise Refused(f"seat {k} has no tunnel, or its servers are not {PEERS}")
    for i in range(3):
        f = S.HOME / f"leanmig/lanes/live-test-1225/svc/run/orders-bundle.{i}"
        if pids(server(i)) and (not f.exists() or f.read_text().strip() not in WITH_THEM):
            raise Refused(f"the Mac's order server {i + 1} runs {f.read_text().strip() if f.exists() else '?'}: it signs nothing together with the seat's")


def others_trade(n):
    for i in range(3):
        if i != n:
            ok, seen = trades(i)
            if not ok:
                raise Refused(f"order server {i + 1} does not trade ({seen}): first bring it back, then take server {n + 1} away")


def mac_servers(moved):
    """the Mac's servers but for those in `moved` run and find the others where they are; one at a time, and the next only when the last one trades again"""
    for i in (i for i in range(3) if i not in moved):
        had = max(1, markets_of(i))
        if not S.answers(i):
            S.mac_start(server(i), i)
        S.mac_peers(i, bool(moved))
        S.wait_for(f"the Mac's order server {i + 1} trades", lambda: trades(i, least=0.95 * had), 6)


def server_away(n):
    was = pids(server(n))
    S.mac_is({n})  # stops the watch of the three servers, and server n
    S.wait_for(f"the Mac's order server {n + 1} is gone", lambda: (not (left := [p for p in was | pids(server(n)) if alive(p)]), f"processes left: {left or 'none'}"), 1)


def servers_live(k):
    n = SEAT_IDX[k]
    if QUIET.exists():
        raise Refused("lanes/QUIET exists: not now")
    td = definition(service(k)["taskDefinition"])
    e = env_of(td)
    if e.get("ORDERS") == "live":
        ok, seen = trades(n)
        if ok and not pids(server(n)):
            return say(f"seat {k}'s order server signs already: {seen}")
        raise Refused(f"seat {k}'s order server is set to sign ({seen}; the Mac's {'RUNS' if pids(server(n)) else 'is off'}): servers-back {k} first")
    if e.get("LIVE") != "on" or service(k)["desiredCount"] != 1:
        raise Refused(f"the robot first: robot-live {k}")
    same_servers(k)
    server_ready(k)
    others_trade(n)
    others_post(n)  # the seat starts anew: its robot is away for that time
    try:
        S.tunnel_id(k, False), S.tunnel_id(k, True)
    except (OSError, ValueError, KeyError) as x:
        raise Refused(f"the two tunnels of devnet-price-{n + 1} can not be read here ({type(x).__name__}): no name could be moved")
    arn = changed(td, env={"ORDERS": "live"})
    remember(k, td["taskDefinitionArn"])
    began = time.time()
    try:
        mac_servers({n} | S.signing_on_aws())  # these find server n + 1 by its public name from now on
        gone = time.time()
        server_away(n)
        deploy(k, arn, 1)
        S.dns(k, back=False)  # by hand if it failed: the check waits for it
        S.wait_for(f"devnet-price-{n + 1} on AWS trades with both others", lambda: trades(n, sees=2), 10)
        for i in (i for i in range(3) if i != n):
            S.wait_for(f"order server {i + 1} hears both others", lambda: trades(i, sees=2), 3)
        S.wait_for(f"robot {n} posts again", lambda: posting(n), 4)
    except (Failed, KeyboardInterrupt) as x:
        say(f"NOT GOOD: {x}\nback to the Mac")
        servers_back(k)
        raise Failed(f"seat {k}'s order server did not take over; the Mac's order server {n + 1} trades again")
    say(f"DONE servers-live {k}: order server {n + 1} signs on AWS, {time.time() - gone:.0f} s with two servers, {time.time() - began:.0f} s in all. Now one test order. Way back: {sys.argv[0]} servers-back {k}")


def servers_back(k):
    n = SEAT_IDX[k]
    td = definition(service(k)["taskDefinition"])
    dry, again = changed(td, env={"ORDERS": "dry"}), False  # LIVE stays: the robot is not in this step
    if signs(k, "ORDERS", "live"):
        S.ecs("update-service", "--cluster", S.CLUSTER, "--service", S.family(k), "--desired-count", "0")
        S.wait_stopped(k)
        deploy(k, dry, 0)  # the dry settings while it is stopped
        if signs(k, "ORDERS", "live"):
            raise Failed(f"seat {k} can still sign orders: the Mac's order server {n + 1} is NOT started")
        again = True
    elif dry != td["taskDefinitionArn"]:
        deploy(k, dry, 0)
    try:
        if not S.answers(n):
            S.mac_start(server(n), n)
        S.dns(k, back=True)  # before the dry seat runs: a page that came to it in between would stay with a server that fills nothing
    finally:  # the robot again, whatever became of the server; the last lines wait for it
        if again:
            S.ecs("update-service", "--cluster", S.CLUSTER, "--service", S.family(k), "--desired-count", "1")
    # the next lines restart the Mac's other servers, one at a time: first this one has to trade by its public name
    S.wait_for(f"devnet-price-{n + 1} trades on the Mac", lambda: trades(n, least=max(1, 0.95 * markets_of(n)), by_name=True), 10)
    moved = S.signing_on_aws()
    mac_servers(moved)
    S.mac_is(moved)  # the watch of the three servers runs again when all three are here
    if service(k)["desiredCount"] != 1 or service(k)["taskDefinition"] != dry or service(k)["runningCount"] != 1:
        deploy(k, dry, 1)
    S.wait_for(f"devnet-price-{n + 1} is the Mac's again", lambda: trades(n, by_name=True), 5)
    say(f"DONE servers-back {k}: order server {n + 1} is the Mac's, seat {k}'s is dry")


def seat_size(k, cpu):
    """256 (0.25 vCPU) or 512: what one order costs a seat is in aws/RUNBOOK-ecs.md. 512 costs about 7 USD a month more for each seat"""
    if cpu not in ("256", "512"):
        raise Refused("seat-size a|b 256|512")
    n, s = SEAT_IDX[k], service(k)
    td = definition(s["taskDefinition"])
    e, arn = env_of(td), td["taskDefinitionArn"]
    if td.get("memory") != "2048" or s["desiredCount"] != 1:
        raise Refused(f"seat {k} is down, or has not 2048 MB")
    if td["cpu"] == cpu:
        return say(f"seat {k} has {cpu} already")
    if e.get("LIVE") == "on":
        others_post(n)
    if e.get("ORDERS") == "live":
        others_trade(n)

    def works():
        if e.get("LIVE") == "on":
            S.wait_for(f"robot {n} posts again", lambda: posting(n), 5)
        if e.get("ORDERS") == "live":
            S.wait_for(f"order server {n + 1} trades again", lambda: trades(n, sees=2), 8)
    remember(k, arn)
    try:
        deploy(k, changed(td, cpu=cpu), 1)
        works()
    except (Failed, KeyboardInterrupt) as x:
        say(f"NOT GOOD: {x}\nthe size of before")
        deploy(k, arn, 1)
        works()
        raise Failed(f"seat {k} has {td['cpu']} as before")
    say(f"DONE seat-size {k} {cpu}. Way back: {sys.argv[0]} seat-size {k} {td['cpu']}")


# ---- the main keeper: a second helper, in the main task (infra#69) ----------------------------------------------------------------------------
HELPER = {"HELPER": "on", "HELPER_NODES": "https://api.devnet.solana.com", "HELPER_RPC_PER_MIN": "120"}
ROLE, POLICY = f"{S.CLUSTER}-one-exec", "own-parameters-and-logs"


def main_task():
    """the main task's definition, the task being up"""
    s = service(None)
    if s["desiredCount"] != 1:
        raise Refused("the main task is down")
    return definition(s["taskDefinition"])


UNREAD = (ValueError, KeyError)  # AWS answered, and the answer was cut or holds something else


def told(e):
    return f"an answer that can not be read ({type(e).__name__}: {e})" if isinstance(e, UNREAD) else str(e)


def main_works(arn, need, expect):
    """the looks behind each DONE of a main-task step, the same ones for a step that is typed again: ECS calls the task good, and its log says what `need` asks for"""
    settles(None, arn, 1)
    S.check(None, S.INDEXER_UP + need, expect)


def main_deploy(td, need, **what):
    was = td["taskDefinitionArn"]
    expect = {"image": what.get("image") or td["containerDefinitions"][0]["image"], "env": {n: v for n, v in (what.get("env") or {}).items() if v is not None}}
    arn = changed(td, first=lambda: remember("main", was), **what)  # the journal has the step before anything is changed: indexer-back goes by its last indexer-new row
    if arn == was:
        try:
            main_works(arn, need, expect)  # a step that was cut off may have asked for it only now
        except (Failed, *UNREAD) as e:
            raise Failed(f"{told(e)}\nThe main task had these settings already and nothing was changed now, but it is not seen to work with them. `look` says what it runs; then this step again, or its way back")
        return say("the main task is so already")
    try:
        deploy(None, arn, 1)
        main_works(arn, need, expect)
    except (Failed, Refused, *UNREAD) as e:
        say(f"NOT GOOD: {told(e)}\nback to {short(td['taskDefinitionArn'])}")
        try:
            deploy(None, td["taskDefinitionArn"], 1)
            S.check(None, S.INDEXER_UP, {})
        except (Failed, *UNREAD) as y:
            raise Failed(f"{told(y)}\nThe main task was to go back to {short(td['taskDefinitionArn'])}, and whether it did is not known. `look` says what it runs; then this step again, or its way back")
        raise Failed("the main task runs as before again")


def helper_arn(td):
    return secrets_of(td)["KEEPER_KEYPAIR"].rsplit("/", 1)[0] + "/helper-keypair"


def role_policy():
    return json.loads(S.run(S.AWSCLI + ["iam", "get-role-policy", "--role-name", ROLE, "--policy-name", POLICY, "--output", "json"]))["PolicyDocument"]


def readable(doc):
    rows = [x for x in doc["Statement"] if x["Action"] in ("ssm:GetParameters", ["ssm:GetParameters"]) and x["Effect"] == "Allow"]
    if len(rows) != 1:
        raise Refused(f"the policy {POLICY} of {ROLE} is not the one of main.tf")
    if isinstance(rows[0]["Resource"], str):
        rows[0]["Resource"] = [rows[0]["Resource"]]
    return rows[0]["Resource"]


def helper_allow():
    arn, doc = helper_arn(main_task()), role_policy()
    had = readable(doc)
    if arn in had:
        return say("the role may read it already")
    had.append(arn)
    had.sort()
    S.run(S.AWSCLI + ["iam", "put-role-policy", "--role-name", ROLE, "--policy-name", POLICY, "--policy-document", json.dumps(doc)])
    if arn not in readable(role_policy()):
        raise Failed("the policy does not show the new parameter")
    say(f"DONE helper-allow: {ROLE} may read helper-keypair too")


def helper_on(pubkey):
    td = main_task()
    e = env_of(td)
    if not re.fullmatch(r"[1-9A-HJ-NP-Za-km-z]{32,44}", pubkey):
        raise Refused("give the helper's PUBLIC address")
    if e.get("HELPER") == "on" and e.get("HELPER_PUBKEY") != pubkey:
        raise Refused("another helper is there: helper-back first")
    if e.get("HELPER_LIVE") == "on":
        return say("the helper is set to sign already: helper-live again looks whether it does")
    taken = set(re.split(r"[,=]", ",".join(v for n, v in e.items() if n.endswith(("KEYS", "PUBKEY", "PUBKEYS")) and n != "HELPER_PUBKEY")))
    if pubkey in taken and e.get("HELPER") != "on":
        raise Refused("another process signs with that key, or it is on the list of keys that never go to AWS: make a new one")
    if e.get("KEEPER") != "saver" or "SAVER_RPC_URL" not in secrets_of(td):
        raise Refused("the main task has no saver with a paid node: the helper would see nothing")
    arn = helper_arn(td)
    name = arn.split(":parameter", 1)[1]
    if name not in json.loads(S.run(S.AWSCLI + ["ssm", "describe-parameters", "--region", S.REGION, "--parameter-filters", f"Key=Name,Values={name}", "--query", "Parameters[].Name", "--output", "json"]) or "[]"):
        raise Refused(f"there is no parameter {name}: with its setting the whole task would not start, the indexer neither")
    if arn not in readable(role_policy()):
        raise Refused("the start role may not read the helper's key: helper-allow first")
    keys = ",".join([x for x in e.get("KEEPER_KEYS", "").split(",") if x and x != pubkey] + [pubkey])
    main_deploy(td, [r'"keeper":"helper","mode":"dry",[^\n]*"markets":[1-9]'], env={**HELPER, "HELPER_LIVE": "off", "HELPER_PUBKEY": pubkey, "KEEPER_KEYS": keys}, secrets={"HELPER_KEYPAIR": arn})
    say("DONE helper-on: dry, and it sees markets. Leave it 30 minutes, then helper-live")


def helper_live():
    td = main_task()
    if env_of(td).get("HELPER") != "on":
        raise Refused("there is no helper yet: helper-on first")
    if env_of(td).get("LIVE") != "on":
        raise Refused("no keeper of the main task signs")
    main_deploy(td, [r'"keeper":"helper","mode":"live"'], env={"HELPER_LIVE": "on"})
    say("DONE helper-live. The Mac's helper goes on beside it: two do no harm, each with its own key")


def helper_back():
    td = main_task()
    e = env_of(td)
    keys = ",".join(x for x in e.get("KEEPER_KEYS", "").split(",") if x != e.get("HELPER_PUBKEY"))
    main_deploy(td, [], env={**dict.fromkeys([*HELPER, "HELPER_LIVE", "HELPER_PUBKEY"]), "KEEPER_KEYS": keys}, secrets={"HELPER_KEYPAIR": None})
    say("DONE helper-back: no helper on AWS")


def main_image(digest):
    if not S.DIGEST.fullmatch(digest):
        raise Refused("give the image digest: sha256:<64 hex>")
    td = main_task()
    old, new = (labels(x) for x in (td["containerDefinitions"][0]["image"].rsplit("@", 1)[1], digest))
    if not new.get("perc.indexer.sha") or new["perc.indexer.sha"] != old.get("perc.indexer.sha"):
        raise Refused("the image has another indexer: that needs its own copy of the database (indexer-new)")
    main_deploy(td, [], image=S.IMAGE + digest, env=new_hashes(td))
    say("DONE main-image")


# ---- another indexer: its image and its copy of the database, never one without the other -----------------------------------------------------
COPY_IN = re.compile(r"lean-(?:rewrite|[0-9a-f]{8})\.sqlite")  # the copy's name in the settings of the database copy


def copy_of(td):
    """-> (the unpacked settings of the database copy, the name of the one copy that they name)"""
    try:
        text = gzip.decompress(base64.b64decode(env_of(td)["LITESTREAM_GZ_B64"])).decode()
    except (KeyError, ValueError, OSError, EOFError):
        raise Refused(f"{short(td['taskDefinitionArn'])} carries no readable settings of the database copy")
    names = COPY_IN.findall(text)
    if len(names) != 1:
        raise Refused(f"the settings of the database copy of {short(td['taskDefinitionArn'])} name {len(names)} copies, not one")
    return text, names[0]


def with_copy(td, copy):
    """the setting with that copy's name and nothing else changed: tofu makes the same text of a devnet.tfvars that names it (file-check)"""
    text, now = copy_of(td)
    return base64.b64encode(gzip.compress(text.replace(now, copy).encode(), 9, mtime=0)).decode()


def indexer_new(digest, copy):
    if not S.DIGEST.fullmatch(digest) or not S.COPY.fullmatch(copy):
        raise Refused("indexer-new sha256:<64 hex> lean-<8 hex of the indexer head>.sqlite")
    S.of_that_indexer(digest, copy)
    td = main_task()
    now = copy_of(td)[1]
    if (td["containerDefinitions"][0]["image"], now) == (S.IMAGE + digest, copy):
        main_deploy(td, [])
        mine = [r["step"][1:3] for r in indexer_steps()][-1:] == [[digest, copy]]
        return say(f"DONE indexer-new: {copy}, and it was so already. Way back: " + (f"{sys.argv[0]} indexer-back" if mine else f"this checkout's journal does not end with it: {ELSEWHERE}"))
    S.seeded(copy)  # on an empty name the indexer would start with no history
    main_deploy(td, [], image=S.IMAGE + digest, env={**new_hashes(td), "LITESTREAM_GZ_B64": with_copy(td, copy)})
    say(f"DONE indexer-new: {copy}; {now} stays as it was. Way back: {sys.argv[0]} indexer-back. Now devnet.tfvars by a pull request: image and indexer_copy")


def indexer_steps():
    """this checkout's own indexer-new steps, oldest first: a row each, written before the step changed anything"""
    f = ROOT / "aws/devnet/.ecs-journal.jsonl"
    return [r for r in map(json.loads, f.read_text().splitlines() if f.exists() else []) if r["step"][:1] == ["indexer-new"]]


ELSEWHERE = 'indexer-back in the checkout that did it, or RUNBOOK-ecs.md, "Another indexer"'


def indexer_back():
    """undoes the last indexer-new of this checkout, and only that: when the main task runs exactly the image and the copy that this step brought, it goes to the image
    and the copy of before it. In every other state nothing is changed. What was set since (a helper, a key) stays"""
    pair = lambda x: [x["containerDefinitions"][0]["image"].removeprefix(S.IMAGE), copy_of(x)[1]]
    rows, td = indexer_steps(), main_task()
    now = pair(td)
    if not rows:
        raise Refused(f"this checkout has no record of an indexer-new, and the main task runs {' with '.join(now)}. To undo a step: {ELSEWHERE}. Look: {sys.argv[0]} look")
    new, was = rows[-1]["step"][1:3], pair(definition(rows[-1]["before"]))
    if now != new:
        before = next((p for x in reversed(rows) if (p := pair(definition(x["before"])))[1] != now[1]), None)  # what ran before the copy in use came
        lead = f"{sys.argv[0]} indexer-new {' '.join(before)}" if before else 'RUNBOOK-ecs.md, "Another indexer"'
        if now == was:
            main_deploy(td, [])  # changes nothing, and looks: a step that was cut off may have asked for it only now
            on = "It is back already: this is what ran before that step, ECS calls it good and its log shows the indexer"
            if now[1] == new[1]:  # two images with one copy
                on += f". {now[1]} came by an earlier step: only if the copy of before it is wanted: {lead}"
            elif before:
                on += f". Only if what ran before the copy in use first came is wanted: {lead}"
        else:
            if now[1] == new[1]:
                on = f"It reads the copy that this step named, with another image. To the image and copy of before that copy came, and with them the savers of then: {lead}"
            elif now[1] == was[1]:
                on = "It reads the copy of before that step already, with another image: there is nothing to undo"
            else:
                on = f"Something else changed it since (another checkout, or by hand): {ELSEWHERE}"
            on += ". If a step was cut off just now, ECS may still change that: look again in 5 minutes"
        raise Refused(f"the last indexer-new of this checkout was to {' with '.join(new)}, and the main task runs {' with '.join(now)}. {on}. Look: {sys.argv[0]} look")
    image, copy = was
    main_deploy(td, [], image=S.IMAGE + image, env={"LITESTREAM_GZ_B64": with_copy(td, copy)})
    say(f"DONE indexer-back: {image} with {copy}, as before the last indexer-new" + (" (the copy is the same: that step had brought only another image)" if copy == new[1] else ". It reads on from where it stopped")
        + ". Now devnet.tfvars by a pull request: image and indexer_copy")


def stop():
    """both seats down at once, whatever they do: nothing of them signs any more. The Mac's jobs are not touched"""
    for k in SEAT_IDX:
        S.ecs("update-service", "--cluster", S.CLUSTER, "--service", S.family(k), "--desired-count", "0")
    for k in SEAT_IDX:
        S.wait_stopped(k)
    say(f"DONE stop: both seats are down. Again as they were: {sys.argv[0]} start")


def start():
    for k, n in SEAT_IDX.items():  # all looked at before the first one starts
        if env_of(definition(service(k)["taskDefinition"])).get("LIVE") == "on" and pids(label(n)):
            raise Refused(f"the Mac's robot {n} runs: first robot-back {k}")
        if env_of(definition(service(k)["taskDefinition"])).get("ORDERS") == "live" and pids(server(n)):
            raise Refused(f"the Mac's order server {n + 1} runs: first servers-back {k}")
    for k in SEAT_IDX:
        deploy(k, service(k)["taskDefinition"], 1)
    say("DONE start: both seats as they were")


def remember(k, arn):
    """the definitions of before are kept here"""
    f = ROOT / "aws/devnet/.ecs-journal.jsonl"
    with open(f, "a") as out:
        out.write(json.dumps({"at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), "seat": k, "before": arn, "step": sys.argv[1:]}) + "\n")


def main(argv):
    if not argv or argv[0] in ("-h", "--help"):
        print(__doc__)
        return 2
    name, args = argv[0], argv[1:]
    lock = open(ROOT / S.LOCK, "w")
    try:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError:
            raise Refused("another step is running from this checkout")
        try:
            S.login()
        except Failed as e:
            raise Refused(str(e))
        if name in ("robot-check", "robot-live", "robot-back", "servers-live", "servers-back") and (len(args) != 1 or args[0] not in SEAT_IDX):
            raise Refused("name the seat: a or b")
        if name == "look":
            look()
        elif name == "file-check":
            file_check()
        elif name == "robot-image":
            robot_image(args[0] if args else "")
        elif name == "robot-check":
            same_robot(args[0])
            r = ready(args[0])
            others_post(SEAT_IDX[args[0]])
            say(f"GOOD: seat {args[0]}'s robot may take over: {len(r['held'])} places as on the Mac, {r['good']} good looks, the two others post")
        elif name == "feed":
            feed(args[0] if args else "")
        elif name == "main-image":
            main_image(args[0] if args else "")
        elif name == "indexer-new":
            if len(args) != 2:
                raise Refused("indexer-new sha256:<64 hex> lean-<8 hex>.sqlite")
            indexer_new(*args)
        elif name == "indexer-back":
            indexer_back()
        elif name == "helper-allow":
            helper_allow()
        elif name == "helper-on":
            helper_on(args[0] if args else "")
        elif name == "helper-live":
            helper_live()
        elif name == "helper-back":
            helper_back()
        elif name == "stop":
            stop()
        elif name == "start":
            start()
        elif name == "robot-live":
            robot_live(args[0])
        elif name == "robot-back":
            robot_back(args[0])
        elif name == "servers-live":
            servers_live(args[0])
        elif name == "servers-back":
            servers_back(args[0])
        elif name == "seat-size":
            if len(args) != 2 or args[0] not in SEAT_IDX:
                raise Refused("seat-size a|b 256|512")
            seat_size(*args)
        else:
            raise Refused(f"unknown step {name}")
        return 0
    except Refused as e:
        say(f"REFUSED, nothing changed: {e}")
        return 2
    except Failed as e:
        say(f"FAILED: {e}\nHow it stands: {sys.argv[0]} look")
        return 3
    except UNREAD as e:
        say(f"FAILED: {told(e)}\nWhat was asked for just before may have been done. How it stands: {sys.argv[0]} look")
        return 3


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
