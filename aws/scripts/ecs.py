#!/usr/bin/env python3
"""The move of the price robots from the Mac to the two seats on AWS, by ECS alone: a new task definition and an update of the service. For a time in
which the account's EC2 calls fail, so that no tofu plan can run (30 Dec 2026). Run by whoever holds the AWS login, on the Mac that runs the robots.

  ecs.py look                   what runs where; changes nothing
  ecs.py file-check             is devnet.tfvars what runs? Changes nothing. Needs tofu, not EC2
  ecs.py robot-image sha256:..  both seats, one after the other, to that image (robots of the Mac's version); first the one whose robot posts nothing. They stay as they are: dry, or signing
  ecs.py robot-check a|b        may this seat's robot take over? Changes nothing. Good about 15 minutes after robot-image
  ecs.py feed one|all           the Mac's orders feed reads the list of robot 0 alone (needed before a robot leaves the Mac), or of all three as before
  ecs.py robot-live a|b         the Mac's robot stops, then the seat's robot signs with that key. If it does not post, all goes back by itself
  ecs.py robot-back a|b         the seat's robot stops signing, then the Mac's starts. Works from every state
  ecs.py servers-live a|b       the Mac's order server of that key ends, then the seat's server signs with it, and its public name points to AWS. By itself back on failure
  ecs.py servers-back a|b       the seat's server stops signing, then the Mac's starts and has its name again. The seat's robot goes on. Works from every state
  ecs.py mac-server 1|2|3 [FILE]  the Mac's order server of that number starts anew, with that program file (one of WITH_THEM) or its own. By itself back to
                                the file of before on failure. While its key is a seat's nothing starts: only the file of its next start is named
  ecs.py mac-robot 0|1|2 [FOLDER]  the same for the Mac's price robot of that key; FOLDER holds its version (pusher-run.sh, HEAD): a path, or a name beside the present one. It writes the start file whole
  ecs.py seat-size a|b 256|512  that seat's share of a CPU (1024 = one); it starts anew while the others work
  ecs.py stop | start           the emergency stop of both seats, and back as they were. The Mac's own: live-test-1225/scripts/stop-all.sh
  ecs.py main-image sha256:..   the main task (saver, outsider, indexer, limit store) to that image; its indexer has to be the one of today
                                robot-image and main-image take along the program hashes of this checkout's address files
  ecs.py indexer-new sha256:.. lean-<8 hex>.sqlite   the main task to an image with ANOTHER indexer and to its own, already filled copy of the
                                database (seed-indexer.py), both in one step. The copy in use is not touched
  ecs.py indexer-back           undoes the last indexer-new of this checkout: the image and the copy of before it, both. Only while the main task runs what that step brought
  ecs.py helper-allow           the main task's start role may read the parameter helper-keypair (one line more in its one policy, nothing else)
  ecs.py helper-on PUBKEY       a helper beside the Mac's, DRY, with its own new key (parameter helper-keypair)
  ecs.py helper-live            that helper signs
  ecs.py helper-back            no helper on AWS, from every state
                                main-image, the indexer steps and each helper step start the main task anew: about 5 minutes without its indexer and limit store

A seat that starts anew takes its robot and its order server away for that time, a server of the Mac itself. What works goes only while both others of its
kind work; what does not work is missed by nobody and may go at once. Where another step has to come first, the last line says NEXT: do that one, then the
first one again. If NEXT leads back to a step that was refused already: that step with the word `anyway` at its end (robot-back, servers-back, mac-server, mac-robot);
nothing is filled for that time.
One key never signs in two places: a key moves only when the side that had it is seen stopped. ECS starts a seat's new task after the old one is gone
(maximumPercent 100). A task that fails to start is replaced by the last good one, so the settings that a seat falls back to are the dry ones.
What was changed by ECS is not in tofu's state: aws/RUNBOOK-ecs.md, "When EC2 answers again".
Exit: 0 done. 2 refused, nothing changed. 3 something was changed and a check failed: the text says how it stands.
"""
import base64, fcntl, gzip, hashlib, json, os, pathlib, plistlib, re, subprocess, sys, tempfile, time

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


def next_step(*step):
    """the last line of a refusal or failure: the step that comes first"""
    return "\nNEXT: " + " ".join(step)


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
        raise Refused(f"{S.family(k)} may run {most} % of its tasks: two with one key could run side by side")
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


def only_programs(a, b):
    """does the address file b differ from a in nothing but what the program files are (their hash and length), and in programs more?"""
    def parts(x):
        x = json.loads(x)
        return {n: {i: v for i, v in p.items() if i not in ("sha256", "len")} for n, p in x.pop("programs").items()}, x
    try:
        (had, rest), (has, other) = parts(a), parts(b)
        return a != b and rest == other and all(has.get(n) == p for n, p in had.items())
    except (ValueError, KeyError, TypeError, AttributeError):
        return False


def new_hashes(td):
    """the address files of this checkout for a task that starts anyway: after a program update their hashes are others, and there may be a program more. Another address is no matter of this step"""
    out = {}
    for n, f in FILES.items():
        if env_of(td).get(n):
            text = (ROOT / f).read_bytes()
            if only_programs(gzip.decompress(base64.b64decode(env_of(td)[n])), text):
                out[n] = base64.b64encode(gzip.compress(text, 9, mtime=0)).decode()
    return out


def deploy(k, arn, count, minutes=12):
    """the service on that definition with so many tasks, and settled; ECS going back to another one is a failure at once"""
    n, e = SEAT_IDX.get(k), env_of(definition(arn)) if count and k in SEAT_IDX else {}
    for job, signing, back in ((label, e.get("LIVE") == "on", "robot-back"), (server, e.get("ORDERS") == "live", "servers-back")):
        if signing and pids(job(n)):
            raise Failed(f"seat {k} is NOT started: it would sign with the key of the Mac's {job(n)}, which is loaded.{next_step(back, k)}")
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


