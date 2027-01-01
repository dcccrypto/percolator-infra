#!/usr/bin/env python3
"""The three price robots and the three orders feeds, moved to another version one at a time and back again, rehearsed on a GitHub runner.
Real: the price program with the feeds of devnet (chain.mjs, with devnet's slot rate), the seats' images (the one they run and the new one) as containers
with their disks, the Mac's robot and feed from the source of the Mac's version and of the new one, on the same state files.
Stand-ins: ECS and launchd (a robot is stopped and started here by docker), the providers (one free mainnet node under three addresses).
Not here: the order servers, the Mac's gateway and relay.
usage: three.py NEW_IMAGE OUT MAC_OLD_SRC   (docker, sudo, node with litesvm at $LITESVM_AT). About 45 minutes.
Only on a GitHub runner: it opens ports and starts containers, and the Mac serves the public."""
import json, os, pathlib, re, subprocess, sys, threading, time, traceback, urllib.request

if os.environ.get("GITHUB_ACTIONS") != "true":
    sys.exit("only on a GitHub runner")
ROOT = pathlib.Path(__file__).resolve().parents[2]
NEW, OUT, OLD_SRC = sys.argv[1], pathlib.Path(sys.argv[2]).resolve(), pathlib.Path(sys.argv[3]).resolve()
OLD = "ghcr.io/dcccrypto/percolator-devnet-one@sha256:c57e40bc473420119c590e2cfd1e5835c8d63b8a10081f16a65e41ef59ad8c0a"  # what the seats run
OUT.mkdir(parents=True, exist_ok=True)
W = OUT / "work"
W.mkdir()
began, UG = time.time(), f"{os.getuid()}:{os.getgid()}"
problems, table, ages, mine, count = [], [], [], [], {}


def sh(*a, check=True):
    r = subprocess.run(a, capture_output=True, text=True)
    if check and r.returncode:
        raise RuntimeError(f"{' '.join(a[:6])}: {r.stderr[-400:]}")
    return r.stdout


def say(text):
    print(f"[{time.time() - began:5.0f}s] {text}", flush=True)


def check(ok, text):
    if not ok:
        problems.append(text)
        say("NOT GOOD: " + text)
    return ok


def chain():
    return json.load(urllib.request.urlopen("http://127.0.0.1:18899/", timeout=10))


def until(what, f, minutes, every=5):
    end = time.time() + 60 * minutes
    while time.time() < end:
        x = f()
        if x:
            return x
        assert node.poll() is None, "the chain copy ended"
        time.sleep(every)
    raise AssertionError(f"not in {minutes} minutes: {what}")


def end(name):
    """stops a container of this script and keeps what it wrote"""
    r = subprocess.run(["docker", "logs", name], capture_output=True, text=True)
    if r.returncode:
        return
    count[name] = count.get(name, 0) + 1
    sh("docker", "stop", "-t", "60", name, check=False)
    r = subprocess.run(["docker", "logs", name], capture_output=True, text=True)
    (OUT / f"{name}-{count[name]}.log").write_text(r.stdout + r.stderr)
    sh("docker", "rm", "-f", name)


def run(name, args):
    end(name)
    mine.append(name)
    sh("docker", "run", "-d", "--name", name, *args)


def logs(name):
    r = subprocess.run(["docker", "logs", name], capture_output=True, text=True)
    return r.stdout + r.stderr


