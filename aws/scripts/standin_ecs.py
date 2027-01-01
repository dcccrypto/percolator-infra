#!/usr/bin/env python3
"""Stand-ins for the rehearsals of ecs.py: `aws` (ECS with task definitions, services that settle, a circuit breaker that goes back to the last good
definition, tasks that take a moment to stop; and the tasks' logs) and `launchctl` with robots that are real processes writing real health files.
Whoever starts to sign looks whether the other side still can: that goes into WORLD/broken, and a test that finds the file has failed.
WORLD = a directory. With STANDIN_DOCKER=1 a task is a container of the image that its definition names, in the network
of the container net-<seat> (aws/rehearse, on a GitHub runner); STANDIN_IMAGES = {digest: a local image}.
usage: standin_ecs.py aws ... | launchctl ... | robot N HEALTH"""
import fcntl, json, os, pathlib, plistlib, re, signal, subprocess, sys, time

W = pathlib.Path(os.environ["WORLD"])
DOCKER = os.environ.get("STANDIN_DOCKER") == "1"
IDX = {"a": 1, "b": 2}
MAIN = "e"  # the last letter of percolator-devnet-one
RATE = 2.5 if DOCKER else 20  # slots a second
YOUNG = 14  # a server that has just started takes no order for so many slots
HELD = ["tokenA11", "tokenB22", "tokenC33"]


def load():
    return json.loads((W / "ecs.json").read_text())


def save(w):
    (W / "ecs.json.new").write_text(json.dumps(w, indent=1))
    os.replace(W / "ecs.json.new", W / "ecs.json")


def broken(text):
    with open(W / "broken", "a") as f:
        f.write(text + "\n")


def env(w, arn):
    return {e["name"]: e["value"] for e in w["tds"][arn]["containerDefinitions"][0]["environment"]}


def running(pid):
    r = subprocess.run(["ps", "-o", "stat=", "-p", str(pid)], capture_output=True, text=True).stdout.strip()
    return bool(r) and not r.startswith("Z")


def mac_runs(n, what="pushfeed2-p"):
    f = W / f"job-com.percolator.{what}{n}"
    return f.exists() and running(int(f.read_text()))


def mac_signs(n, what="pushfeed2-p"):
    """any process that was ever started for that job and is not yet gone, whatever launchd says of the job: each could still sign"""
    f = W / f"pids-com.percolator.{what}{n}"
    return f.exists() and any(running(int(x)) for x in f.read_text().split())


def aws_signs(w, k, name="LIVE", value="on"):
    return any(t["k"] == k and t["status"] != "STOPPED" and env(w, t["td"]).get(name) == value for t in w["tasks"].values())


# ---- the order servers' status pages: /mac/<port> and /public/<n>, and where the names point (Cloudflare's part, files dns-<n>) -------------------
def mac_serves(n):
    """the Mac's server n runs, and with a file that serves (WORLD/bad-files: lines "n file")"""
    f, bad = W / f"runs-{n}", W / "bad-files"
    return mac_runs(n, "livetest-orders") and not (bad.exists() and f.exists() and f"{n} {f.read_text().strip()}" in bad.read_text().splitlines())


def fills(n):
    """does everybody find server n, does it hear another one, and is it past its first slots"""
    on_aws = (W / f"dns-{n + 1}").exists() and (W / f"dns-{n + 1}").read_text().startswith("aws")
    if not server_up(n) or name_late(n, False) or on_aws and deaf(n):
        return False
    began = max(t["at"] for t in load()["tasks"].values() if t["k"] == "ab"[n - 1] and t["status"] == "RUNNING") if on_aws else (W / f"job-com.percolator.livetest-orders{n}").stat().st_mtime
    return (time.time() - began) * RATE >= (int((W / "young").read_text()) if (W / "young").exists() else YOUNG)