def holds(k, name, value):
    """is the seat the one for this key: it signs with it, or it is down (a step that was killed, `stop`) and its settings would sign as soon as it is started again"""
    return signs(k, name, value) or env_of(definition(service(k)["taskDefinition"])).get(name) == value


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
def aws_robot(k, minutes=6):
    """the last two lines a minute that the seat says of its robot (stack.mjs, robotLine)"""
    out = []
    for l in lines(k, minutes) or []:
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


LANDS = float(os.environ.get("ECS_LANDS", "60"))  # seconds in which a robot of the Mac lands a post: robot 0 has landed one every 10 s since 30 Dec, and once none for over 30 s
LANDED = {}  # key: its count of landed posts, since when it stands so, when it was last read, and whether it was seen to grow to this


def posting(n, minutes=3):
    """does the robot of key n post, wherever it is? Two counts of its landed posts with time between: on AWS the last two lines of its log, one a minute and none older than `minutes`, on the Mac this look and the ones
    before it. So a robot of the Mac is never good at the first look: `posts` waits for the next. -> (yes, what is seen)"""
    k = next((s for s, i in SEAT_IDX.items() if i == n), None)
    if k and signs(k, "LIVE", "on"):
        r = aws_robot(k, minutes)
        ok = len(r) == 2 and r[1]["mode"] == "live" and r[1]["age"] < 60 and r[1]["landed"] > r[0]["landed"]
        return ok, f"AWS seat {k}: " + (f"{r[-1]['mode']}, {r[-1]['landed']} posts landed, {r[-1]['places']} places" if r else "says nothing of its robot yet")
    r, now = mac_robot(n), time.time()
    if not r:
        return False, "Mac: no health file"
    count, since, read, grew = LANDED.get(n, (None, now, 0, False))
    if r["landed"] != count:
        since, grew = now, count is not None and r["landed"] > count and now - read < LANDS
    LANDED[n] = (r["landed"], since, now, grew)
    ok = r["age"] < 40 and r["live"] and grew and now - since < LANDS and bool(pids(label(n)))
    return ok, f"Mac: {r['landed']} posts landed{'' if ok else f', none more in {now - since:.0f} s'}, last word {r['age']:.0f} s ago, {len(r['held'])} places, {r['sol']:.2f} SOL"


def may_yet(n):
    """after a look that was not good: is it only too early to say? A seat that has just started (fewer than 5 looks at the markets, one a minute), or a robot of the Mac
    that runs and was not watched for long enough"""
    k = seat_of(n)
    if k and signs(k, "LIVE", "on"):
        r = aws_robot(k)
        return not r or r[-1]["good"] < 5
    r = mac_robot(n)
    return bool(r) and r["age"] < 40 and r["live"] and time.time() - LANDED.get(n, (0, time.time()))[1] < LANDS and bool(pids(label(n)))


def posts(n):
    """posting, with the time that a robot of the Mac needs to land one more"""
    while not (x := posting(n))[0] and not (seat_of(n) and signs(seat_of(n), "LIVE", "on")) and may_yet(n):
        time.sleep(2 * S.WAIT)
    return x


def all_post(robots):
    """do these robots post, all asked in one pass? As long as it is only too early to say of one of them, all are asked again. -> (the sick ones and what is seen, was there a wait)"""
    for left in range(60, -1, -1):
        seen = {i: posting(i) for i in robots}
        bad = {i: x for i, (ok, x) in seen.items() if not ok}
        early = [i for i in bad if may_yet(i)]
        if not bad or not left or len(early) < len(bad):
            return {i: x for i, x in bad.items() if i not in early} or bad, left < 60
        if left == 60 and any(seat_of(i) and signs(seat_of(i), "LIVE", "on") for i in early):
            say(f"robot {' and '.join(map(str, early))} is only starting ({bad[early[0]]}): waiting, up to 5 minutes")
        time.sleep(5 * S.WAIT)


def settled(n):
    """as posting, but one of which it is too early to say is waited for: a seat needs 2 to 4 minutes"""
    bad, _ = all_post([n])
    return not bad, bad.get(n, "posts")


def others_post(n):
    """Refused if one of the others does not post. -> was there a wait"""
    bad, waited = all_post([i for i in range(3) if i != n])
    for i, seen in bad.items():
        k = seat_of(i)
        first = f"The Mac's robot can take its place.{next_step('robot-back', k)}" if k and holds(k, "LIVE", "on") else f"It is the Mac's.{next_step('mac-robot', str(i))}"
        raise Refused(f"robot {i} does not post ({seen}): with robot {n} away there would be one price of three, and no market has a price. {first}")
    return waited


def others(n, robot, orders):
    """Refused if what stays is not enough without the robot, the order server of key n, or both. Whoever had to be waited for: then all are asked again, so that no answer is
    older than one pass without a wait"""
    for _ in range(5):
        if not ((robot and others_post(n)) | (orders and others_trade(n))):
            return
    raise Refused("the others come and go: each time all were asked, one of them had to be waited for. Look, then this step again")


def works(probe):
    """three looks: one lost answer makes nothing sick"""
    for left in (2, 1, 0):
        if probe()[0]:
            return True
        if left:
            time.sleep(5 * S.WAIT)
    return False


def may_go(k, ask=True):
    """seat k is about to start anew. Refused if what works on it would leave fewer than two of its kind. -> did its robot post, did its order server trade"""
    n = SEAT_IDX[k]
    robot = signs(k, "LIVE", "on") and works(lambda: posting(n, 6))  # on AWS, so each look has two counts. A log that is only late does not make it one that may go unasked
    orders = signs(k, "ORDERS", "live") and works(lambda: trades(n))
    if ask:
        others(n, robot, orders)
    return robot, orders


