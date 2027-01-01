#!/usr/bin/env python3
"""Another indexer on its own copy of the database, and back, rehearsed on a GitHub runner: the real ecs.py and seed-indexer.py, the image that devnet.tfvars names
as the one that runs, and the new image. A file is the database copy (in the bucket's place), a fake node is the chain. Stand-ins: ECS and its logs, launchctl.
What it shows: after `indexer-new` the new image reads the SEEDED copy, after `indexer-back` the image of before reads the copy of before (each file says when it
was first read whole, and no two files say the same).
usage: indexer.py NEW_IMAGE OUT   (docker, sudo, node)"""
import json, os, pathlib, re, shutil, subprocess, sys, time

if os.environ.get("GITHUB_ACTIONS") != "true":
    sys.exit("only on a GitHub runner")
ROOT = pathlib.Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "aws/scripts"))
import ecs_test as E

NEW_IMAGE, OUT = sys.argv[1], pathlib.Path(sys.argv[2]).resolve()
OUT.mkdir(parents=True, exist_ok=True)
began = time.time()
OLD_COPY, NEW_COPY = "lean-aaaaaaaa.sqlite", "lean-" + "1" * 8 + ".sqlite"  # the stand-in registry says of NEW that it holds indexer 1111...
DROP = ["AUDIT_WRITE", "FSETID", "MKNOD", "NET_BIND_SERVICE", "NET_RAW", "SETFCAP", "SETPCAP", "SYS_CHROOT"]


def sh(*a, **k):
    r = subprocess.run(a, capture_output=True, text=True, **k)
    assert r.returncode == 0, f"{' '.join(a[:4])}: exit {r.returncode}\n{(r.stdout + r.stderr)[-2000:]}"
    return r.stdout


def say(text):
    print(f"[{time.time() - began:5.0f}s] {text}", flush=True)


def until(what, f, minutes):
    end = time.time() + 60 * minutes
    while time.time() < end:
        x = f()
        if x:
            return x
        time.sleep(3)
    raise AssertionError(f"not in {minutes} minutes: {what}")


def backfilled(name):
    """when the file that this container's indexer has open was first read whole"""
    r = subprocess.run(["docker", "exec", name, "node", "-e", "fetch('http://127.0.0.1:8791/health').then(r=>r.json()).then(j=>console.log(j.backfilled??'')).catch(()=>{})"], capture_output=True, text=True)
    return r.stdout.strip()