def deaf(n):
    """server n is on AWS and hears nobody: WORLD/deaf holds nothing (all of them), a seat's letter, the last digit of an image, or both (b2)"""
    f = W / "deaf"
    if not f.exists():
        return False
    who, k, w = f.read_text().strip(), "ab"[n - 1], load()
    seats, images = [x for x in who if x in IDX], tuple(x for x in who if x.isdigit())
    return (not seats or k in seats) and (not images or any(t["k"] == k and t["status"] == "RUNNING" and w["tds"][t["td"]]["containerDefinitions"][0]["image"].endswith(images) for t in w["tasks"].values()))


def silent(w, t):
    """the robot of this task posts nothing: WORLD/silent names seats, and it is the new image's (…2) fault"""
    f = W / "silent"
    return f.exists() and t["k"] in f.read_text() and w["tds"][t["td"]]["containerDefinitions"][0]["image"].endswith("2")


def hushed(k):
    """the log of seat k stopped so many seconds ago, and so did its robot, though ECS shows the task as running (WORLD/hushed: "k seconds"). None: it goes on"""
    f = W / "hushed"
    said = f.read_text().split() if f.exists() else []
    return int(said[1]) if said[:1] == [k] else None


def mute(n):
    """the Mac's robot n runs and writes its file, and none of its posts lands any more (WORLD/mute-<n>)"""
    return (W / f"mute-{n}").exists()


def posts(w, n):
    return mac_runs(n) and not mute(n) or any(IDX.get(t["k"]) == n and t["status"] == "RUNNING" and env(w, t["td"]).get("LIVE") == "on" and not silent(w, t) and hushed(t["k"]) is None for t in w["tasks"].values())


def away(w, k):
    """seat k is told to end or to start anew. Only with WORLD/watch-away: what works on it may go only while both others work"""
    if k not in IDX or not (W / "watch-away").exists():
        return
    n = IDX[k]
    others = [i for i in range(3) if i != n]
    if not mac_runs(n) and posts(w, n) and not all(posts(w, i) for i in others):
        broken(f"seat {k} is taken down, its robot posts, and of the others only {[i for i in others if posts(w, i)]} do: no market has a price")
    if aws_signs(w, k, "ORDERS", "live") and fills(n) and not all(fills(i) for i in others):
        broken(f"seat {k} is taken down, its order server works, and of the others only {[i + 1 for i in others if fills(i)]} do: nothing would be filled")


def job_away(name):
    """the same for a robot or an order server of the Mac that is told to end. STANDIN_FAULT=1: it is a test's own fault, not a step"""
    m = re.search(r"(pushfeed2-p|livetest-orders)(\d)$", name)
    if not m or not (W / "watch-away").exists() or os.environ.get("STANDIN_FAULT"):
        return
    n, w = int(m[2]), load()
    robot = m[1] == "pushfeed2-p"
    yes = lambda i: posts(w, i) if robot else fills(i)
    others = [i for i in range(3) if i != n]
    if (mac_runs(n) and not mute(n) if robot else fills(n)) and not all(yes(i) for i in others):
        broken(f"{name} is told to end, it works, and of the others only {[i if robot else i + 1 for i in others if yes(i)]} do")


def server_up(n):
    """is there a server behind the public name of server n (0, 1, 2)"""
    f = W / f"dns-{n + 1}"
    if f.exists() and f.read_text().startswith("aws"):
        w, k = load(), "ab"[n - 1]
        return any(t["k"] == k and t["status"] == "RUNNING" and env(w, t["td"]).get("ORDERS") == "live" for t in w["tasks"].values())
    return mac_serves(n)


def name_late(n, looks):
    """a name that was led to the Mac answers only after so many more looks at it (WORLD/name-late: how many, and which server if not all); looks=True: this is one"""
    f, d = W / f"late-{n}", W / f"dns-{n + 1}"
    many = (W / "name-late").read_text().split() if (W / "name-late").exists() else []
    if not many or many[1:] and int(many[1]) != n or not d.exists() or d.read_text().startswith("aws"):
        f.unlink(missing_ok=True)
        return False
    seen = int(f.read_text() or 0) if f.exists() else 0
    if looks:
        f.write_text(str(seen + 1))
    return seen < int(many[0])