def still(k):
    """may_go, right before the act and after something was done already"""
    try:
        return may_go(k)
    except Refused as x:
        raise Failed(str(x))


def undo(back, k, x):
    """the way back that a step takes by itself. It asks as any step does: what came up meanwhile on AWS may be one of the last two that work"""
    say(f"NOT GOOD: {x or 'interrupted'}\nback to the Mac")
    try:
        back(k)
    except Refused as y:
        raise Failed(f"{x or 'interrupted'}\nSeat {k} stays as it is now, for it works: {y}")


def server_again(k):
    """the seat's order server after a start of the seat that was about something else"""
    n = SEAT_IDX[k]
    try:
        S.wait_for(f"order server {n + 1} trades again", takes(n), 8)
    except Failed as x:
        raise Failed(f"{x}\nIt traded before seat {k} started anew.{next_step('servers-back', k)}")


def mac_away(n):
    """the Mac's robot is stopped, stays stopped after a restart of the Mac, and none of its processes is left"""
    was = pids(label(n))
    S.mac_stop(label(n))
    S.wait_for(f"the Mac's robot {n} is gone", lambda: (not (left := [p for p in was | pids(label(n)) if alive(p)]), f"processes left: {left or 'none'}"), 1)


def mac_again(n):
    k = next((s for s, i in SEAT_IDX.items() if i == n), None)
    if k and holds(k, "LIVE", "on"):
        raise Failed(f"the Mac's robot {n} is NOT started: AWS can sign with its key.{next_step('robot-back', k)}")
    LANDED.pop(n, None)
    S.mac_start(label(n))
    S.wait_for(f"the Mac's robot {n} posts", lambda: posting(n), 3)


def mac_instead(n):
    """mac_again, in a step that takes the robot from AWS"""
    try:
        mac_again(n)
    except Failed as x:
        raise Failed(f"{x}\nThe Mac's robot {n} does not post yet; seat {seat_of(n)} can not sign with its key any more.{next_step('mac-robot', str(n))}")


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


def head_of(folder):
    """the commit of the robot in that folder, or nothing"""
    f = folder / "HEAD"
    return f.read_text().strip() if f.is_file() and (folder / "pusher-run.sh").is_file() else ""


def file_says(n):
    """-> (what the start file of robot n starts, the first robot's folder in it, whether or not it starts so)"""
    said = plistlib.loads((AGENTS / f"{label(n)}.plist").read_bytes())["ProgramArguments"]
    return said, pathlib.Path(next((x for x in said if x.endswith("/pusher-run.sh")), "/none/pusher-run.sh")).parent


def folder_of(n):
    """the folder whose robot launchd starts for key n. Refused if its start file is not exactly: bash, that folder's script, the key's number"""
    said, d = file_says(n)
    if said != ["/bin/bash", str(d / "pusher-run.sh"), str(n)] or not head_of(d):
        raise Refused(f"the Mac's robot {n} does not start as its start file is now ({' '.join(said)}).{next_step('mac-robot', str(n), str(d))}")
    return d


def same_robot(k):
    """the image's robot is the commit that the Mac's robot of this key runs"""
    n = SEAT_IDX[k]
    d = folder_of(n)
    want, have = head_of(d), labels(definition(service(k)["taskDefinition"])["containerDefinitions"][0]["image"].rsplit("@", 1)[1]).get("perc.price.sha", "")
    if len(want) < 8 or have[:len(want)] != want[:len(have)] or not have:
        beside = d.parent / f"robots-{have[:8]}"
        raise Refused(f"seat {k} runs robot {have[:8] or '?'}, the Mac {want[:8] or '?'}" + (next_step("mac-robot", str(n), str(beside)) if have and head_of(beside) == have else ""))


def mac_robot_step(which, folder=None, ask=True):
    """a robot of this Mac starts anew. For one that does not post, for another version, and for a start file that is not right"""
    if which not in ("0", "1", "2"):
        raise Refused("mac-robot 0|1|2 [FOLDER]")
    n = int(which)
    try:
        old = folder_of(n)
    except Refused:
        if not folder:
            raise
        old = None
    d = old if not folder else pathlib.Path(folder).absolute() if "/" in folder else file_says(n)[1].parent / folder  # a name alone: beside the present one
    if not re.fullmatch(r"[0-9a-f]{40}", head_of(d)):
        raise Refused(f"{d} holds no robot: pusher-run.sh, and HEAD with its commit")
    k = seat_of(n)
    if k and holds(k, "LIVE", "on"):
        robot_file(n, d)
        return say(f"DONE mac-robot {which}: its key is seat {k}'s, so nothing is started. When it comes back to the Mac (robot-back {k}) it starts {d.name}")
    good = posts(n)[0]
    if ask and good:
        others(n, True, False)
    try:
        mac_robot_with(n, d)
    except (Failed, KeyboardInterrupt) as x:
        if good and old and old != d:
            say(f"NOT GOOD: {x or 'interrupted'}\nback to {old.name}")
            if posts(n)[0]:  # it came up after all
                try:
                    others(n, True, False)
                except Refused as y:
                    raise Failed(f"{x or 'interrupted'}\nIt stays with {d.name}, for it works: {y}")
            mac_robot_with(n, old)
            raise Failed(f"the Mac's robot {which} did not come up with {d.name}; it runs {old.name} again and posts")
        beside = ", ".join(sorted(x.name for x in d.parent.glob("robots-*") if x != d and head_of(x))) or "none"
        raise Failed(f"{x}\nThe Mac's robot {which} does not post with {d.name}. Its log: ~/leanmig/svc/lean-devnet2/push/logs/p{n}.log. Another version: mac-robot {which} FOLDER, with one of those beside it: {beside}")
    say(f"DONE mac-robot {which}: it runs {d.name} and posts")