# ---- the seats -------------------------------------------------------------------------------------------------------------------------------
def seat(k, new):
    i = 1 if k == "a" else 2
    env = {"ROLE": "seat", "SEAT_IDX": str(i), "SET_KEYS": ",".join(x["pub"] for x in keys), "LIVE": "on", "ORDERS": "dry", "ORDERS_PEERS": ",".join(["ws://127.0.0.1:1"] * 3),
           "MANIFEST_GZ_B64": packed["stack-manifest.public.json"], "MANIFEST_MORE_GZ_B64": packed["stack-manifest.earlier.public.json"],
           "SEAT_KEEP_DIR": "/keep", "SEAT_COPY_DIR": "/copy", "PUSHFEED_PUBKEY": keys[i]["pub"], "DENY_PUBKEYS": keys[0]["pub"], "GW_UPSTREAMS": "http://127.0.0.1:18897;rate=1.9", "GW_RATE": "1.9",
           "PFP_TICK_PHASE_MS": str(3333 * i), "ROBOT_PROVIDERS": nodes, "FEED_PROVIDERS": nodes, "PFP_MAX_TOKENS": "100", "PFP_FIRST_FEEDS": first,
           "ORDERS_WSS": "ws://127.0.0.1:18898", "ORDERS_WSS_PAID": "ws://127.0.0.1:18898/paid?api-key=", "PUSHFEED_KEYPAIR": keys[i]["text"],
           "RPC_URLS": "http://127.0.0.1:18898/?api-key=rehearsal-0123456789", "ORDERS_WS_KEY": "rehearsal-ws-0123456789"}
    f = W / f"env-{k}"
    f.write_text("".join(f"{n}={v}\n" for n, v in env.items()))
    drop = [x for c in ("AUDIT_WRITE", "FSETID", "MKNOD", "NET_BIND_SERVICE", "NET_RAW", "SETFCAP", "SETPCAP", "SYS_CHROOT") for x in ("--cap-drop", c)]
    run(f"seat-{k}", ["--network", f"container:net-{k}", "--read-only", *drop, "--cpus", "0.5", "--memory", "2048m", "--env-file", str(f), "--tmpfs", "/data:mode=0755", "--tmpfs", "/run/sup:mode=0755",
                      "--tmpfs", "/tmp:mode=0755", "-v", f"{W}/disk-{k}-keep:/keep", "-v", f"{W}/disk-{k}-copy:/copy", NEW if new else OLD])
    f.unlink()


def kept(k, name):
    return sh("sudo", "cat", f"{W}/disk-{k}-keep/{name}", check=False)


# ---- the Mac's robot and feed: its source and the image's installed packages, on files that stay ----------------------------------------------
def mac(name, new, script, env):
    f = W / f"env-{name}"
    f.write_text("".join(f"{n}={v}\n" for n, v in env.items()))
    src = [] if new else ["-v", f"{OLD_SRC}:/app/price/src:ro"]
    run(name, ["--network", "host", "--user", UG, "--env-file", str(f), "-v", f"{W}/mac:/d", *src, "-w", "/app/price", "--entrypoint", "node", NEW, "--import", "tsx/esm", *script])
    f.unlink()


def robot0(new):
    mac("robot0", new, ["src/lean-pushfeed-pusher.ts", "--live"], {
        "PFP_RPC_URL": "http://127.0.0.1:18898", "PFP_EXPECT_GENESIS": man["genesisHash"], "PFP_PROGRAM_ID": man["programs"]["push_feed"]["id"], "PFP_SET": man["singletons"]["pushSet"],
        "PFP_RELAY_PROGRAM": man["programs"]["feed_relay"]["id"], "PFP_CORE_PROGRAM": man["programs"]["percolator"]["id"], "PFP_MANIFEST": manifests, "PFP_KEYPAIR": "/d/key",
        "PFP_PROVIDERS": "/d/providers.json", "PFP_TICK_MS": "10000", "PFP_TICK_PHASE_MS": "0", "PFP_USER_FEEDS_MS": "3000", "PFP_USER_FEEDS_STATE": "/d/user-feeds.json",
        "PFP_USER_FEEDS_COPY": "/d/second.json", "PFP_MAX_TOKENS": "100", "PFP_FIRST_FEEDS": first, "PFP_PUBLIC_FILE": "/d/tokens.json", "PFP_LUT_FILE": "/d/lut.json",
        "PFP_ARCHIVE_DIR": "/d/archive", "PFP_HEALTH_FILE": "/d/health.json", "PFP_LOW_BALANCE_SOL": "0.05"})


def feed0(new):
    mac("feed0", new, ["src/lean-orders-feed.ts"], {
        "OF_RPC_URL": "http://127.0.0.1:18898", "OF_PROVIDERS": "/d/providers.json", "OF_MANIFEST": manifests, "OF_FEEDS": "/d/user-feeds.json", "OF_MARKETS": "/d/markets.json", "OF_PORT": "24860"})