def server_page(n, public):
    if public and name_late(n, True):
        return None
    f = W / f"home/leanmig/lanes/live-test-1225/svc/run/orders-extra.{n}.json"
    if public and not server_up(n) or not public and not mac_serves(n):
        return None
    on_aws = public and (W / f"dns-{n + 1}").exists() and (W / f"dns-{n + 1}").read_text().startswith("aws")
    by_name = on_aws or f.exists() and json.loads(f.read_text()).get("peers")
    stale = (W / "stale").read_text().split() if (W / "stale").exists() else []  # "server count": so many of its three markets have an old price
    old = int(stale[1]) if stale[:1] == [str(n)] else 0
    peers = 0 if on_aws and deaf(n) else sum(server_up(i) if by_name else mac_serves(i) for i in range(3) if i != n)
    return {"idx": n, "peers": peers, "ws": "paid", "slot": str(int(time.time() * RATE)), "markets": [{"priceAgeMs": 900}] * (3 - old) + [{"priceAgeMs": 60_000}] * old}


# ---- ECS: every call moves time on by one look ---------------------------------------------------------------------------------------------------
def container(w, tid):
    t = w["tasks"][tid]
    box = w["tds"][t["td"]]["containerDefinitions"][0]
    f = W / f"env-{tid}"
    secret = {e["name"]: (W / "secrets" / e["valueFrom"].rsplit("/", 1)[1]).read_text().strip() for e in box.get("secrets") or [] if e["name"] != "TUNNEL_TOKEN"}  # no tunnel here: the rehearsal leads the public names itself
    f.write_text("".join(f"{k}={v}\n" for k, v in {**env(w, t["td"]), **secret}.items()))
    drop = [x for c in ((box.get("linuxParameters") or {}).get("capabilities") or {}).get("drop", []) for x in ("--cap-drop", c)]
    disk = [x for d in ("keep", "copy") for x in ("-v", f"{W}/disk-{t['k']}-{d}:/{d}")]
    td = w["tds"][t["td"]]
    size = ["--cpus", str(int(td["cpu"]) / 1024), "--memory", f"{td['memory']}m", "--memory-swap", f"{td['memory']}m"]
    r = subprocess.run(["docker", "run", "-d", "--name", tid, "--network", f"container:net-{t['k']}", "--read-only", *drop, *size, "--env-file", str(f), "--tmpfs", "/data:mode=0755", "--tmpfs", "/run/sup:mode=0755", "--tmpfs", "/tmp:mode=0755", *disk,
                        json.loads(os.environ.get("STANDIN_IMAGES", "{}")).get(box["image"].rsplit("@", 1)[1], box["image"])], capture_output=True, text=True)
    f.unlink()
    if r.returncode:
        broken(f"docker run {tid}: {r.stderr[-300:]}")


def stopped(tid, going):
    """docker stop runs beside us; it is over when the container is no longer up"""
    if not DOCKER:
        return going >= 2
    r = subprocess.run(["docker", "inspect", "-f", "{{.State.Running}}", tid], capture_output=True, text=True).stdout.strip()
    return r != "true"