def robot_file(n, d):
    """the start file, whole: a tool that changes one word of a list may put it in between instead (plutil -replace, 31 Dec: both files started nothing for ten hours)"""
    f = AGENTS / f"{label(n)}.plist"
    x = plistlib.loads(f.read_bytes())
    x["ProgramArguments"] = ["/bin/bash", str(d / "pusher-run.sh"), str(n)]
    new = f.with_suffix(".plist.new")
    new.write_bytes(plistlib.dumps(x))
    os.replace(new, f)
    folder_of(n)


def mac_robot_with(n, d):
    if S.is_in(label(n)):
        mac_away(n)  # launchd reads the start file only when the job is loaded
    robot_file(n, d)
    mac_again(n)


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


FEED_OFF = f"THE MAC'S FEED IS OFF: no order is filled. Again `feed one` (or `feed all`), or by hand: launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/{FEED}.plist"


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
    """a robot that left the Mac writes its list no more; a feed that asks for two of three lists would then never serve a new token"""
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
            if holds(k, "LIVE", "on"):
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
        ok, seen = posts(n)
        say(f"key {n}: {'posts' if ok else 'DOES NOT POST'}. {seen}")
    for n in range(3):
        ok, seen = trades(n)
        name = not ok or trades(n, by_name=True)[0]
        say(f"order server {n + 1}: {'trades' if ok else 'DOES NOT TRADE'}{'' if name else ', BUT NOT BY ITS PUBLIC NAME'}. {seen}")
    for n in range(3):
        try:
            say(f"the Mac's robot {n}, running or kept: {folder_of(n).name}")
        except Refused as x:
            say(f"THE MAC'S ROBOT {n} CAN NOT START: {x}".replace("\nNEXT:", " First:"))
    try:
        s = service(None)
        td = definition(s["taskDefinition"])
        try:
            history = copy_of(td)[1]
        except Refused:
            history = "unknown"
        say(f"main task: {short(s['taskDefinition'])}, {s['runningCount']} of {s['desiredCount']} running, {td['containerDefinitions'][0]['image'][-64:][:12]}, history {history}")
    except (Failed, Refused) as x:  # the seats and the Mac are said all the same
        say(f"main task: not known ({str(x).splitlines()[0][:160]})")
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
            if n.removeprefix("setting ") in FILES and isinstance(a, bytes) and isinstance(b, bytes) and only_programs(a, b):
                say(f"{S.family(k)}: the file names other hashes of programs, or a program more ({n.removeprefix('setting ')}); nothing that runs reads them, and its next image brings them")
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
    touched, posted = False, {k: works(lambda n=n: posting(n)) for k, n in SEAT_IDX.items()}
    for k, n in sorted(SEAT_IDX.items(), key=lambda x: posted[x[0]]):  # the one that posts nothing first: the other may go only when it is back
        td = definition(service(k)["taskDefinition"])
        e = env_of(td)
        if e.get("ORDERS") == "live":
            raise (Failed if touched else Refused)(f"seat {k}'s order server signs: it comes to the Mac before its seat gets another image.{next_step('servers-back', k)}")
        if service(k)["desiredCount"] != 1:
            raise (Failed if touched else Refused)(f"seat {k} is down.{next_step('servers-back' if e.get('LIVE') == 'on' else 'robot-back', k)}")
        arn = changed(td, image=S.IMAGE + digest, env={**new_hashes(td), "MANIFEST_MORE_GZ_B64": more})
        if arn == td["taskDefinitionArn"]:
            settles(k, arn, 1)  # a step that was cut off may have asked for it only now
            say(f"seat {k} runs it already")
        else:
            try:  # also when only the address files differ: the seat starts anew
                may_go(k)
            except Refused as x:
                raise (Failed if touched else Refused)(str(x))
            remember(k, td["taskDefinitionArn"])
            touched = True
            deploy(k, arn, 1)
            S.check(k, [S.start_line(k), rf"sup: robot idx={n} "], {"image": S.IMAGE + digest})
        if e.get("LIVE") == "on":  # or the next seat is refused, or two robots are away at once
            try:
                S.wait_for(f"robot {n} posts again", lambda: posting(n), 5)
            except Failed as x:
                raise Failed(f"{x}\nWith the Mac's robot in its place this step can go on, to any image.{next_step('robot-back', k)}")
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
        raise Refused(f"seat {k} is set to sign ({seen}; the Mac's robot {'RUNS' if pids(label(n)) else 'is off'}).{next_step('robot-back', k)}")
    if feed_lists() != str(RUN / "user-feeds-0.json"):
        raise Refused(f"the Mac's feed still wants two of three lists: new tokens would reach no order server.{next_step('feed', 'one')}")
    if s["desiredCount"] != 1:
        raise Refused(f"seat {k} is down.{next_step('robot-back', k)}")
    same_robot(k)
    ready(k)
    orders = may_go(k, ask=False)[1]  # its order server is away for that time
    others(n, True, orders)
    arn = changed(td, env={"LIVE": "on"})  # ready before the Mac's robot stops
    remember(k, td["taskDefinitionArn"])
    began = time.time()
    try:
        mac_away(n)
        orders = still(k)[1]
        deploy(k, arn, 1)
        S.check(k, [S.start_line(k, "live"), r"PFP LAND "], {"env": {"LIVE": "on"}})
        S.wait_for(f"robot {n} posts from AWS", lambda: posting(n), 4)
    except (Failed, KeyboardInterrupt) as e:
        undo(robot_back, k, e)
        raise Failed(f"seat {k}'s robot did not take over; the Mac's robot {n} posts again")
    if orders:
        server_again(k)
    say(f"DONE robot-live {k}: key {n} posts from AWS, checked {time.time() - began:.0f} s after the Mac's robot was stopped. Way back: {sys.argv[0]} robot-back {k}")


