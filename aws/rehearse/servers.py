#!/usr/bin/env python3
"""The order servers' move from the Mac to the seats and back, rehearsed on a GitHub runner: the real ecs.py; on both sides the real servers, relay and feed of the
new image, which know each other by their keys; the seats as in robots.py, robots signing. Stand-ins: ECS and its logs, launchctl, Cloudflare (a name is a port of
this runner that leads to the Mac's side or to a seat), the Mac's robot 0. Not in it: an order (the chain copy has only the price program; percolator-lean's
rows fill orders with these servers) and file 35 on the Mac's side (its mixed rows have it).
usage: servers.py NEW_IMAGE OUT [kill]   kill: servers-live is killed half way, for a once the Mac's server is off, for b once its name points to AWS; then servers-back
(docker, sudo, node with litesvm at $LITESVM_AT)"""
import json, os, pathlib, re, subprocess, sys, threading, time, urllib.request

if os.environ.get("GITHUB_ACTIONS") != "true":
    sys.exit("only on a GitHub runner")
ROOT = pathlib.Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "aws/scripts"))
import ecs_test as E

IMAGE, OUT, KILL = sys.argv[1], pathlib.Path(sys.argv[2]).resolve(), sys.argv[3:] == ["kill"]
OUT.mkdir(parents=True, exist_ok=True)
began, table = time.time(), []
PEERS = [f"ws://127.0.0.1:1900{n}" for n in (1, 2, 3)]
LT = "home/leanmig/lanes/live-test-1225/svc/run"


def sh(*a, **k):
    return subprocess.run(a, check=True, capture_output=True, text=True, **k).stdout


def say(text):
    print(f"[{time.time() - began:5.0f}s] {text}", flush=True)


def get(url):
    try:
        return json.load(urllib.request.urlopen(url, timeout=4))
    except (OSError, ValueError):
        return None


def chain(path=""):
    return get(f"http://127.0.0.1:18899/{path}")


log = open(OUT / "chain.log", "w")
node = subprocess.Popen(["node", str(ROOT / "aws/rehearse/chain.mjs"), str(OUT)], stdout=log, stderr=log)
m = E.Move("test_the_emergency_stop")
m.limit = 1800
m.setUp()


def step(*args, want=0):
    t = time.time()
    code, text = m.step(*args)
    say(f"ecs.py {' '.join(args)} -> exit {code}, {time.time() - t:.0f} s\n" + "\n".join("      " + l for l in text.strip().splitlines()))
    assert code == want, f"exit {code}, not {want}"
    return text


def world():
    return json.loads((m.w / "ecs.json").read_text())


def task(k):
    return next(i for i, t in reversed(list(world()["tasks"].items())) if t["k"] == k)


def logs(k):
    r = subprocess.run(["docker", "logs", task(k)], capture_output=True, text=True)
    return r.stdout + r.stderr


def until(what, f, minutes):
    end = time.time() + 60 * minutes
    while time.time() < end:
        x = f()
        if x:
            return x
        assert node.poll() is None, "the chain copy ended"
        time.sleep(3)
    say("the servers show: " + "; ".join("nothing" if not x else f"{x['idx']}: ws {x['ws']}, peers {x['peers']}, markets {len(x['markets'])}, fresh {sum(1 for y in x['markets'] if (y.get('priceAgeMs') or 99_999) < 20_000)}" for x in pages()))
    raise AssertionError(f"not in {minutes} minutes: {what}")


def tick():
    for k in "ab":
        sh(sys.executable, str(ROOT / "aws/scripts/standin_ecs.py"), "aws", "ecs", "describe-services", "--services", f"percolator-devnet-seat-{k}", env=m.env)


def lctl(*a):
    subprocess.run([sys.executable, str(ROOT / "aws/scripts/standin_ecs.py"), "launchctl", *a], env=m.env, check=True)


def pages():
    """the three servers behind their public names"""
    return [get(f"http://127.0.0.1:1900{n}/") for n in (1, 2, 3)]