def turn(w):
    for k, s in w["services"].items():
        mine = {i: t for i, t in w["tasks"].items() if t["k"] == k and t["status"] != "STOPPED"}
        for i, t in mine.items():
            if t["status"] == "RUNNING" and (t["td"] != s["td"] or s["desired"] == 0):
                t["status"], t["going"] = "STOPPING", 0
                if DOCKER:
                    subprocess.Popen(["docker", "stop", "-t", "60", i], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
            elif t["status"] == "STOPPING":
                t["going"] += 1
                if stopped(i, t["going"]):
                    t["status"] = "STOPPED"
        left = [t for t in w["tasks"].values() if t["k"] == k and t["status"] != "STOPPED"]
        if s["desired"] and not left:  # maximumPercent 100: a new task only when none is left
            live = env(w, s["td"]).get("LIVE") == "on"
            orders = env(w, s["td"]).get("ORDERS") == "live"
            if os.environ.get("FAKE_BAD_IMAGE") == w["tds"][s["td"]]["containerDefinitions"][0]["image"] or w["tds"][s["td"]]["cpu"] == "512" and os.environ.get("FAKE_BAD_SIZE") or live and os.environ.get("FAKE_BAD_LIVE") or orders and os.environ.get("FAKE_BAD_ORDERS"):  # a task that does not start: the breaker goes back to the last definition that settled
                s["failed"] = s.get("failed", 0) + 1
                if s["failed"] >= 2:
                    s["td"], s["failed"] = s["good"], 0
                continue
            unread = [e["valueFrom"] for e in w["tds"][s["td"]]["containerDefinitions"][0].get("secrets") or [] if k == MAIN and e["valueFrom"] not in w["policy"]["Statement"][0]["Resource"]]
            if unread:  # ECS can not start a task whose key its role may not read
                broken(f"a start without the right to read {unread}")
            if live and k in IDX and mac_signs(IDX[k]):
                broken(f"seat {k} starts to sign while the Mac's robot {IDX[k]} runs")
            if orders and k in IDX and mac_signs(IDX[k], "livetest-orders"):
                broken(f"seat {k} starts to sign orders while the Mac's order server {IDX[k] + 1} runs")
            if not orders and k in IDX and (W / f"dns-{IDX[k] + 1}").exists() and (W / f"dns-{IDX[k] + 1}").read_text().startswith("aws"):
                (W / "dry-behind-its-name").write_text(k)
            tid = f"t{len(w['tasks']):03d}{k}"
            w["tasks"][tid] = {"k": k, "td": s["td"], "status": "RUNNING", "at": time.time(), "looks": 0}
            s["state"] = "IN_PROGRESS"
            if DOCKER:
                container(w, tid)
        elif not s["desired"] and not left:
            s["state"], s["good"] = "COMPLETED", s["td"]
        else:
            for t in left:
                t["looks"] = t.get("looks", 0) + 1
                if t["status"] == "RUNNING" and t["td"] == s["td"] and t["looks"] >= 2:
                    s["state"], s["good"] = "COMPLETED", s["td"]


def log_of(w, tid, since):
    if DOCKER:
        r = subprocess.run(["docker", "logs", *(["--since", str(since)] if since else []), tid], capture_output=True, text=True)
        return (r.stdout + r.stderr).splitlines()
    t = w["tasks"][tid]
    if t["k"] == MAIN:
        e = env(w, t["td"])
        out = [f'{{"keeper":"saver","mode":"{"live" if e["LIVE"] == "on" else "dry"}"}}', '{"keeper":"outsider","code":0}', "lean indexer on http://127.0.0.1:8791"]
        if os.environ.get("FAKE_NO_INDEXER") == w["tds"][t["td"]]["containerDefinitions"][0]["image"]:
            out.pop()  # the task runs, its indexer does not
        if e.get("HELPER") == "on":
            sees = 0 if os.environ.get("FAKE_BLIND") else 6
            out.append(f'{{"keeper":"helper","mode":"{"live" if e["HELPER_LIVE"] == "on" and e["LIVE"] == "on" else "dry"}","markets":{sees}}}')
        return out
    e, n = env(w, t["td"]), IDX[t["k"]]
    if since and hushed(t["k"]) is not None and since > time.time() - hushed(t["k"]):
        return []
    live = e["LIVE"] == "on"
    t["said"] = t.get("said", 0) + 1
    held = HELD[:2] if os.environ.get("FAKE_FEWER") else HELD
    good = 3 if os.environ.get("FAKE_YOUNG") else 14
    lands = live and not os.environ.get("FAKE_NO_LAND") and not silent(w, t)
    row = lambda x: f"sup: robot idx={n} mode={'live' if live else 'dryrun'} age=4 places={len(held)} good={good} lastcheck=good landed={x if lands else 0} failedtx=0 sol=1.274 held={','.join(sorted(h[:6] for h in held))}"
    out = [f"[pushfeed] 2026-12-31T00:00:00Z PFP START pusher=x keyIdx={n} k=2 nLive=3 markets=A mode={'live' if live else 'dryrun'}", row(9 * t["said"]), row(9 * t["said"] + 5), f"sup: price server slot=9 peers=0 markets={1 if os.environ.get('FAKE_BLIND_SERVER') else 3} fresh={1 if os.environ.get('FAKE_BLIND_SERVER') else 3} websocket=paid"]
    return out + (["[pushfeed] PFP LAND sig=abc slot=9 market=A"] if lands else [])


def aws(a):
    opt = lambda n, d=None: a[a.index(n) + 1] if n in a else d
    if a[:2] == ["configure", "export-credentials"]:
        print(json.dumps({"Version": 1, "AccessKeyId": "x", "SecretAccessKey": "x", "SessionToken": "x"}))
        return 0
    with open(W / "lock", "w") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        w = load()
        if a[0] == "ecs" and a[1].startswith(("update", "register")):
            with open(W / "calls", "a") as f:
                f.write(" ".join(x for x in a[1:] if not x.startswith("file:")) + "\n")
        else:
            turn(w)
        out = None
        if a[:2] == ["ecs", "describe-services"]:
            s = w["services"][opt("--services")[-1]]
            n = sum(t["k"] == opt("--services")[-1] and t["status"] == "RUNNING" for t in w["tasks"].values())
            out = {"services": [{"status": "ACTIVE", "taskDefinition": s["td"], "desiredCount": s["desired"], "runningCount": n, "deploymentConfiguration": {"maximumPercent": int(os.environ.get("FAKE_MOST", os.environ.get("FAKE_MOST_LATE", "100") if (W / "calls").exists() and "update-service" in (W / "calls").read_text() else "100")), "minimumHealthyPercent": 0},
                                 "deployments": [{"status": "PRIMARY", "taskDefinition": s["td"], "desiredCount": s["desired"], "runningCount": n, "rolloutState": s["state"]}]}]}
        elif a[:2] == ["ecs", "describe-task-definition"]:
            out = {"taskDefinition": w["tds"][opt("--task-definition")]}
        elif a[:2] == ["ecs", "register-task-definition"]:
            td = json.loads(pathlib.Path(opt("--cli-input-json").removeprefix("file://")).read_text())
            old = [x for x in w["tds"].values() if x["family"] == td["family"]]
            for key in ("taskDefinitionArn", "revision", "status", "requiresAttributes", "compatibilities", "registeredAt", "registeredBy"):
                assert key not in td, f"ECS refuses {key}"
            assert {k: v for k, v in td.items() if k not in ("containerDefinitions", "cpu")} == {k: v for k, v in old[-1].items() if k in td and k not in ("containerDefinitions", "cpu")}, "something else changed"
            had, has = ({e["name"]: e["valueFrom"] for e in x["containerDefinitions"][0].get("secrets") or []} for x in (old[-1], td))
            assert {n: v for n, v in has.items() if n != "HELPER_KEYPAIR"} == {n: v for n, v in had.items() if n != "HELPER_KEYPAIR"}, "the secrets changed"
            arn = f"arn:aws:ecs:eu-west-2:0:task-definition/{td['family']}:{len(old) + 1}"
            w["tds"][arn] = {**td, "taskDefinitionArn": arn, "revision": len(old) + 1, "status": "ACTIVE", "registeredAt": 1, "compatibilities": ["EC2", "FARGATE"], "requiresAttributes": []}
            out = {"taskDefinition": w["tds"][arn]}
        elif a[:2] == ["ecs", "update-service"]:
            s = w["services"][opt("--service")[-1]]
            if (opt("--task-definition", s["td"]), int(opt("--desired-count", s["desired"]))) != (s["td"], s["desired"]):
                away(w, opt("--service")[-1])
            s["td"], s["desired"], s["state"] = opt("--task-definition", s["td"]), int(opt("--desired-count", s["desired"])), "IN_PROGRESS"
            out = {"service": {}}
        elif a[:2] == ["ecs", "list-tasks"]:
            want = (lambda t: t["status"] == "RUNNING") if opt("--desired-status") == "RUNNING" else (lambda t: t["status"] != "RUNNING")
            out = {"taskArns": [f"arn:task/{i}" for i, t in w["tasks"].items() if t["k"] == opt("--family")[-1] and want(t)][-20:]}
        elif a[:2] == ["ecs", "describe-tasks"]:
            ids = [x.rsplit("/", 1)[1] for x in a[a.index("--tasks") + 1:] if x.startswith("arn:task/")]
            out = {"tasks": [{"taskArn": f"arn:task/{i}", "taskDefinitionArn": w["tasks"][i]["td"], "lastStatus": w["tasks"][i]["status"]} for i in ids]}
        elif a[:2] == ["sts", "get-caller-identity"]:
            out = "0"
        elif a[:2] == ["s3api", "list-objects-v2"]:  # the bucket: the names in the world's list, or the folders under STANDIN_BUCKET (rehearsal)
            assert opt("--bucket") == "percolator-devnet-indexer-0", opt("--bucket")
            prefix, folder = opt("--prefix"), os.environ.get("STANDIN_BUCKET")
            there = os.path.isdir(os.path.join(folder, prefix)) if folder else prefix.rstrip("/") in w.get("copies", [])
            out = {"Contents": [{"Key": prefix + "0"}]} if there else {}
        elif a[:2] == ["ssm", "describe-parameters"]:
            name = opt("--parameter-filters").split("Values=")[1]
            out = [name] if name in w["parameters"] else []
        elif a[:2] == ["iam", "get-role-policy"]:
            out = {"PolicyDocument": w["policy"]}
        elif a[:2] == ["iam", "put-role-policy"]:
            assert (opt("--role-name"), opt("--policy-name")) == ("percolator-devnet-one-exec", "own-parameters-and-logs")
            w["policy"] = json.loads(opt("--policy-document"))
            out = ""
        elif a[:2] == ["logs", "filter-log-events"]:
            since = opt("--start-time")
            out = log_of(w, opt("--log-stream-names").rsplit("/", 1)[1], int(since) // 1000 if since else None)
        else:
            sys.exit(f"stand-in: {' '.join(a[:2])} is not known")
        save(w)
        print(out if opt("--output") == "text" else json.dumps(out))
    return 0


# ---- the Mac -------------------------------------------------------------------------------------------------------------------------------------
def launchctl(a):
    what, target = a[0], a[-1]
    name = target.rsplit("/", 1)[-1].removesuffix(".plist")
    with open(W / "mac", "a") as f:
        f.write(f"{what} {name}\n") if what != "print" and not os.environ.get("STANDIN_FAULT") else None  # what a step did, not what a test did to it
    off, job = W / f"off-{name}", W / f"job-{name}"
    if what == "disable":
        off.write_text("")
    elif what == "enable":
        off.unlink(missing_ok=True)
    elif what == "print":
        if not job.exists():
            return 113
        print(f"{name} = {{\n\tstate = running\n\tpid = {job.read_text()}\n}}")
    elif what == "bootout":
        if not job.exists():
            return 3
        pid = int(job.read_text())
        job_away(name)
        job.unlink()
        if not os.environ.get("FAKE_ROBOT_STAYS"):
            os.kill(pid, signal.SIGTERM)
    elif what == "kickstart":
        if not job.exists():
            return 113
        if "pushfeed2-p" in name:
            job_away(name)
        going = W / "restarted"  # the last server that was told to end so
        if "livetest-orders" in name:
            if going.exists() and running(int(going.read_text())):
                broken(f"{name} is restarted while the server before it still ends: two of them load at once")
            going.write_text(job.read_text())
            good = [i for i in range(3) if i != int(name[-1]) and fills(i)]
            if len(good) < 2 and fills(int(name[-1])):
                broken(f"{name} is restarted while of the others only {[i + 1 for i in good]} take orders by their public names: nothing would be filled")
        os.kill(int(job.read_text()), signal.SIGTERM)
        begin(name, job)
    elif what == "bootstrap":
        if off.exists():
            return 119  # "Service is disabled"
        if job.exists():
            return 37
        no = W / f"refuse-{name}"
        if no.exists() and int(no.read_text()) > 0:  # "5: Input/output error": the old job is not quite gone
            no.write_text(str(int(no.read_text()) - 1))
            return 5
        begin(name, job)
    return 0


def begin(name, job):
    m, o = re.search(r"pushfeed2-p(\d)$", name), re.search(r"livetest-orders(\d)$", name)
    if m or o:
        k = next((k for k, i in IDX.items() if i == int((m or o)[1])), None)
        if k and aws_signs(load(), k, *(("LIVE", "on") if m else ("ORDERS", "live"))):
            broken(f"the Mac's {name} starts while seat {k} can sign")
    own = os.environ.get("STANDIN_MAC_SERVER") if o else None  # a real server for the Mac's side
    said = plistlib.loads((W / f"home/Library/LaunchAgents/{name}.plist").read_bytes())["ProgramArguments"] if m else []
    bad = (W / "bad-robots").read_text().split() if (W / "bad-robots").exists() else []  # folders whose robot does not start
    if m and (said[2:] != [m[1]] or pathlib.Path(said[1]).parent.name in bad):  # pusher-run.sh takes its first word as the key's number, and ends if it is none (31 Dec, the Mac's own files)
        own, o = "/usr/bin/false", ["", m[1]]
    p = subprocess.Popen([own, o[1]] if own else [sys.executable, __file__, "robot", m[1] if m else name, str(W / "home/leanmig/svc/lean-devnet2/push/run")], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
    if m and mute(m[1]) and (W / f"mute-{m[1]}").read_text() == "once":  # a new start helps
        (W / f"mute-{m[1]}").unlink()
    job.write_text(str(p.pid))
    if m or o:
        with open(W / f"pids-{name}", "a") as f:
            f.write(f"{p.pid}\n")
    if o and not m:
        (W / f"runs-{o[1]}").write_text((W / f"home/leanmig/lanes/live-test-1225/svc/run/orders-bundle.{o[1]}").read_text())


def robot(n, d):
    """what a robot of the Mac shows of itself; for the feed only the process"""
    landed = 0
    if "livetest-orders" in n and os.environ.get("FAKE_SLOW_END"):  # it takes a moment to end, and still answers
        signal.signal(signal.SIGTERM, lambda *_: (time.sleep(1), os._exit(0)))
    while True:
        landed += not mute(n)
        if n.isdigit():
            log = pathlib.Path(d).parent / "logs" / f"p{n}.log"
            log.parent.mkdir(exist_ok=True)
            log.with_suffix(f".{os.getpid()}").write_text(time.strftime("%Y-%m-%dT%H:%M:%S.000Z", time.gmtime(time.time() - 3600 * mute(n))) + " PFP LAND sig=abc slot=9 market=A\n")  # mute: an hour ago
            os.replace(log.with_suffix(f".{os.getpid()}"), log)
            f = pathlib.Path(d) / f"health-p{n}.json"
            f.with_suffix(f".{os.getpid()}").write_text(json.dumps({"dryRun": False, "txLanded": landed, "payerLamports": 1_200_000_000, "tokens": {"served": json.loads((W / "held.json").read_text()) if (W / "held.json").exists() else HELD}}))
            os.replace(f.with_suffix(f".{os.getpid()}"), f)
        time.sleep(0.05)


if __name__ == "__main__":
    kind, rest = sys.argv[1], sys.argv[2:]
    if kind == "robot":
        robot(*rest)
    change = kind == "launchctl" and rest[0] != "print" or rest[:1] == ["ecs"] and rest[1].startswith(("update", "register"))
    if os.environ.get("FAKE_LOST") and kind == "aws" and (W / "lost").exists() and (W / "lost").read_text() == "0":
        sys.exit("Could not connect to the endpoint URL")  # AWS is out of reach since the caller's n-th change; what was asked for goes on there
    code = aws(rest) if kind == "aws" else launchctl(rest)
    if os.environ.get("FAKE_LOST") and kind == "aws" and change:
        (W / "lost").write_text(str(int((W / "lost").read_text()) - 1))
    if os.environ.get("FAKE_CUT") and change:
        n = int((W / "cut").read_text()) - 1  # the caller is killed right after its n-th change, and never sees the answer
        (W / "cut").write_text(str(n))
        if n == 0:
            os.kill(os.getppid(), signal.SIGKILL)
    sys.exit(code)