def robot_back(k, ask=True):
    n, signed = SEAT_IDX[k], signs(k, "LIVE", "on")
    folder_of(n)  # before anything is taken down
    orders = signed and may_go(k, ask)[1]
    s = service(k)
    td = definition(s["taskDefinition"])
    dry = changed(td, env={"LIVE": "off"})  # also for a seat that is down after `stop`: its settings may still be the signing ones
    if signed:
        # stopped first. Then the dry settings while it is stopped: they are what ECS goes back to if a start fails
        S.ecs("update-service", "--cluster", S.CLUSTER, "--service", S.family(k), "--desired-count", "0")
        S.wait_stopped(k)
        deploy(k, dry, 0)
        if signs(k, "LIVE", "on"):
            raise Failed(f"seat {k} can still sign: the Mac's robot {n} is NOT started")
    elif dry != td["taskDefinitionArn"]:
        deploy(k, dry, 0)  # before the Mac's robot starts: no hand and no `start` can bring the signing settings up beside it
    try:
        mac_instead(n)
    finally:  # the seat's order server, whatever became of the Mac's robot: with the dry settings it can not sign a price
        if service(k)["desiredCount"] != 1 or service(k)["taskDefinition"] != dry:
            deploy(k, dry, 1)
        else:
            settles(k, dry, 1)
    if orders:
        server_again(k)
    say(f"DONE robot-back {k}: key {n} posts from the Mac, seat {k} is dry")


# ---- the order servers -----------------------------------------------------------------------------------------------------------------------
SERVERS = ("f5a8708d094dfe1ce6c66ab2a42f2c340dc50268", "db2877d567a07184696929c1bbbd5250199a4718")  # percolator-lean: the servers of the image (ORDERS_SHA in images.yml), and those of the image before it, for the way back
WITH_THEM = {"orders-server-slim2.mjs": "caad5fcfcaa6923b22c83b2c32fc198ba154fe0efd9648736864fecab73e86dd", "orders-server-stock.mjs": "4f57a2f2cf7909fa1d267a210b008e54310a039361a90f675bee44f31cde07b5",
             **json.loads(os.environ.get("ECS_FILES", "{}"))}  # the Mac's files that sign together with both, and their sha256 (slim2 is the second of SERVERS, stock the first, built for the Mac: percolator-lean rw/orders-next-rehearsal has them in one set)
PEERS = os.environ.get("ECS_PEERS", ",".join(f"wss://devnet-price-{n + 1}.{S.ZONE}" for n in range(3)))


def seat_of(n):
    return next((k for k, i in SEAT_IDX.items() if i == n), None)


SLOTS = 16  # a server that has just started takes no order for 14 slots, for something from before could still land


def asked(n, least=1, sees=1, by_name=False, share=0):
    """does order server n + 1 work, wherever it is: its place in the set, so many markets with a fresh price (share: of its own), a line to the chain, and others that it hears. by_name: as everybody sees it, also when it is the Mac's"""
    aws = seat_of(n) and signs(seat_of(n), "ORDERS", "live")
    try:
        x = S.get_json(S.PUBLIC.format(n=n + 1) if aws or by_name else S.MAC.format(port=24851 + n))
        m = x["markets"]
        fresh = sum(1 for y in m if y.get("priceAgeMs") is not None and y["priceAgeMs"] < 20_000)
        ok = x["idx"] == n and x["peers"] >= sees and x.get("ws") != "down" and fresh >= max(least, share * len(m))
        return ok, f"{'AWS' if aws else 'Mac'}: {len(m)} markets, {fresh} with a fresh price, hears {x['peers']} of 2, line {x.get('ws')}", int(x["slot"])
    except Exception as e:  # noqa: BLE001 - any failure is "does not work"
        return False, f"{'AWS' if aws else 'Mac'}: no answer ({type(e).__name__})", 0


def trades(n, **how):
    return asked(n, **how)[:2]


def takes(n, **how):
    """for wait_for: it trades, and has done so for SLOTS slots of its own clock, so it takes orders"""
    since = []

    def probe():
        ok, seen, slot = asked(n, **how)
        if not ok:
            since.clear()
        elif not since:
            since.append(slot)
        done = bool(since) and slot - since[0] >= SLOTS
        return done, seen + ("" if done or not ok else f", for {slot - since[0]} of {SLOTS} slots")
    return probe


def markets_of(n):
    try:
        return len(S.get_json(S.MAC.format(port=24851 + n))["markets"])
    except Exception:  # noqa: BLE001
        return 0


RUN_DIR = S.HOME / "leanmig/lanes/live-test-1225/svc/run"


def bundle(n):
    """the program file that the Mac's order server n + 1 takes at its next start"""
    f = RUN_DIR / f"orders-bundle.{n}"
    return f.read_text().strip() if f.exists() else "?"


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
    if labels(td["containerDefinitions"][0]["image"].rsplit("@", 1)[1]).get("perc.orders.sha") not in SERVERS:
        raise Refused(f"seat {k}'s image has other order servers than {' or '.join(x[:8] for x in SERVERS)}: robot-image first")
    if "TUNNEL_TOKEN" not in secrets_of(td) or env_of(td).get("ORDERS_PEERS") != PEERS:
        raise Refused(f"seat {k} has no tunnel, or its servers are not {PEERS}")
    for i in range(3):
        if pids(server(i)) and bundle(i) not in WITH_THEM:
            raise Refused(f"the Mac's order server {i + 1} runs {bundle(i)}: it signs nothing together with the seat's")


def other_file(n):
    return next(f for f in WITH_THEM if f != bundle(n))


def hears(n):
    """how many of the others does order server n + 1 hear? None: it does not answer by its public name"""
    try:
        x = S.get_json(S.PUBLIC.format(n=n + 1))
        return x["peers"] if x["idx"] == n else None
    except Exception:  # noqa: BLE001 - any failure is "no answer"
        return None