def good(x, least=1):
    return bool(x) and x["ws"] != "down" and sum(1 for y in x["markets"] if (y.get("priceAgeMs") or 99_999) < 20_000) >= least


def landed(n):
    return chain()["posts"][keys[n]["pub"]]["landed"]


few, ending = [], False


def watch():
    """how long fewer than two servers that hear another one, have fresh prices for nearly all markets and are past their first 14 slots were there: nothing is filled then"""
    since, first = None, {n: 0 for n in range(3)}  # the slot from which on a server has been good
    while not ending:
        n = 0
        for i, x in enumerate(pages()):
            if good(x, 0.9 * most) and x["peers"] >= 1:
                n += int(x["slot"]) - first.setdefault(i, int(x["slot"])) >= 14
            else:
                first.pop(i, None)
        if n < 2:
            since = since or time.time()
        elif since:
            few.append((round(since - began), round(time.time() - since, 1)))
            since = None
        time.sleep(0.5)
    if since:
        few.append((round(since - began), round(time.time() - since, 1)))


NAMES = """
const net = require("net"), fs = require("fs"), [w] = process.argv.slice(1);
for (const n of [1, 2, 3]) net.createServer((a) => {
  let to = "mac"; try { to = fs.readFileSync(`${w}/dns-${n}`, "utf8").trim(); } catch {}
  const b = net.connect(to.startsWith("aws") ? 25850 + n : 24850 + n, "127.0.0.1"); a.pipe(b).pipe(a);
  for (const x of [a, b]) x.on("error", () => { a.destroy(); b.destroy(); }).on("close", () => { a.destroy(); b.destroy(); });
}).listen(19000 + n, "0.0.0.0");
"""
# each side has a network of its own, in which the stand-in nodes and the public names are on 127.0.0.1; its servers' ports lead out of it
NET = ("const n=require('net'),f=(p,h,q,on)=>n.createServer(a=>{const b=n.connect(q,h);a.pipe(b).pipe(a);for(const x of [a,b])x.on('error',()=>{a.destroy();b.destroy()}).on('close',()=>{a.destroy();b.destroy()})}).listen(p,on);"
       "for(const p of [18897,18898,18901,18902,18903,19001,19002,19003])f(p,'host.docker.internal',p,'127.0.0.1');for(const p of [24851,24852,24853])f(p+10000,'127.0.0.1',p,'0.0.0.0')")