# ---- what is read ----------------------------------------------------------------------------------------------------------------------------
TICKS = ('const got={};let rest="";try{const r=await fetch("http://127.0.0.1:24860/ticks",{signal:AbortSignal.timeout(9000)});for await(const d of r.body){const l=(rest+Buffer.from(d)).split("\\n");'
         'rest=l.pop();for(const x of l){const t=JSON.parse(x);if(Date.now()-t.at<12000)got[t.m]=Number(t.capUsd)/1e6}}}catch{}console.log(JSON.stringify(got))')


def feed(name):
    """market -> the limit of a side in USD, for every market with a price of the last 12 s"""
    box = "feed0" if name == "mac" else f"seat-{name}"
    out = sh("docker", "exec", box, "node", "--input-type=module", "-e", TICKS, check=False).strip()
    return json.loads(out.splitlines()[-1]) if out else {}


def feeds():
    got, out = {}, ["mac", "a", "b"]
    ts = [threading.Thread(target=lambda n=n: got.__setitem__(n, feed(n))) for n in out]
    for t in ts:
        t.start()
    for t in ts:
        t.join()
    return got


def places(n):
    text = (W / "mac/user-feeds.json").read_text() if n == 0 else kept("a" if n == 1 else "b", "user-feeds.json")
    try:
        return sorted(json.loads(text)["served"])
    except (ValueError, KeyError):
        return []


def lut(n):
    text = (W / "mac/lut.json").read_text() if n == 0 else kept("a" if n == 1 else "b", "lut.json")
    return json.loads(text)["address"]


def posts():
    p = chain()["posts"]
    return [p[k["pub"]] for k in keys]


def sample():
    """the ages that the sampler has written, in slots, of the feeds that are watched"""
    for l in logs("ages").splitlines():
        if l.startswith("{"):
            yield json.loads(l)


def oldest(since, upto=None):
    worst = (0, "", 0)
    for s in sample():
        if s["t"] >= since and (upto is None or s["t"] <= upto):
            for k, a in s.get("ages", {}).items():
                if k in watched and a > worst[0]:
                    worst = (a, k[:8], s["t"] - since)
    return worst


# ---- a phase: a step, then three minutes (or `seconds`) of looking ----------------------------------------------------------------------------
def phase(name, step=None, seconds=150):
    since, before = time.time(), posts()
    say(f"==== {name}")
    if step:
        step()
    n0 = posts()
    for n in range(3):  # each robot lands again, also the one that was just started
        until(f"{name}: robot {n} posts", lambda: posts()[n]["landed"] >= n0[n]["landed"] + 2, 8)
    back = time.time() - since
    time.sleep(seconds)
    after, f, moved = posts(), feeds(), []
    for n in range(3):
        check(after[n]["failed"] == before[n]["failed"], f"{name}: robot {n} had a post refused: {after[n]['why']}")
        check(lut(n) == luts[n], f"{name}: robot {n} made another lookup table")
        lost_places, more = set(base_places[n]) - set(places(n)), set(places(n)) - set(base_places[n])  # a feed launched meanwhile is no fault
        check(not lost_places, f"{name}: robot {n} lost the places of {len(lost_places)} feeds")
        if more:
            say(f"   robot {n} serves {len(more)} feed(s) launched since the start")
    for who, got in f.items():
        gone = [m for m in base[who] if m not in got]
        shut = [m for m, c in got.items() if c == 0 and base[who].get(m, 1) != 0]
        check(not gone, f"{name}: feed {who} has no fresh price for {len(gone)} of {len(base[who])} markets")
        check(not shut, f"{name}: feed {who} gives no room on {len(shut)} markets that had some")
        low = [m for m, c in got.items() if m in base[who] and base[who][m] > 0 and c < 0.5 * base[who][m]]
        moved.append(f"{who} {len(got)} markets, {len(low)} under half of the first limit")
    age = oldest(since)
    check(age[0] < 150, f"{name}: feed {age[1]} was {age[0]} slots without a newer price, {age[2]:.0f} s after the step began")
    lost = {n: after[n]["landed"] - before[n]["landed"] for n in range(3)}
    row = f"| {name} | {back:.0f} s | {lost[0]}/{lost[1]}/{lost[2]} | {age[0]} | {'; '.join(moved)} |"
    table.append(row)
    say(row)