def together(n):
    """do the two others hear each other, or each only server n + 1? Each page says how many it hears, not whom: the three numbers say it"""
    a, b = (hears(i) for i in range(3) if i != n)
    return a is not None and b is not None and a + b - (hears(n) or 0) >= 2, f"without it one hears {a}, the other {b}"


def others_trade(n):
    """by their public names, as everybody finds them: each with a fresh price in half of its markets or more, and each hears the other. All of it in one pass; while only
    the last is missing, all again for a minute: after a new start they find each other within seconds. -> was there a wait"""
    for left in range(12, -1, -1):
        for i in range(3):
            if i != n:
                ok, seen = trades(i, by_name=True, share=0.5)
                if not ok:
                    k = seat_of(i)
                    if k and holds(k, "ORDERS", "live"):
                        first = "it is on AWS. If it stays so:" + next_step("servers-back", k)
                    elif trades(i, share=0.5)[0]:
                        first = "on the Mac itself it does, so its name does not lead there." + (next_step("servers-back", k) if k else " Wait, or look at the Mac's tunnel")
                    else:
                        first = f"it is the Mac's and runs {bundle(i)}." + next_step("mac-server", str(i + 1))
                    raise Refused(f"order server {i + 1} does not trade ({seen}): with server {n + 1} away nothing would be filled; {first}")
        ok, seen = together(n)
        if ok:
            return left < 12
        if left:
            time.sleep(5 * S.WAIT)
    away, rest = S.signing_on_aws(), [i for i in range(3) if i != n]
    here = sorted((i for i in rest if i not in away), key=lambda i: S.peers_right(i, bool(away)))  # one that looks for them in the wrong place first
    first = next_step("mac-server", str(here[0] + 1)) if here else next_step("servers-back", seat_of(rest[0]))
    raise Refused(f"the two others do not hear each other: after a minute {seen}. With server {n + 1} away nothing would be filled.{first}")


def mac_servers(moved):
    """the Mac's servers but for those in `moved` run and find the others where they are. One at a time, those that do not trade first, and the next only when the last one takes orders"""
    for i in sorted((i for i in range(3) if i not in moved), key=lambda i: trades(i)[0]):
        had, there = max(1, markets_of(i)), S.answers(i)
        if there and not S.peers_right(i, bool(moved)) and trades(i)[0]:
            try:
                others(i, False, True)
            except Refused as x:
                raise Failed(f"the Mac's order server {i + 1} has to start anew and is left alone: {x}")
        try:
            if not there:
                S.mac_start(server(i), i)
            S.mac_peers(i, bool(moved))
            S.wait_for(f"the Mac's order server {i + 1} takes orders", takes(i, least=0.95 * had), 6)
        except Failed as x:
            raise Failed(f"{x}{next_step('mac-server', str(i + 1))}")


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
        raise Refused(f"seat {k}'s order server is set to sign ({seen}; the Mac's {'RUNS' if pids(server(n)) else 'is off'}).{next_step('servers-back', k)}")
    if e.get("LIVE") != "on":
        raise Refused(f"the robot first.{next_step('robot-live', k)}")
    if service(k)["desiredCount"] != 1 or not pids(server(n)):  # a step was cut off: nobody signs with this key
        raise Refused(f"{'the seat ' + k + ' is down' if service(k)['desiredCount'] != 1 else f'order server {n + 1} does not run on the Mac'}: it is brought back first.{next_step('servers-back', k)}")
    same_servers(k)
    server_ready(k)
    others(n, True, True)  # the seat starts anew: its robot is away for that time
    if not works(lambda: settled(n)):
        raise Refused(f"robot {n} itself does not post.{next_step('robot-back', k)}")
    moved = {n} | S.signing_on_aws()
    if any(not S.peers_right(i, True) for i in range(3) if i not in moved) and not works(lambda: trades(n, by_name=True)):
        raise Refused(f"the Mac's order server {n + 1} does not trade, and its others here have to start anew for this step.{next_step('mac-server', str(n + 1))}")
    try:
        S.tunnel_id(k, False), S.tunnel_id(k, True)
    except (OSError, ValueError, KeyError) as x:
        raise Refused(f"the two tunnels of devnet-price-{n + 1} can not be read here ({type(x).__name__}): no name could be moved")
    arn = changed(td, env={"ORDERS": "live"})
    remember(k, td["taskDefinitionArn"])
    began = time.time()
    try:
        mac_servers(moved)  # these find server n + 1 by its public name from now on. It takes a minute, or some: so all is asked again
        others(n, True, works(lambda: trades(n)))
    except (Refused, Failed, KeyboardInterrupt) as x:  # nothing to go back from
        raise Failed(f"order server {n + 1} was not touched and goes on: {x or 'interrupted'}")
    try:
        gone = time.time()
        server_away(n)
        still(k)
        deploy(k, arn, 1)
        S.dns(k, back=False)  # by hand if it failed: the check waits for it
        S.wait_for(f"devnet-price-{n + 1} on AWS takes orders and hears both others", takes(n, sees=2), 10)
        for i in (i for i in range(3) if i != n):
            S.wait_for(f"order server {i + 1} hears both others", lambda: trades(i, sees=2), 3)
        S.wait_for(f"robot {n} posts again", lambda: posting(n), 4)
    except (Failed, KeyboardInterrupt) as x:
        undo(servers_back, k, x)
        raise Failed(f"seat {k}'s order server did not take over; the Mac's order server {n + 1} trades again. All three trade: this may stay so, there is nothing to go back from")
    say(f"DONE servers-live {k}: order server {n + 1} signs on AWS, {time.time() - gone:.0f} s with two servers, {time.time() - began:.0f} s in all. Now one test order. Way back: {sys.argv[0]} servers-back {k}")


