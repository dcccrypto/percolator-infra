#!/usr/bin/env python3
"""Does the test suite notice when a safety property is removed? Each mutant changes one line in a temp copy and must make `tofu test` fail.
Four run at a time and share one provider cache; `mutants.py 2/4` runs the second quarter. Exit 1 when a mutant survives, its site is missing, or the unchanged copy does not pass."""
import concurrent.futures, os, pathlib, shutil, subprocess, sys, tempfile

ROOT = pathlib.Path(__file__).resolve().parents[2]
S, M = "aws/devnet/main.tf", "aws/modules/task/main.tf"
MUTANTS = [
    ("control (unchanged)", S, "", ""),
    ("both hosts in one zone allowed", "aws/devnet/variables.tf", "length(distinct(values(var.azs))) == 2", "true"),
    ("another Region allowed", "aws/devnet/variables.tf", "^eu-west-2[abc]$", "^eu-west-[12][abc]$"),
    ("unpinned images allowed", S, "@sha256:[0-9a-f]{64}$", "."),
    ("shared keeper key allowed", S, 'var.host["a"].fee_payer != var.host["b"].fee_payer', "true"),
    ("keeper without a portfolio allowed", S, "length(var.host[h].liq_portfolios) > 0", "true"),
    ("a pusher failure stops the keeper", S, "essential    = false # its failure", "essential    = true # its failure"),
    ("a monitor failure stops the keeper", S, "image        = var.monitor_image\n    essential    = false", "image        = var.monitor_image\n    essential    = true"),
    ("keeper health depends on the feed", S, "health       = local.keeper_alive", "health       = \"fetch('http://127.0.0.1:8080/health')\""),
    ("a slow RPC restarts the indexer", S, "health       = local.indexer_alive", "health       = \"fetch('http://127.0.0.1:8791/health').then(r=>process.exit(r.ok?0:1))\""),
    ("indexer starts before the restore", S, 'after        = { restore = "SUCCESS", gateway = "HEALTHY" }', 'after        = { gateway = "HEALTHY" }'),
    ("a dead task raises no alarm", S, 'treat_missing_data  = "breaching"', 'treat_missing_data  = "notBreaching"'),
    ("extra egress port", S, 'tunnel_udp = "udp:7844" }', 'tunnel_udp = "udp:7844", ssh = "tcp:22" }'),
    ("secrets given to every container", M, "      logConfiguration       = local.log[c]\n", "      logConfiguration       = local.log[c]\n      secrets                = local.init.secrets\n"),
    ("secret volume writable", M, 'containerPath = "/run/secrets", readOnly = true', 'containerPath = "/run/secrets", readOnly = false'),
    ("containers keep capabilities", M, 'drop = ["ALL"]', 'drop = ["NET_RAW"]'),
    ("no restart in place", M, "restartPolicy = { enabled = true", "restartPolicy = { enabled = false"),
    ("logs kept 30 days", "aws/devnet/variables.tf", "[1, 3, 5, 7, 14]", "[1, 3, 5, 7, 14, 30]"),
]
ENV = {**os.environ, "TF_PLUGIN_CACHE_DIR": os.environ.get("TF_PLUGIN_CACHE_DIR", str(pathlib.Path.home() / ".cache/tofu-plugins"))}
CMD = ["tofu", "test", "-no-color", "-var-file=devnet.tfvars", "-var-file=tests/running.tfvars", "-var", "account_id=000000000000"]


def one(m):
    name, file, old, new = m
    with tempfile.TemporaryDirectory() as t:
        t = pathlib.Path(t)
        for d in ("aws", "hosts"):
            shutil.copytree(ROOT / d, t / d, ignore=shutil.ignore_patterns(".terraform"))
        p = t / file
        text = p.read_text()
        if old not in text:
            return name, "SITE-MISSING"
        p.write_text(text.replace(old, new, 1))
        cwd = t / "aws/devnet"
        i = subprocess.run(["tofu", "init", "-backend=false", "-input=false"], cwd=cwd, env=ENV, capture_output=True, text=True)
        if i.returncode:
            return name, "INIT-FAILED " + i.stderr[-300:]
        r = subprocess.run(CMD, cwd=cwd, env=ENV, capture_output=True, text=True)
        assertion = "Test assertion failed" in r.stdout + r.stderr or "Missing expected failure" in r.stdout + r.stderr
        return name, "passes" if r.returncode == 0 else "killed" if assertion else "BROKEN (no assertion failed) " + (r.stdout + r.stderr)[-300:]


pathlib.Path(ENV["TF_PLUGIN_CACHE_DIR"]).mkdir(parents=True, exist_ok=True)
part, parts = map(int, (sys.argv[1] if len(sys.argv) > 1 else "1/1").split("/"))
todo = MUTANTS[1:][part - 1::parts]
bad = 0
first = one(MUTANTS[0])  # alone, so that the provider cache is filled once
print(f"{first[1]:8} {first[0]}", flush=True)
if first[1] != "passes":
    sys.exit(1)
with concurrent.futures.ThreadPoolExecutor(4) as ex:
    for name, verdict in ex.map(one, todo):
        print(f"{'SURVIVED' if verdict == 'passes' else verdict:8} {name}", flush=True)
        bad += verdict != "killed"
print(f"{len(todo) - bad} of {len(todo)} killed")
sys.exit(bool(bad))