names = None
try:
    until("the chain copy is up", lambda: "chain copy:" in (OUT / "chain.log").read_text(), 4)
    keys = json.loads((OUT / "keys.json").read_text())
    (OUT / "keys.json").unlink()
    names = subprocess.Popen(["node", "-e", NAMES, str(m.w)], stdout=log, stderr=log)
    gz = "import base64,gzip,sys;print(base64.b64encode(gzip.compress(open(sys.argv[1],'rb').read(),9,mtime=0)).decode())"
    manifest, more = (sh(sys.executable, "-c", gz, str(ROOT / f"hosts/manifest/devnet2/stack-manifest.{x}public.json")).strip() for x in ("", "earlier."))
    tfvars = (ROOT / "aws/devnet/devnet.tfvars").read_text()
    first = re.search(r'PFP_FIRST_FEEDS = "([^"]+)"', tfvars)[1]
    runs = re.search(r'\ba = \{.*?image = "([^"]+@sha256:[0-9a-f]{64})"', tfvars)[1]  # what the seats run today: the move begins on it
    if not KILL:
        for left in (2, 1, 0):  # the registry may fail once
            r = subprocess.run(["docker", "pull", "-q", runs], capture_output=True, text=True)
            if r.returncode == 0:
                break
            say(f"docker pull failed: {r.stderr.strip()[-300:]}")
            assert left, "the image that runs today could not be pulled"
            time.sleep(20)
    nodes = json.dumps([{"url": f"http://127.0.0.1:{p}/"} for p in (18901, 18902, 18903)])
    (m.w / "secrets").mkdir()
    for f in E.FILES:  # robot-image takes them from its checkout
        (m.root / f).write_text((ROOT / f).read_text())
    for n in (1, 2):  # the robots have moved: the Mac's are out
        for what in ("disable", "bootout"):
            lctl(what, f"gui/1/com.percolator.pushfeed2-p{n}")
    for n in range(3):
        lctl("bootout", f"gui/1/com.percolator.livetest-orders{n}")
    w = world()
    w["tasks"] = {}
    del w["services"]["e"]
    for i, k in ((1, "a"), (2, "b")):
        (m.w / f"secrets/seat-{k}-keypair").write_text(keys[i]["text"])
        box = w["tds"][w["services"][k]["td"]]["containerDefinitions"][0]
        box["image"] = E.IMG + (E.NEW if KILL else E.OLD)  # robot-image takes them from the one to the other
        box["linuxParameters"] = {"capabilities": {"add": [], "drop": ["AUDIT_WRITE", "FSETID", "MKNOD", "NET_BIND_SERVICE", "NET_RAW", "SETFCAP", "SETPCAP", "SYS_CHROOT"]}}
        box["environment"] = [{"name": n, "value": v} for n, v in {
            "ROLE": "seat", "SEAT_IDX": str(i), "SET_KEYS": ",".join(x["pub"] for x in keys), "LIVE": "on", "ORDERS": "dry", "ORDERS_PEERS": ",".join(PEERS), "MANIFEST_GZ_B64": manifest, "MANIFEST_MORE_GZ_B64": more,
            "SEAT_KEEP_DIR": "/keep", "SEAT_COPY_DIR": "/copy", "PUSHFEED_PUBKEY": keys[i]["pub"], "DENY_PUBKEYS": keys[0]["pub"], "GW_UPSTREAMS": "http://127.0.0.1:18897;rate=1.9", "GW_RATE": "1.9",
            "PFP_TICK_PHASE_MS": str(3333 * i), "ROBOT_PROVIDERS": nodes, "FEED_PROVIDERS": nodes, "PFP_MAX_TOKENS": "100", "PFP_FIRST_FEEDS": first,
            "ORDERS_WSS": "ws://127.0.0.1:18898", "ORDERS_WSS_PAID": "ws://127.0.0.1:18898/paid?api-key="}.items()]
        box["secrets"] += [{"name": n, "valueFrom": f"arn:aws:ssm:x/{f}"} for n, f in (("RPC_URLS", "rpc"), ("ORDERS_WS_KEY", "ws"))]
        for d in ("keep", "copy"):
            sh("sudo", "install", "-d", "-m", "0700", "-o", "10006", "-g", "10006", f"{m.w}/disk-{k}-{d}")
    for name, ports in (("net-a", ["-p", "25852:34852"]), ("net-b", ["-p", "25853:34853"]), ("net-m", [x for p in (24851, 24852, 24853) for x in ("-p", f"{p}:{p + 10000}")])):
        # the relay knows the paid node only by its real name: here nobody is behind it, so it takes the free one
        sh("docker", "run", "-d", "--name", name, "--add-host", "host.docker.internal:host-gateway", "--add-host", "devnet.helius-rpc.com:127.0.0.1", *ports, "--entrypoint", "node", IMAGE, "-e", NET)
    (m.w / "secrets/rpc").write_text("http://127.0.0.1:18898/?api-key=rehearsal-0123456789")
    (m.w / "secrets/ws").write_text("rehearsal-ws-0123456789")
    (m.w / "ecs.json").write_text(json.dumps(w))
    m.env |= {"STANDIN_DOCKER": "1", "STANDIN_IMAGES": json.dumps({E.OLD: runs, E.NEW: IMAGE}), "STANDIN_MAC_SERVER": str(m.w / "mac-server.sh"), "STEP_WAIT": "1", "ECS_LANDS": "60",
              "STEP_PUBLIC": "http://127.0.0.1:1900{n}/", "STEP_MAC": "http://127.0.0.1:{port}/", "ECS_PEERS": ",".join(PEERS)}
    inside_of = lambda image: json.loads(sh("docker", "image", "inspect", image))[0]["Config"]["Labels"]
    has = inside_of(IMAGE)
    E.Web.robot, E.Web.servers = has["perc.price.sha"], has["perc.orders.sha"]
    E.Web.labels = {} if KILL else {"1": inside_of(runs)}
    chain("refuse")
    say("the seats: robots sign, order servers dry")
    tick()
    until("robot 1 has its list", lambda: subprocess.run(["sudo", "test", "-s", f"{m.w}/disk-a-keep/user-feeds.json"]).returncode == 0 and "sup: orders started" in logs("a"), 6)

    # the Mac's side from the seat's own settings: relay, feed and three servers of the image, each a container, all in one network
    mac = m.w / "mac-side"  # "mac" is the stand-in's own list of launchctl calls
    mac.mkdir()
    (mac / "user-feeds.json").write_text(sh("sudo", "cat", f"{m.w}/disk-a-keep/user-feeds.json"))
    inside = lambda uid, cmd: sh("docker", "exec", "-u", f"{uid}:{uid}", task("a"), "sh", "-c", cmd)
    for f in ("providers-feed.json", "stack-manifest.public.json", "stack-manifest.earlier.public.json", "orders.json"):
        (mac / f).write_text(inside(10006, f"cat /run/sup/config/{f}"))
    pid = {p: json.loads(sh("docker", "exec", task("a"), "cat", "/run/sup/status.json"))[p]["pid"] for p in ("feed", "shim")}
    env = {p: dict(x.split("=", 1) for x in inside(uid, f"tr '\\0' '\\n' < /proc/{pid[p]}/environ").splitlines() if "=" in x) for p, uid in (("feed", 10006), ("shim", 10009))}
    env["shim"] |= {"UP": "http://127.0.0.1:18898", "LISTS": "/tmp/lists.json"}
    env["shim"].pop("WSS_KEY")
    env["feed"] |= {"OF_PROVIDERS": "/mac/providers-feed.json", "OF_MANIFEST": "/mac/stack-manifest.public.json,/mac/stack-manifest.earlier.public.json", "OF_FEEDS": "/mac/user-feeds.json", "OF_MARKETS": "/mac/markets.json"}
    for p, d, cmd in (("shim", "/app/orders", ["shim.mjs"]), ("feed", "/app/price", ["--import", "tsx/esm", "src/lean-orders-feed.ts"])):
        (mac / f"{p}.env").write_text("".join(f"{a}={b}\n" for a, b in env[p].items()))
        sh("docker", "run", "-d", "--init", "--name", f"mac-{p}", "--network", "container:net-m", "--env-file", str(mac / f"{p}.env"), "-v", f"{mac}:/mac", "-w", d, "--entrypoint", "node", IMAGE, *cmd)
    until("the Mac's feed knows the markets", lambda: (mac / "markets.json").exists(), 4)
    cfg = {a: b for a, b in json.loads((mac / "orders.json").read_text()).items() if a not in ("wssKeyFile", "wssPaid", "wssMore", "memory")}
    for n in range(3):
        (mac / f"key{n}.json").write_text(keys[n]["text"])
        (mac / f"cfg{n}.json").write_text(json.dumps({**cfg, "idx": n, "port": 24851 + n, "keys": [x["pub"] for x in keys], "keyFile": f"/mac/key{n}.json", "markets": "/mac/markets.json", "rpc": "http://127.0.0.1:24870"}))
    # what orders.sh does on the Mac: the others are on this machine, or where orders-extra says
    (m.w / "mac-server.sh").write_text(f"""#!/bin/bash
n=$1; while [ -n "$(docker ps -q -f name=mac-orders$n-)" ]; do sleep 0.2; done
python3 -I - "$n" <<'P'
import json, re, sys
n = sys.argv[1]; c = json.load(open("{mac}/cfg" + n + ".json")); x = json.load(open("{m.w}/{LT}/orders-extra." + n + ".json")).get("peers")
c["peers"] = [re.sub(r"^wss://devnet-price-(\\d).*", r"ws://127.0.0.1:1900\\1", p) for p in x] if x else [f"ws://127.0.0.1:{{p}}" for p in (24851, 24852, 24853)]
json.dump(c, open("{mac}/s" + n + ".json", "w"))
P
exec docker run --rm --init --name "mac-orders$n-$$" --network container:net-m -v {mac}:/mac -e CFG=/mac/s$n.json -w /app/orders --entrypoint node {IMAGE} orders-server.mjs >> {OUT}/mac-orders$n.log 2>&1
""")
    (m.w / "mac-server.sh").chmod(0o755)
    for n in range(3):
        lctl("bootstrap", "gui/1", str(m.agents / f"com.percolator.livetest-orders{n}.plist"))
    until("the Mac's three servers trade", lambda: all(good(x, 100) and x["peers"] == 2 for x in pages()), 8)
    most = min(len(x["markets"]) for x in pages())
    say(f"the Mac's three servers hear each other, {most} markets")
    until("both robots of the seats post", lambda: all(landed(n) > 3 for n in (1, 2)), 4)
    if not KILL:
        kept = lambda: ([sh("sudo", "cat", f"{m.w}/disk-{k}-keep/lut.json") for k in "ab"], [set(json.loads(sh("sudo", "cat", f"{m.w}/disk-{k}-keep/user-feeds.json"))["served"]) for k in "ab"])
        had = kept()
        step("robot-image", E.NEW)  # while both sign: one after the other
        has = kept()
        say(f"from {runs[-64:][:8]} to the new image: places {[len(x) for x in had[1]]}, now {[len(x) for x in has[1]]}")
        assert has[0] == had[0], "a new image made another lookup table"
        assert all(a <= b for a, b in zip(had[1], has[1])), "a new image lost a place"
    until("both seats have said how their servers are", lambda: all(re.search(r"sup: price server slot=\d+ peers=0 markets=(\d{3})", logs(k)) for k in "ab"), 12)
    threading.Thread(target=watch, daemon=True).start()

    mine = lambda: [("aws" if (m.w / f"dns-{n}").exists() and (m.w / f"dns-{n}").read_text().startswith("aws") else "mac", (x or {}).get("idx"), (x or {}).get("peers")) for n, x in zip((1, 2, 3), pages())]
    if KILL:
        for k, n, what, there in (("a", 1, "the Mac's server is off", lambda: not (m.w / "job-com.percolator.livetest-orders1").exists()), ("b", 2, "its name points to AWS", lambda: mine()[2][0] == "aws")):
            p = subprocess.Popen([sys.executable, str(m.root / "aws/scripts/ecs.py"), "servers-live", k], env=m.env, stdout=log, stderr=log)
            while not there():
                assert p.poll() is None, f"servers-live {k} ended by itself, exit {p.returncode}"
                time.sleep(0.05)
            p.kill()
            p.wait()
            say(f"servers-live {k} killed when {what}: {mine()}")
            t = time.time()
            step("servers-back", k)
            table.append((f"order server {n + 1} back after a kill when {what}", f"{time.time() - t:.0f} s"))
            until("all three on the Mac", lambda: all(good(x, 0.9 * most) and x["peers"] == 2 for x in pages()), 3)
            say(f"moments with fewer than two servers that trade: {few}")
            assert mine() == [("mac", n, 2) for n in range(3)] and not few, (mine(), few)
        was = [landed(n) for n in (1, 2)]
        until("the seats' robots go on", lambda: all(landed(n) > a + 2 for n, a in zip((1, 2), was)), 4)
    else:
        for k, n in (("a", 1), ("b", 2)):
            text = step("servers-live", k)
            table.append((f"order server {n + 1} moves to AWS", re.search(r"signs on AWS, (.*?)\. Now", text)[1]))
            assert mine()[n] == ("aws", n, 2), mine()
        assert mine() == [("mac", 0, 2), ("aws", 1, 2), ("aws", 2, 2)], mine()
        say(f"two servers on AWS, one on the Mac: {mine()}; moments with fewer than two servers that trade (second, how long): {few}")
        assert not few, few
        was = [landed(n) for n in (1, 2)]
        until("the seats' robots go on", lambda: all(landed(n) > a + 2 for n, a in zip((1, 2), was)), 3)

        step("stop")
        until("nothing trades after the emergency stop", lambda: sum(bool(x) for x in pages()) == 1, 1)
        n0 = len(few)
        step("start")
        until("all three again", lambda: all(good(x, 0.9 * most) and x["peers"] == 2 for x in pages()), 5)
        time.sleep(2)
        say(f"stop and start: {few}")
        del few[:]
        for k, n in (("b", 2), ("a", 1)):
            t = time.time()
            step("servers-back", k)
            table.append((f"order server {n + 1} back to the Mac", f"{time.time() - t:.0f} s"))
            assert mine()[n][:2] == ("mac", n), mine()
        until("all three on the Mac", lambda: all(good(x, 0.9 * most) and x["peers"] == 2 for x in pages()), 3)
        say(f"on the way back, moments with fewer than two servers that trade: {few}")
        assert mine() == [("mac", n, 2) for n in range(3)], mine()
        assert not few, few

        # the way back of a release: the image of before, its servers beside the Mac's new one
        t = time.time()
        step("mac-server", "1")
        table.append(("order server 1 started anew on the Mac", f"{time.time() - t:.0f} s"))
        step("robot-image", E.OLD)
        until("both seats have said how their servers are", lambda: all(re.search(r"sup: price server slot=\d+ peers=0 markets=(\d{3})", logs(k)) for k in "ab"), 12)
        for k, n in (("a", 1), ("b", 2)):
            text = step("servers-live", k)
            table.append((f"order server {n + 1} of the image before moves to AWS", re.search(r"signs on AWS, (.*?)\. Now", text)[1]))
        until("old and new hear each other", lambda: mine() == [("mac", 0, 2), ("aws", 1, 2), ("aws", 2, 2)], 3)
        say(f"the image of before beside the Mac's new server: {mine()}; moments with fewer than two servers that take orders: {few}")
        assert not few, few

        # and from there the first steps of a release: the signing servers of the image before come to the Mac's new file
        for k, n in (("b", 2), ("a", 1)):
            t = time.time()
            step("servers-back", k)
            table.append((f"order server {n + 1} of the image before back to the Mac", f"{time.time() - t:.0f} s"))
        until("all three on the Mac", lambda: mine() == [("mac", n, 2) for n in range(3)], 3)
        say(f"moments with fewer than two servers that take orders: {few}")
        assert not few, few
    step("look")
    assert not (m.w / "broken").exists()
    for k in "ab":
        assert not re.search(r"ALERT devnet-one(?!.*(no other price server|fresh price))", logs(k)), [l for l in logs(k).splitlines() if "ALERT" in l][:5]
    rows = [f"- {a}: {b}" for a, b in table]
    say(f"VERIFIED: the order servers' {'way back after a kill' if KILL else 'move and the way back'}, with the real image on both sides\n" + "\n".join(rows))
    if os.environ.get("GITHUB_STEP_SUMMARY"):
        with open(os.environ["GITHUB_STEP_SUMMARY"], "a") as f:
            f.write("\n".join([f"## Order servers: rehearsed{', killed half way' if KILL else ''}", *rows, ""]))
finally:
    ending = True
    (OUT / "keys.json").unlink(missing_ok=True)
    try:
        ours = list(world()["tasks"])
    except (OSError, ValueError):
        ours = []
    ours += ["net-a", "net-b", "net-m", "mac-shim", "mac-feed", *sh("docker", "ps", "-a", "--format", "{{.Names}}", "-f", "name=mac-orders").split()]
    for i in ours:
        r = subprocess.run(["docker", "logs", i], capture_output=True, text=True)
        if r.returncode == 0:
            (OUT / f"{i}.log").write_text(r.stdout + r.stderr)
            subprocess.run(["docker", "rm", "-f", i], capture_output=True)
    for p in (node, names):
        if p:
            p.terminate()
    subprocess.run(["sudo", "chown", "-R", str(os.getuid()), str(m.w)])
    m.doCleanups()