def servers_back(k, ask=True):
    n = SEAT_IDX[k]
    signed = signs(k, "ORDERS", "live")
    robot = signed and may_go(k, ask)[0]
    td = definition(service(k)["taskDefinition"])
    dry, again = changed(td, env={"ORDERS": "dry"}), False  # LIVE stays: the robot is not in this step
    if signed:
        S.ecs("update-service", "--cluster", S.CLUSTER, "--service", S.family(k), "--desired-count", "0")
        S.wait_stopped(k)
        deploy(k, dry, 0)  # what ECS goes back to if a start fails
        if signs(k, "ORDERS", "live"):
            raise Failed(f"seat {k} can still sign orders: the Mac's order server {n + 1} is NOT started")
        again = True
    elif dry != td["taskDefinitionArn"]:
        deploy(k, dry, 0)
    try:
        try:
            if not S.answers(n):
                S.mac_start(server(n), n)
        finally:
            S.dns(k, back=True)  # before the dry seat runs: a page that came to it in between would stay with a server that fills nothing
    except Failed as x:
        raise Failed(f"{x}\n{no_server(k)}")
    finally:  # the robot again, whatever became of the server; the last lines wait for it
        if again:
            S.ecs("update-service", "--cluster", S.CLUSTER, "--service", S.family(k), "--desired-count", "1")
    # the next lines restart the Mac's other servers, one at a time: until this one takes orders by its public name, only one name of three would fill orders then (31 Dec: twice for about 15 s)
    try:
        S.wait_for(f"devnet-price-{n + 1} takes orders on the Mac", takes(n, least=max(1, 0.95 * markets_of(n)), by_name=True), 10)
    except Failed as x:
        raise Failed(f"{x}\n" + (f"On the Mac itself it trades, its name does not lead there yet.{next_step('servers-back', k)}" if trades(n)[0] else no_server(k)))
    moved = S.signing_on_aws()
    mac_servers(moved)
    S.mac_is(moved)  # the watch of the three servers runs again when all three are here
    if service(k)["desiredCount"] != 1 or service(k)["taskDefinition"] != dry or service(k)["runningCount"] != 1:
        deploy(k, dry, 1)
    S.wait_for(f"devnet-price-{n + 1} is the Mac's again", lambda: trades(n, by_name=True), 5)
    if robot:
        try:
            S.wait_for(f"robot {n} posts again", lambda: posting(n), 5)
        except Failed as x:
            raise Failed(f"{x}\nOrder server {n + 1} is the Mac's and trades; robot {n} posted before seat {k} started anew.{next_step('robot-back', k)}")
    say(f"DONE servers-back {k}: order server {n + 1} is the Mac's, seat {k}'s is dry")


def no_server(k):
    n = SEAT_IDX[k]
    return f"The Mac's order server {n + 1} does not come up with {bundle(n)}; the two others go on.{next_step('mac-server', str(n + 1), other_file(n))}"


def mac_server(which, name=None, ask=True):
    """an order server of this Mac starts anew. For one that does not trade, and for the way back to another file"""
    if which not in ("1", "2", "3") or name and name not in WITH_THEM:
        raise Refused(f"mac-server 1|2|3 [{'|'.join(WITH_THEM)}]")
    n = int(which) - 1
    old, name = bundle(n), name or bundle(n)
    f = S.HOME / "leanmig/lanes/live-test-1225/frozen/orders" / name
    if name not in WITH_THEM or not f.exists() or hashlib.sha256(f.read_bytes()).hexdigest() != WITH_THEM[name]:
        raise Refused(f"frozen/orders has no {name} with the sha256 that is named in this tool")
    k = seat_of(n)
    if k and holds(k, "ORDERS", "live"):
        named(n, name)
        return say(f"DONE mac-server {which}: its key is seat {k}'s, so nothing is started. When it comes back to the Mac (servers-back {k}) it takes {name}")
    good = works(lambda: trades(n))
    if ask and good:
        others(n, False, True)
    had = max([markets_of(i) for i in range(3)] + [1])
    try:
        mac_server_with(n, name, had)
    except (Failed, KeyboardInterrupt) as x:
        if good and name != old and old in WITH_THEM:
            say(f"NOT GOOD: {x or 'interrupted'}\nback to {old}")
            if works(lambda: trades(n)):  # it came up after all
                try:
                    others(n, False, True)
                except Refused as y:
                    raise Failed(f"{x or 'interrupted'}\nIt stays with {name}, for it works: {y}")
            mac_server_with(n, old, had)
            raise Failed(f"the Mac's order server {which} did not come up with {name}; it runs {old} again and takes orders")
        raise Failed(f"{x}\nThe Mac's order server {which} does not come up with {name}.{next_step('mac-server', which, other_file(n))}")
    say(f"DONE mac-server {which}: it runs {name} and takes orders")


def named(n, name):
    """the file that it takes at its next start"""
    f = RUN_DIR / f"orders-bundle.{n}.new"
    f.write_text(name + "\n")
    f.replace(RUN_DIR / f"orders-bundle.{n}")


def mac_server_with(n, name, had):
    was, moved = pids(server(n)), bool(S.signing_on_aws())
    named(n, name)
    (RUN_DIR / "servers.planned").touch()
    if was and not S.peers_right(n, moved):
        S.mac_peers(n, moved)  # starts it anew
    elif was:
        S.lctl("kickstart", "-k", f"gui/{os.getuid()}/{server(n)}")
        S.wait_for(f"the old order server {n + 1} is gone", lambda: (not (left := [p for p in was if alive(p)]), f"processes left: {left or 'none'}"), 2)
    else:
        S.mac_start(server(n), n)
        S.mac_peers(n, moved)
    S.wait_for(f"the Mac's order server {n + 1} takes orders", takes(n, least=0.95 * had), 6)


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
        settles(k, td["taskDefinitionArn"], 1)
        return say(f"seat {k} has {cpu} already")
    may_go(k)

    def again():
        if e.get("LIVE") == "on":
            S.wait_for(f"robot {n} posts again", lambda: posting(n), 5)
        if e.get("ORDERS") == "live":
            S.wait_for(f"order server {n + 1} takes orders again", takes(n, sees=2), 8)
    remember(k, arn)
    try:
        deploy(k, changed(td, cpu=cpu), 1)
        again()
    except (Failed, KeyboardInterrupt) as x:
        say(f"NOT GOOD: {x or 'interrupted'}\nthe size of before")
        try:
            may_go(k)
        except Refused as y:
            raise Failed(f"{x or 'interrupted'}\nSeat {k} stays as it is now, for it works: {y}")
        deploy(k, arn, 1)
        again()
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