node = subprocess.Popen(["node", str(ROOT / "aws/rehearse/chain.mjs"), str(OUT)], stdout=open(OUT / "chain.log", "w"), stderr=subprocess.STDOUT, env={**os.environ, "SLOT_MS": "240"})
try:
    until("the chain copy is up", lambda: "chain copy:" in (OUT / "chain.log").read_text(), 4)
    say((OUT / "chain.log").read_text().strip())
    keys = json.loads((OUT / "keys.json").read_text())
    (OUT / "keys.json").unlink()
    devnet2 = ROOT / "hosts/manifest/devnet2"
    man = json.loads((devnet2 / "stack-manifest.public.json").read_text())
    gz = "import base64,gzip,sys;print(base64.b64encode(gzip.compress(open(sys.argv[1],'rb').read(),9,mtime=0)).decode())"
    packed = {f: sh(sys.executable, "-c", gz, str(devnet2 / f)).strip() for f in ("stack-manifest.public.json", "stack-manifest.earlier.public.json")}
    first = re.search(r'PFP_FIRST_FEEDS = "([^"]+)"', (ROOT / "aws/devnet/devnet.tfvars").read_text())[1]
    nodes = json.dumps([{"url": f"http://127.0.0.1:{p}/"} for p in (18901, 18902, 18903)])
    (W / "mac").mkdir()
    (W / "mac/key").write_text(keys[0]["text"])
    os.chmod(W / "mac/key", 0o600)
    (W / "mac/providers.json").write_text(nodes)
    for f in packed:
        (W / "mac" / f).write_text((devnet2 / f).read_text())
    manifests = ",".join(f"/d/{f}" for f in packed)
    sh("docker", "pull", "-q", OLD)
    for k in "ab":
        for d in ("keep", "copy"):  # as the access points of seats.tf make them
            sh("sudo", "install", "-d", "-m", "0700", "-o", "10006", "-g", "10006", f"{W}/disk-{k}-{d}")
        go = ("const n=require('net');for(const p of [18897,18898,18901,18902,18903])n.createServer(a=>{const b=n.connect(p,'host.docker.internal');a.pipe(b).pipe(a);"
              "for(const x of [a,b])x.on('error',()=>{a.destroy();b.destroy()})}).listen(p,'127.0.0.1')")
        run(f"net-{k}", ["--add-host", "host.docker.internal:host-gateway", "--entrypoint", "node", NEW, "-e", go])

    say("everything as it runs: robot 0 and the Mac's feed from the Mac's source, both seats on their image")
    robot0(False)
    until("robot 0 has its list", lambda: (W / "mac/user-feeds.json").exists(), 6)
    feed0(False)
    seat("a", False)
    seat("b", False)
    until("each robot has landed 6 posts", lambda: all(p["landed"] >= 6 for p in posts()), 10)
    time.sleep(240)  # lists, prices and depth: the feeds fill
    (W / "ages.ts").write_text("""import { Connection, PublicKey } from "@solana/web3.js";
import fs from "node:fs";
import { parseAnyFeed } from "./src/lean/pushfeed/feed.ts";
const c = new Connection("http://127.0.0.1:18898", "confirmed");
for (;;) {
  try {
    const served: string[] = JSON.parse(fs.readFileSync("/d/user-feeds.json", "utf8")).served, slot = await c.getSlot("processed"), ages: Record<string, number> = {};
    for (let i = 0; i < served.length; i += 100) (await c.getMultipleAccountsInfo(served.slice(i, i + 100).map((k) => new PublicKey(k)))).forEach((a, j) => { const f = a && parseAnyFeed(a.data as Buffer); if (f) ages[served[i + j]!] = slot - Number(f.publishSlot); });
    console.log(JSON.stringify({ t: Date.now() / 1000, ages }));
  } catch (e) { console.log(JSON.stringify({ t: Date.now() / 1000, err: String(e).slice(0, 120) })); }
  await new Promise((r) => setTimeout(r, 2000));
}
""")
    run("ages", ["--network", "host", "--user", UG, "-v", f"{W}/mac:/d:ro", "-v", f"{W}/ages.ts:/app/price/ages.ts:ro", "-w", "/app/price", "--entrypoint", "node", NEW, "--import", "tsx/esm", "ages.ts"])
    t = time.time()
    time.sleep(45)
    young = {}
    for s in sample():
        if s["t"] >= t:
            for k, a in s.get("ages", {}).items():
                young[k] = max(young.get(k, 0), a)
    watched = {k for k, a in young.items() if a < 150}
    say(f"{len(young)} feeds are served by robot 0, {len(watched)} of them were younger than 150 slots for 45 s; only these are watched")
    check(len(watched) >= 10, f"only {len(watched)} feeds have a price to watch")
    base, base_places, luts = feeds(), [places(n) for n in range(3)], [lut(n) for n in range(3)]
    for who, got in base.items():
        say(f"feed {who}: {len(got)} markets with a fresh price, {sum(1 for c in got.values() if c == 0)} of them without room")
        check(len(got) >= 10, f"feed {who} serves only {len(got)} markets at the start")

    phase("as it runs")
    phase("robot 0 to the new code", lambda: robot0(True))
    phase("the Mac's feed to the new code", lambda: feed0(True))
    phase("seat a to the new image", lambda: seat("a", True))
    phase("seat b to the new image", lambda: seat("b", True))

    say("==== two of three robots stop: what the new feeds give")
    t = time.time()
    end("robot0")
    end("seat-b")

    def none_has_room():
        got = {"mac": feed("mac"), "a": feed("a")}
        open_ = {w: sum(1 for m, c in g.items() if c > 0) for w, g in got.items()}
        say(f"   {time.time() - t:.0f} s: markets with room {open_}, with a fresh price {[len(g) for g in got.values()]}")
        return got if all(g and not open_[w] for w, g in got.items()) else None
    try:
        got = until("the limit is 0 on every market", none_has_room, 4, every=2)
        shut = time.time() - t
        for w, g in got.items():
            check(not [m for m in base[w] if m not in g], f"with two robots stopped feed {w} lost prices")
        table.append(f"| two of three robots stopped | limit 0 everywhere after {shut:.0f} s | - | - | prices go on |")
    except AssertionError as e:
        check(False, str(e))
    t = time.time()
    robot0(True)
    seat("b", True)

    def room_again():
        got = {"mac": feed("mac"), "a": feed("a")}
        return all(g and not [m for m, c in g.items() if c == 0 and base[w].get(m, 1) != 0] for w, g in got.items())
    try:
        until("every market has room again", room_again, 8, every=2)
        table.append(f"| the two started again | room everywhere after {time.time() - t:.0f} s | - | - | |")
    except AssertionError as e:
        check(False, str(e))

    phase("back: seat b to the old image", lambda: seat("b", False), seconds=90)
    phase("back: seat a to the old image", lambda: seat("a", False), seconds=90)
    phase("back: the Mac's feed to the old code", lambda: feed0(False), seconds=90)
    phase("back: robot 0 to the old code", lambda: robot0(False), seconds=90)