runs = re.search(r'(?m)^image[ \t]*=[ \t]*"([^"]*)"', (ROOT / "aws/devnet/devnet.tfvars").read_text())[1]
sh("docker", "pull", runs)
m = E.Move("test_the_emergency_stop")
m.limit = 1800
m.setUp()
names = []
try:
    bucket = m.w / "disk-e-copy"  # the task's /copy
    sh("sudo", "install", "-d", "-m", "0755", "-o", "10004", "-g", "10004", str(bucket))
    replica = lambda path: f"dbs:\n  - path: /data/indexer/lean.sqlite\n    replica:\n      type: file\n      path: /copy/{path}\n      sync-interval: 1s\n"
    keys = json.loads(sh("node", "--input-type=module", "-e", """
        import { generateKeyPairSync } from "node:crypto";
        const { base58 } = await import(process.argv[1]);
        const k = generateKeyPairSync("ed25519"), s = k.privateKey.export({ format: "der", type: "pkcs8" }).subarray(-32), p = k.publicKey.export({ format: "der", type: "spki" }).subarray(-32);
        console.log(JSON.stringify({ text: JSON.stringify([...s, ...p]), pub: base58(p) }));""", str(ROOT / "images/devnet-one/stack.mjs")))
    pack = lambda t: sh("python3", "-c", "import base64,gzip,sys;print(base64.b64encode(gzip.compress(sys.stdin.buffer.read(),9,mtime=0)).decode(),end='')", input=t)
    for x in ("", "earlier."):  # the checkout that applies holds the address files: the step reads them (new_hashes)
        shutil.copy(ROOT / f"hosts/manifest/devnet2/stack-manifest.{x}public.json", m.root / "hosts/manifest/devnet2")
    node = "http://127.0.0.1:18899"
    env = {"MANIFEST_GZ_B64": pack((ROOT / "hosts/manifest/devnet2/stack-manifest.public.json").read_text()), "LITESTREAM_GZ_B64": pack(replica(OLD_COPY)),
           "GW_UPSTREAMS": f"{node};rate=20", "GW_RATE": "20", "LIVE": "off", "KEEPER": "saver", "KEEPER_PUBKEY": keys["pub"], "KEEPER_KEYS": keys["pub"],
           "SAVER_NODES": f"{node}/s1,{node}/s2,{node}/s3", "OUTSIDER_NODES": f"{node}/o1,{node}/o2"}
    secret = {"keeper-keypair": keys["text"], "rpc-urls": f"{node}/?api-key=rehearsal-0123456789;rate=20"}
    (m.w / "secrets").mkdir(exist_ok=True)
    for n, v in secret.items():
        (m.w / "secrets" / n).write_text(v)

    def net(name):
        """a network of its own, in which the fake chain is on 127.0.0.1"""
        names.append(name)
        sh("docker", "run", "-d", "--name", name, "-v", f"{ROOT}/images/devnet-one:/fake:ro", "--entrypoint", "node", NEW_IMAGE, "/fake/fake-rpc.mjs", "18899")

    net("net-e")
    w = json.loads((m.w / "ecs.json").read_text())
    w["tasks"] = {}
    for k in "ab":  # no seats here
        del w["services"][k]
    td = w["tds"][w["services"]["e"]["td"]]
    td["cpu"], td["memory"] = "1024", "2048"
    box = td["containerDefinitions"][0]
    box["image"] = E.IMG + E.OLD
    box["linuxParameters"] = {"capabilities": {"add": [], "drop": DROP}}
    box["environment"] = [{"name": n, "value": v} for n, v in env.items()]
    par = "arn:aws:ssm:eu-west-2:0:parameter/percolator-devnet/"
    box["secrets"] = [{"name": "KEEPER_KEYPAIR", "valueFrom": par + "keeper-keypair"}, {"name": "RPC_URLS", "valueFrom": par + "rpc-urls"}]
    w["policy"]["Statement"][0]["Resource"] = [s["valueFrom"] for s in box["secrets"]]
    w["services"]["e"]["desired"] = 0
    (m.w / "ecs.json").write_text(json.dumps(w))
    m.env |= {"STANDIN_DOCKER": "1", "STANDIN_IMAGES": json.dumps({E.OLD: runs, E.NEW: NEW_IMAGE}), "STANDIN_BUCKET": str(bucket), "STEP_WAIT": "1"}

    def standin(*a):
        sh(sys.executable, str(ROOT / "aws/scripts/standin_ecs.py"), "aws", "ecs", *a, env=m.env)

    def task():
        return [i for i, t in json.loads((m.w / "ecs.json").read_text())["tasks"].items() if t["k"] == "e"][-1]

    def step(*args, want=0):
        t = time.time()
        code, text = m.step(*args)
        say(f"ecs.py {' '.join(args)} -> exit {code}, {time.time() - t:.0f} s\n" + "\n".join("      " + l for l in text.strip().splitlines()))
        assert code == want, f"exit {code}, not {want}"

    standin("update-service", "--service", "percolator-devnet-one", "--desired-count", "1")
    standin("describe-services", "--services", "percolator-devnet-one")  # a look: it starts
    names.append("task")
    first = until("the task of before has read its file whole", lambda: backfilled(task()), 4)
    say(f"the image that runs, on the copy of before: read whole {first}")

    # the new image fills a file of its own beside it, as the Mac does, and seed-indexer.py puts it in the bucket
    net("net-fill")
    fill = m.w / "fill.env"
    fill.write_text("".join(f"{n}={v}\n" for n, v in {**env, "LITESTREAM_GZ_B64": pack(replica("filler.sqlite")), "KEEPER_KEYPAIR": secret["keeper-keypair"], "RPC_URLS": secret["rpc-urls"]}.items()))
    names.append("filler")
    drop = [x for c in DROP for x in ("--cap-drop", c)]
    sh("docker", "run", "-d", "--name", "filler", "--network", "container:net-fill", "--read-only", *drop, "--env-file", str(fill), "--tmpfs", "/data:mode=0755",
       "--tmpfs", "/run/sup:mode=0755", "--tmpfs", "/tmp:mode=0755", "-v", f"{bucket}:/copy", NEW_IMAGE)
    filled_at = until("the new image has read its file whole", lambda: backfilled("filler"), 4)
    time.sleep(10)  # its copy follows within a second
    sh("docker", "stop", "-t", "60", "filler")
    assert filled_at != first, "two files say the same moment: nothing could be told apart"
    holder = sh("docker", "create", NEW_IMAGE).strip()
    sh("docker", "cp", f"{holder}:/usr/local/bin/litestream", str(m.w / "litestream"))
    sh("docker", "rm", holder)
    sh("sudo", "chmod", "-R", "a+rwX", str(bucket))  # here the bucket is a folder of the task's own user
    sh(str(m.w / "litestream"), "restore", "-o", str(m.w / "filled.sqlite"), f"file://{bucket}/filler.sqlite")
    said = sh(str(m.w / "litestream"), "version").strip()  # the container image of litestream spells it v0.5.21, the release that an operator runs 0.5.21
    assert said.removeprefix("v") == "0.5.21", f"the image's litestream says {said!r}, seed-indexer.py wants 0.5.21"
    say(f"the image's litestream says {said}")
    tool = m.w / "litestream-as-released"
    tool.write_text(f'#!/bin/sh\n[ "$1" = version ] && {{ echo 0.5.21; exit 0; }}\nexec "{m.w}/litestream" "$@"\n')
    tool.chmod(0o755)
    (m.root / "aws/devnet").mkdir(parents=True, exist_ok=True)
    # the step writes the checkout's settings: here as they are, but for the bucket, which is the folder
    local, n = re.subn(r"(?m)^      type: s3\n      bucket: \$\{bucket\}\n      path: \$\{copy\}\n      region: eu-west-2\n", "      type: file\n      path: /copy/${copy}\n",
                       (ROOT / "aws/devnet/config/litestream.yml.tftpl").read_text())
    assert n == 1, "the replica of the settings file is not the S3 one"
    (m.root / "aws/devnet/config").mkdir(parents=True, exist_ok=True)
    (m.root / "aws/devnet/config/litestream.yml.tftpl").write_text(local)
    (m.root / "aws/devnet/devnet.tfvars").write_text(f'indexer_copy = "{OLD_COPY}"\n')
    shutil.copy(ROOT / "aws/scripts/seed-indexer.py", m.root / "aws/scripts/seed-indexer.py")
    say(sh(sys.executable, str(m.root / "aws/scripts/seed-indexer.py"), NEW_COPY, str(m.w / "filled.sqlite"),
           env={**m.env, "SEED_REPLICA": f"file://{bucket}", "SEED_LITESTREAM": str(tool)}).strip())
    sh("sudo", "chown", "-R", "10004:10004", str(bucket))

    step("indexer-new", E.NEW, NEW_COPY)
    got = until("the new task has its file", lambda: backfilled(task()), 4)
    assert got == filled_at, f"the new image reads a file that was read whole at {got}, the seeded one at {filled_at}"
    say(f"the new image, on the seeded copy: read whole {got}")
    step("indexer-back")
    got = until("the task of before is back with its file", lambda: backfilled(task()), 4)
    assert got == first, f"back, but on a file that was read whole at {got}, not {first}"
    say(f"back: the image that runs, on the copy of before: read whole {got}")
    assert not (m.w / "broken").exists(), (m.w / "broken").read_text()
    say("VERIFIED: another indexer on its own seeded copy, and back")
    if os.environ.get("GITHUB_STEP_SUMMARY"):
        with open(os.environ["GITHUB_STEP_SUMMARY"], "a") as f:
            f.write(f"## Another indexer: rehearsed\n- new image on the seeded copy and back, from `{runs[-64:][:8]}`\n")
finally:
    try:
        names += list(json.loads((m.w / "ecs.json").read_text())["tasks"])
    except (OSError, ValueError):
        pass
    for i in names:
        r = subprocess.run(["docker", "logs", i], capture_output=True, text=True)
        if r.returncode == 0:
            (OUT / f"{i}.log").write_text(r.stdout + r.stderr)
            subprocess.run(["docker", "rm", "-f", i], capture_output=True)
    subprocess.run(["sudo", "chown", "-R", str(os.getuid()), str(m.w)])
    m.doCleanups()