def main_works(arn, need, expect):
    """the looks behind each DONE of a main-task step, the same ones for a step that is typed again: ECS calls the task good, and its log says what `need` asks for"""
    settles(None, arn, 1)
    S.check(None, S.INDEXER_UP + need, expect)


def main_deploy(td, need, **what):
    was = td["taskDefinitionArn"]
    expect = {"image": what.get("image") or td["containerDefinitions"][0]["image"], "env": {n: v for n, v in (what.get("env") or {}).items() if v is not None}}
    arn = changed(td, first=lambda: remember("main", was), **what)  # the journal has the step before anything is changed: indexer-back goes by its last row
    if arn == was:
        try:
            main_works(arn, need, expect)  # a step that was cut off may have asked for it only now
        except Failed as e:
            raise Failed(f"{e}\nThe main task had these settings already and nothing was changed now, but it is not seen to work with them. `look` says what it runs; then this step again, or its way back")
        return say("the main task is so already")
    try:
        deploy(None, arn, 1)
        main_works(arn, need, expect)
    except (Failed, Refused) as e:
        say(f"NOT GOOD: {e}\nback to {short(td['taskDefinitionArn'])}")
        try:
            deploy(None, td["taskDefinitionArn"], 1)
            S.check(None, S.INDEXER_UP, {})
        except Failed as y:
            raise Failed(f"{y}\nThe main task was to go back to {short(td['taskDefinitionArn'])}, and whether it did is not known. `look` says what it runs; then this step again, or its way back")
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
        return say(f"DONE indexer-new: {copy}, and it was so already. Way back: {sys.argv[0]} indexer-back")
    S.seeded(copy)  # on an empty name the indexer would start with no history
    main_deploy(td, [], image=S.IMAGE + digest, env={**new_hashes(td), "LITESTREAM_GZ_B64": with_copy(td, copy)})
    say(f"DONE indexer-new: {copy}; {now} stays as it was. Way back: {sys.argv[0]} indexer-back. Now devnet.tfvars by a pull request: image and indexer_copy")


def indexer_back():
    """undoes the last indexer-new of this checkout, and only that: when the main task runs exactly the image and the copy that this step brought, it goes to the image
    and the copy of before it. In every other state nothing is changed. What was set since (a helper, a key) stays"""
    f = ROOT / "aws/devnet/.ecs-journal.jsonl"
    rows = [r for r in map(json.loads, f.read_text().splitlines() if f.exists() else []) if r["step"][:1] == ["indexer-new"]]
    if not rows:
        raise Refused("this checkout has no record of an indexer-new")
    td, old, new = main_task(), definition(rows[-1]["before"]), rows[-1]["step"][1:3]
    pair = lambda x: [x["containerDefinitions"][0]["image"].removeprefix(S.IMAGE), copy_of(x)[1]]
    if pair(td) != new:
        other = next((p for x in reversed(rows) if (p := pair(definition(x["before"])))[1] != pair(td)[1]), None)  # there by an earlier step: two images with one copy
        raise Refused(f"the last indexer-new of this checkout brought {' with '.join(new)}, and the main task is not on that pair but on {' with '.join(pair(td))}"
                      + (", the one of before that step. If a step was cut off just now, ECS may still change that: look again in 5 minutes" if pair(td) == pair(old) else "")
                      + (f". It reads {pair(td)[1]} still, which an earlier step brought. To the image and copy of before that one: {sys.argv[0]} indexer-new {' '.join(other)}" if other and pair(td) == pair(old) else "")
                      + f". Look: {sys.argv[0]} look. To go to an older pair: RUNBOOK-ecs.md, \"Another indexer\"")
    image, copy = pair(old)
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
            raise Refused(f"the Mac's robot {n} runs, and seat {k} would sign with the same key.{next_step('robot-back', k)}")
        if env_of(definition(service(k)["taskDefinition"])).get("ORDERS") == "live" and pids(server(n)):
            raise Refused(f"the Mac's order server {n + 1} runs, and seat {k} would sign with the same key.{next_step('servers-back', k)}")
    for k in SEAT_IDX:
        deploy(k, service(k)["taskDefinition"], 1)
    say("DONE start: both seats as they were")


def remember(k, arn):
    """the definitions of before, for a hand: `aws ecs update-service --task-definition` takes any of them"""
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
        ask = args[-1:] != ["anyway"]
        if not ask:
            if name not in ("robot-back", "servers-back", "mac-server", "mac-robot"):
                raise Refused(f"{name} does not know the word anyway")
            args = args[:-1]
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
            others(SEAT_IDX[args[0]], True, False)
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
            robot_back(args[0], ask)
        elif name == "servers-live":
            servers_live(args[0])
        elif name == "servers-back":
            servers_back(args[0], ask)
        elif name == "mac-server":
            if len(args) not in (1, 2):
                raise Refused("mac-server 1|2|3 [FILE]")
            mac_server(*args, ask=ask)
        elif name == "mac-robot":
            if len(args) not in (1, 2):
                raise Refused("mac-robot 0|1|2 [FOLDER]")
            mac_robot_step(*args, ask=ask)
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
        what, mark, then = str(e).partition("\nNEXT: ")
        say(f"FAILED: {what}\nHow it stands: {sys.argv[0]} look{mark}{then}")
        return 3


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