except Exception:  # noqa: BLE001 - said below, with what was seen until then
    problems.append(traceback.format_exc()[-1500:])
finally:
    (OUT / "keys.json").unlink(missing_ok=True)
    (OUT / "ages.jsonl").write_text(logs("ages"))
    for name in dict.fromkeys(mine):
        end(name)
    node.terminate()
    subprocess.run(["sudo", "rm", "-rf", str(W)])  # throwaway keys and the containers' disks
    for f in sorted(OUT.glob("*.log")):
        text = f.read_text(errors="replace")
        kinds = sorted({re.sub(r"(slot|sig|t)=\S+|^\S+Z ", "", x)[:220] for x in re.findall(r".*(?:PFP (?:FAIL|ALERT|STOP) |refusing|unhandled|stopped: ).*", text)})[:10]
        if kinds:
            say(f"{f.name}:")
            for x in kinds:
                say("   " + x)
    out = ["## Three robots and three feeds, one version to the next and back",
           "| step | every robot landing again after | posts landed (robot 0/1/2) | oldest price, slots (limit 150) | feeds |", "|---|---|---|---|---|", *table,
           "", *([f"- NOT GOOD: {p}" for p in problems] or ["VERIFIED: every step and every check above"])]
    print("\n".join(out), flush=True)
    if os.environ.get("GITHUB_STEP_SUMMARY"):
        with open(os.environ["GITHUB_STEP_SUMMARY"], "a") as f:
            f.write("\n".join(out) + "\n")
sys.exit(1 if problems else 0)
