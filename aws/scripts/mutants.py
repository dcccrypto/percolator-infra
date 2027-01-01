#!/usr/bin/env python3
"""Do the tests notice when a safety property is removed? Each mutant changes one place in a temp copy and must make the tests fail:
`tofu test` for a change in the plan, `node --test` for a change in the container's supervisor. Four run at a time, `tofu test` one at a time;
`mutants.py 2/8` runs the second eighth. Exit 1 when a mutant survives, its site is missing, or an unchanged copy does not pass."""
import concurrent.futures, os, pathlib, shutil, subprocess, sys, tempfile, threading

ROOT = pathlib.Path(__file__).resolve().parents[2]
S, V = "aws/devnet/main.tf", "aws/devnet/variables.tf"
P, T = "images/devnet-one/supervisor.mjs", "images/devnet-one/stack.mjs"
Q = "aws/devnet/seats.tf"
MUTANTS = [
    ("control: tofu (unchanged)", S, "", ""),
    ("control: node (unchanged)", P, "", ""),
    # --- the plan
    ("both subnets in one zone allowed", V, "length(distinct(values(var.azs))) == 2", "true"),
    ("an apply over what ecs.py changed", S, 'local.held == "" || var.plan_read == local.held', 'local.held != "x"'),
    ("an apply of one seat over what ecs.py changed", Q, 'local.held == "" || var.plan_read == local.held', 'local.held != "x"'),
    ("another Region allowed", V, "^eu-west-2[abc]$", "^eu-west-[12][abc]$"),
    ("unpinned image allowed", S, "@sha256:[0-9a-f]{64}$", "."),
    ("the helper may take the saver's key", S, "[var.keeper_pubkey], var.mac_pubkeys, var.watch_pubkeys,", "var.mac_pubkeys, var.watch_pubkeys,"),
    ("the helper may take a key that another keeper signs with", S, "var.mac_pubkeys, var.watch_pubkeys, var.set_pubkeys", "var.mac_pubkeys, var.set_pubkeys"),
    ("a helper signs as soon as it is there", S, 'HELPER_LIVE        = var.helper_live ? "on" : "off"', 'HELPER_LIVE        = "on"'),
    ("a quiet keeper raises no alarm", S, 'pattern        = "\\"KEEPER-QUIET ${each.key} \\""', 'pattern        = "\\"NOTHING\\""'),
    ("the saver may take another keeper's key", S, "concat(var.watch_pubkeys, var.push_admin_pubkeys),", "var.push_admin_pubkeys,"),
    ("a helper without the keyed node", S, "condition     = var.saver_keyed_node\n", "condition     = var.saver_keyed_node || true\n"),
    ("a helper reads through the gateway, which gives it no lists from AWS", T, "LEAN_RPC_URL_SECRET_FILE: url, LEAN_RPC_FALLBACKS", 'LEAN_RPC_URL: gw("helper"), LEAN_RPC_FALLBACKS'),
    ("keeper and pusher share a key", S, "var.keeper_pubkey != var.pusher_pubkey", "true"),
    ("a Mac key allowed for the pusher", S, "!(var.pyth_pusher && contains(var.mac_pubkeys, var.pusher_pubkey))", "true"),
    ("a Mac pusher key allowed for long-tail", S, "!(var.longtail_pushers && contains(var.mac_pubkeys, var.pushfeed_pubkey))", "true"),
    ("the guard keeper's key is not on the list", V, '"EYuzNkhCuWmZGa8Vzh8HWZtrKRBZMXEjUPH4Pcjbp5aN",', ""),
    ("a Mac key allowed", S, "!contains(var.mac_pubkeys, var.keeper_pubkey)", "true"),
    ("an admin key allowed", S, "!contains(local.admin_keys, var.keeper_pubkey)", "true"),
    ("running without an alert address", S, "!var.run || var.alert_email != null", "var.run == var.run"),
    ("long-tail pushers without their key", S, " && can(regex(local.address, var.pushfeed_pubkey))", ""),
    ("a key in an upstream's path", V, "|[^/]/[A-Za-z0-9_-]{20,}\", var.gw_upstreams", "\", var.gw_upstreams"),
    ("a keyed url in pushfeed_env", V, 'for v in values(var.pushfeed_env) : !can(', 'for v in values(var.pushfeed_env) : true || !can('),
    ("Pyth pusher on by default", V, 'variable "pyth_pusher" {\n  type     = bool\n  default  = false', 'variable "pyth_pusher" {\n  type     = bool\n  default  = true'),
    ("tunnel token needed by default", V, 'variable "tunnel" {\n  type     = bool\n  default  = false', 'variable "tunnel" {\n  type     = bool\n  default  = true'),
    ("the pusher key asked for while off", S, 'var.pyth_pusher ? { PUSHER_KEYPAIR = "pusher-keypair", HERMES_KEY = "hermes-key" } : {},', '{ PUSHER_KEYPAIR = "pusher-keypair", HERMES_KEY = "hermes-key" },'),
    ("the keyed RPC url is not asked for", S, ', RPC_URLS = "rpc-urls" },', ' },'),
    ("a keyed upstream as a plain setting", V, '!can(regex("[?@]|api[-_]?key|[^/]/[A-Za-z0-9_-]{20,}", var.gw_upstreams))', "var.gw_upstreams != null"),
    ("a keyed websocket as a plain setting", V, ' && !can(regex("[?@]|[^/]/[A-Za-z0-9_-]{20,}", var.keeper_ws_url))', ""),
    ("the second keeper listens like the first", V, 'default = "off" # the second keeper', 'default = "wss://api.devnet.solana.com" # the second keeper'),
    ("long-tail pushers on by default", V, 'variable "longtail_pushers" {\n  type     = bool\n  default  = false', 'variable "longtail_pushers" {\n  type     = bool\n  default  = true'),
    ("signs by default", V, 'variable "live" {\n  type     = bool\n  default  = false', 'variable "live" {\n  type     = bool\n  default  = true'),
    ("two tasks at once during a deploy", S, "deployment_maximum_percent         = 100", "deployment_maximum_percent         = 200"),
    ("health check on the indexer", S, "require('fs').statSync('/run/sup/heartbeat').mtimeMs<60000?0:1", "fetch('http://127.0.0.1:8791/health').then(r=>r.ok?0:1)"),
    ("a dead task raises no alarm", S, 'treat_missing_data  = "breaching"', 'treat_missing_data  = "notBreaching"'),
    ("a stuck process raises no alarm", S, 'pattern        = "\\"ALERT devnet-one\\""', 'pattern        = "\\"NOTHING\\""'),
    ("budget counts credits", S, "include_credit = false", "include_credit = true"),
    ("extra egress port", S, 'tunnel_udp = "udp:7844" }', 'tunnel_udp = "udp:7844", ssh = "tcp:22" }'),
    ("root filesystem writable", S, "readonlyRootFilesystem = true", "readonlyRootFilesystem = false"),
    ("keeps raw network capability", S, '"NET_RAW", ', ""),
    ("a secret as a plain setting", S, 'LIVE              = var.live ? "on" : "off"', 'RPC_URLS = "x"\n      LIVE              = var.live ? "on" : "off"'),
    ("reads every parameter", S, "Resource = sort(values(local.secret_arns))", 'Resource = ["arn:aws:ssm:eu-west-2:${var.account_id}:parameter/*"]'),
    ("the container may read parameters", S, '{ Effect = "Allow", Action = ["s3:ListBucket",', '{ Effect = "Allow", Action = ["ssm:GetParameters"], Resource = ["*"] },\n      { Effect = "Allow", Action = ["s3:ListBucket",'),
    ("the copy is not versioned", S, 'versioning_configuration { status = "Enabled" }', 'versioning_configuration { status = "Suspended" }'),
    ("delete markers pile up", S, "expired_object_delete_marker = true", "expired_object_delete_marker = false"),
    ("the task may delete old versions", S, '"s3:DeleteObject"]', '"s3:DeleteObject", "s3:DeleteObjectVersion"]'),
    ("logs kept 30 days", V, "[1, 3, 5, 7, 14]", "[1, 3, 5, 7, 14, 30]"),
    ("the limit store on by default", V, 'variable "limits_store" {\n  type        = bool\n  default     = false', 'variable "limits_store" {\n  type        = bool\n  default     = true'),
    ("the limit store without the tunnel", S, "!var.limits_store || var.tunnel", "var.tunnel == var.tunnel"),
    ("the limit store's token is not asked for", S, 'var.limits_store ? { LIMITS_TOKEN = "limits-token" } : {},', ''),
    # --- inside the container
    ("a short token opens the limit store", T, 'refused: limitsToken.length < 32 ? "the limits store\'s token is shorter than 32 characters" : null,', 'refused: null,'),
    ("the limit store's token stays in the environment", T, ', "LIMITS_TOKEN"];', '];'),
    ("a process that ends is not restarted", P, 'p.state === "backoff" && now >= p.nextAt', "false"),
    ("one failure stops everything", P, "    p.child = null; p.lastExit = why; p.since = now;", "    p.child = null; p.lastExit = why; p.since = now;\n    if (!this.stopping && code !== 0) void this.stop();"),
    ("a new copy does not wait for the old one", P, "          if (p.failures >= spec.failures) { this.log(", "          if (p.failures >= spec.failures) { p.state = \"backoff\"; p.nextAt = 0; this.log("),
    ("children inherit the environment", P, "env: spec.env ?? {}", "env: { ...process.env, ...spec.env }"),
    ("logs not redacted", P, "const out = (line) => this.log(`[${name}] ${this.redact(line)}`);", "const out = (line) => this.log(`[${name}] ${line}`);"),
    ("a dependent does not wait", P, "#depsReady(p) { return (p.spec.after ?? []).every((d) => this.procs.get(d).everReady); }", "#depsReady(p) { return true; }"),
    ("stopped all at once", P, "(p.spec.stopPhase ?? 0) === phase", "true"),
    ("indexer starts before the restore", T, 'after: [fileReady, "gateway"]', 'after: ["gateway"]'),
    ("copy starts before the restore", T, 'name: "litestream", uid: UID.indexer, after: [fileReady]', 'name: "litestream", uid: UID.indexer'),
    ("the indexer's init is not waited for", T, 'const fileReady = init ? "init" : "restore";', 'const fileReady = "restore";'),
    ("init starts before the restore", T, 'uid: UID.indexer, after: ["restore"], oneShot: true', 'uid: UID.indexer, oneShot: true'),
    ("a slow first pass restarts the indexer", T, "h.lastPassAgeSec === null || h.backfilled === null || h.behind === true || h.lastPassAgeSec < 1800", "h.lastPassAgeSec !== null && h.lastPassAgeSec < 1800"),
    ("an unfinished backfill restarts the indexer", T, "h.backfilled === null || h.behind === true || ", ""),
    ("a liveness restart is silent", P, "this.log(`ALERT devnet-one process=${spec.name} was not alive", "this.log(`sup: ${spec.name} was not alive"),
    ("a tunnel without a token", T, "const token = env.TUNNEL_TOKEN?.trim();", 'const token = env.TUNNEL_TOKEN?.trim() || "none";'),
    ("the Pyth pusher runs while off", T, 'if (flag("PYTH_PUSHER")) {', 'if (env.PUSHER_KEYPAIR) {'),
    ("not the launch keeper", T, 'LEAN_KEEPER: "launch"', 'LEAN_KEEPER: "full"'),
    ("the second keeper listens by default", T, 'env.KEEPER_WS_URL?.trim() || "off"', 'env.KEEPER_WS_URL?.trim() || "wss://api.devnet.solana.com"'),
    ("a keyed upstream held to 1 a second", T, 'rate: "60", ', ""),
    ("lists asked of the node that leaves accounts out", T, ', notmethods: "getProgramAccounts" }', " }"),
    ("long-tail pusher without its ids", T, 'PFP_USER_FEEDS: "1", ', ""),
    ("the keyed upstream comes last", T, ', GW_KEYED_FIRST: "1" };', " };"),
    ("orders are slow", T, 'LEAN_FAST: "1", ', ""),
    ("the indexer's websocket url in its environment", T, 'const ws = wsUrl ? { LEAN_WS_URL_SECRET_FILE: secret("indexer", "ws.url", wsUrl) } : { LEAN_WS_URL: "off" };', 'const ws = wsUrl ? { LEAN_WS_URL: wsUrl } : { LEAN_WS_URL: "off" };'),
    ("the indexer's own key is ignored", T, "env.INDEXER_WS_URL?.trim() || ", ""),
    ("the websocket url is not redacted", T, "if (wsUrl) redacted(wsUrl);", ""),
    ("a failing pusher is silent", T, "if (p?.consecutiveFails >= 10)", "if (false)"),
    ("a faulty keeper is silent", T, "if (k?.code >= 2)", "if (false)"),
    ("keeper liveness ignores its file", T, "return Date.now() - Math.max(t, startedAt) < maxAgeMs;", "return true;"),
    ("secret files readable by all", T, "file(join(d, name), value, 0o400, UID[proc])", "file(join(d, name), value, 0o444, UID[proc])"),
    ("secret directory open", T, "const d = dir(join(secretRoot, proc), 0o700);", "const d = dir(join(secretRoot, proc), 0o755);"),
    ("a Mac key runs", T, "if (deny.has(pub)) return", "if (false) return"),
    ("an admin key runs", T, "if (admin.has(pub)) return", "if (false) return"),
    ("two processes share a key", T, "if (others.includes(pub)) return", "if (false) return"),
    ("every process gets the role's credentials", T, 'const base = { PATH: env.PATH ?? "/usr/local/bin:/usr/bin:/bin",', 'const base = { AWS_CONTAINER_CREDENTIALS_RELATIVE_URI: env.AWS_CONTAINER_CREDENTIALS_RELATIVE_URI ?? "", PATH: env.PATH ?? "/usr/local/bin:/usr/bin:/bin",'),
    ("signs although off", T, 'const live = flag("LIVE") ? ["--live"] : [];', 'const live = ["--live"];'),
    # --- the price seats
    ("both seats in one zone", Q, 'b = { subnet = "b"', 'b = { subnet = "a"'),
    ("two tasks of one seat during a deploy", Q, "deployment_maximum_percent         = 100", "deployment_maximum_percent         = 200"),
    ("a seat signs by default", V, "live        = optional(bool, false)", "live        = optional(bool, true)"),
    ("a price server joins the others by default", V, "orders_live = optional(bool, false)", "orders_live = optional(bool, true)"),
    ("a seat runs by default", V, "run         = optional(bool, false)", "run         = optional(bool, true)"),
    ("the robot's setting opens the price server", Q, 'ORDERS          = s.orders_live ? "live" : "dry"', 'ORDERS          = s.live ? "live" : "dry"'),
    ("a seat may take a Mac, admin, keeper or other seat's key", Q, "!contains(local.seat_deny[each.key], each.value.pubkey)", "true"),
    ("a key that is not at the seat's place", Q, "each.value.pubkey == var.set_pubkeys[each.value.idx]", "each.value.pubkey != null"),
    ("a moved key need not be a price key", Q, "!each.value.moved_key || contains(var.movable_pubkeys, each.value.pubkey)", "!each.value.moved_key || each.value.pubkey != null"),
    ("a seat takes over a Mac key without saying so", Q, "s.moved_key && m == s.pubkey", "m == s.pubkey"),
    ("a seat may take an upgrade key", Q, "!contains(local.admin_keys, each.value.pubkey)", "true"),
    ("the price set's admin is not denied", Q, "var.push_admin_pubkeys, [var.keeper_pubkey]", "[var.keeper_pubkey]"),
    ("the other seat's key is not denied", Q, "[for o, x in local.seats : x.pubkey if o != k]", "[]"),
    ("an unpinned seat image", Q, "@sha256:[0-9a-f]{64}$", "."),
    ("a seat reads every parameter", Q, "Resource = sort(values(local.seat_secret_arns[each.key]))", 'Resource = ["arn:aws:ssm:eu-west-2:000000000000:parameter/*"]'),
    ("a dead seat raises no alarm", Q, 'treat_missing_data  = "breaching"', 'treat_missing_data  = "notBreaching"'),
    ("a blind seat raises no alarm", Q, '?\\"ALERT devnet-one\\" ?', '?\\"NOTHING\\" ?'),
    ("a market whose price stopped raises no alarm", Q, 'pattern        = "?\\"ALERT devnet-one\\" ?\\"price=none\\" ?\\"kind=clock_apart\\" ?\\"kind=clock_unread\\" ?\\"kind=chain_stands\\""', 'pattern        = "\\"ALERT devnet-one\\""'),
    ("a node that stands still raises no alarm", Q, 'pattern        = "?\\"ALERT devnet-one\\" ?\\"price=none\\" ?\\"kind=clock_apart\\" ?\\"kind=clock_unread\\" ?\\"kind=chain_stands\\""', 'pattern        = "?\\"ALERT devnet-one\\" ?\\"price=none\\""'),
    ("seats beside the old switch", Q, "!var.longtail_pushers", "var.longtail_pushers || true"),
    ("a third seat", V, 'contains(["a", "b"], k)', 'k != ""'),
    ("a key in the providers setting", V, 'can(jsondecode(var.robot_providers)) && !can(regex("[?@]|api-key=|keyFile", var.robot_providers))', "can(jsondecode(var.robot_providers))"),
    ("no limit on tokens", Q, 'merge({ PFP_MAX_TOKENS = "100" }, var.pushfeed_env, {', 'merge(var.pushfeed_env, {'),
    ("mainnet-beta asked too fast", V, '"callsPerSecond":0.3}', '"callsPerSecond":3}'),
    ("a dry price server takes the set's keys for servers", T, 'orders === "live" ? keys : keys.map', "true ? keys : keys.map"),
    ("a dry price server has the others", T, 'orders === "live" ? need("ORDERS_PEERS")', 'env.ORDERS_PEERS ? need("ORDERS_PEERS")'),
    ("a seat with another key than the set's", T, "keys[idx] !== mine ?", "false ?"),
    ("the price server open to the network", T, 'host: "127.0.0.1", port, peers', 'host: "0.0.0.0", port, peers'),
    ("callers not told apart", T, 'via: "cf-connecting-ip", ', ""),
    ("a key file named in the providers", T, "if (p.keyFile !== undefined) throw", "if (false) throw"),
    ("a robot that lands nothing is silent", T, "if (now - landed >= 600_000)", "if (false)"),
    ("a robot that serves no market is silent", T, "if (now - serving >= 1_800_000)", "if (false)"),
    ("a robot that reads nothing is silent", T, "if (now - priced >= 600_000)", "if (false)"),
    ("a robot that lost its key is silent", T, "else if (seated) out.push", "else if (false) out.push"),
    ("a robot low on SOL is silent", T, "if (h.payerLow) out.push", "if (false) out.push"),
    ("a robot with no health file is silent", T, 'return now - born >= 600_000 ? ["process=pushfeed has written no health for 10 min"] : [];', "return [];"),
    ("an old price for orders is silent", T, "if (now - fresh >= 300_000)", "if (false)"),
    ("a price server alone is silent", T, "if (now - met >= 300_000)", "if (false)"),
    ("a hung robot is never restarted", T, ": { alive: fileFresh(health, 180_000), graceMs: 300_000,", ": { graceMs: 300_000,"),
    ("a seat's list on the task's own disk", T, "const keep = env.SEAT_KEEP_DIR?.trim() || robotDir,", "const keep = robotDir,"),
    ("no second copy of the list", T, '...(copy ? { PFP_USER_FEEDS_COPY: join(copy, "user-feeds.json") } : {}),', ""),
    ("the price server is not told where to remember", T, ', memory: join(keep, "orders.slot") }), 0o444);', ' }), 0o444);'),
    ("taking a list signs", T, '...(listFrom ? ["--list", listFrom] : live)', '...(listFrom ? ["--list", listFrom, ...live] : live)'),
    ("a robot without its list is silent", T, 'if (h.stopped === "no_list")', "if (false)"),
    ("every user of the task gets the disk", Q, "  root_directory {\n    path = \"/seat\"", "  posix_user {\n    uid = 10006\n    gid = 10006\n  }\n  root_directory {\n    path = \"/seat\""),
    ("a seat disk open to any address", Q, "referenced_security_group_id = aws_security_group.seat_nfs[each.key].id", 'cidr_ipv4                    = "0.0.0.0/0"'),
    ("a seat disk not encrypted", Q, "encrypted = true", "encrypted = false"),
    ("a list from anywhere", V, 'can(regex("^/(keep|copy)/[A-Za-z0-9._-]+$", s.list_from))', 's.list_from != ""'),
    # --- the saver
    ("a dry outsider verdict holds the process alarm", T, "outsiderHealth ? (live.length ? outsiderHealth : undefined)", "outsiderHealth ? outsiderHealth"),
    ("the gateway's options go to the saver's node", T, 'env[name]?.trim().split(";")[0]', "env[name]?.trim()"),
    ("the outsider signs", T, '...(kind === "saver" ? live : [])', "...live"),
    ("a saver with one node", T, 'if (free.length + (keyedUrl ? 1 : 0) < (kind === "saver" ? 3 : 2))', "if (false)"),
    ("the saver's keyed url as a plain setting", T, "...(keyedUrl ? { LEAN_RPC_URL_SECRET_FILE: keyedUrl } : { LEAN_RPC_URL: first })", '...(keyedUrl ? { LEAN_RPC_URL: env[`${proc.toUpperCase()}_RPC_URL`] } : { LEAN_RPC_URL: first })'),
    ("a saver that does not look is never restarted", T, "h.health?.sinceLookMs >= 60_000", "false"),
    ("the saver runs although not asked for", T, 'const keeperKind = env.KEEPER?.trim() || "launch";', 'const keeperKind = env.KEEPER?.trim() || "saver";'),
    ("the saver by default in the plan", V, 'default  = "launch"', 'default  = "saver"'),
    ("a saver with two nodes in the plan", S, 'var.keeper != "saver" || length(var.saver_nodes) + (var.saver_keyed_node ? 1 : 0) >= 3', 'var.keeper != "saver" || var.keeper == "saver"'),
    ("a keyed saver node as a plain setting", V, 'for u in var.saver_nodes : startswith(u, "https://") && !can(', 'for u in var.saver_nodes : true || !can('),
]
ENV = {**os.environ, "TF_PLUGIN_CACHE_DIR": os.environ.get("TF_PLUGIN_CACHE_DIR", str(pathlib.Path.home() / ".cache/tofu-plugins"))}
TOFU = ["tofu", "test", "-no-color", "-var-file=devnet.tfvars", "-var-file=tests/running.tfvars", "-var", "account_id=000000000000"]


ONE_TOFU = threading.Lock()


def one(m):
    name, file, old, new = m
    with tempfile.TemporaryDirectory() as t:
        t = pathlib.Path(t)
        for d in ("aws", "hosts", "images"):
            shutil.copytree(ROOT / d, t / d, ignore=shutil.ignore_patterns(".terraform"))
        p = t / file
        text = p.read_text()
        if old not in text:
            return name, "SITE-MISSING"
        p.write_text(text.replace(old, new, 1))
        shutil.copy(t / "aws/devnet/tests/allow_destroy_override.tf", t / "aws/devnet")  # the test must be able to delete what it made
        if file.startswith("images/"):
            tests = sorted(str(x) for x in (t / "images/devnet-one").glob("*.test.mjs"))
            try:
                r = subprocess.run(["node", "--test", "--test-force-exit", "--test-timeout=20000", *tests], cwd=t, capture_output=True, text=True, timeout=180)
            except subprocess.TimeoutExpired:
                return name, "BROKEN (tests hang)"
            asserted = "AssertionError" in r.stdout or "ERR_ASSERTION" in r.stdout
            return name, "passes" if r.returncode == 0 else "killed" if asserted else "BROKEN (no assertion failed) " + r.stdout[-600:]
        cwd = t / "aws/devnet"
        with ONE_TOFU:  # one `tofu test` of this module takes about 10 GB (a provider process for each run); two at once stop the runner
            i = subprocess.run(["tofu", "init", "-backend=false", "-input=false"], cwd=cwd, env=ENV, capture_output=True, text=True)
            if i.returncode:
                return name, "INIT-FAILED " + i.stderr[-300:]
            r = subprocess.run(TOFU, cwd=cwd, env=ENV, capture_output=True, text=True)
        # a guard of the plan firing in a run that must pass counts too; a syntax or provider error does not
        asserted = any(x in r.stdout + r.stderr for x in ("Test assertion failed", "Missing expected failure", "Resource precondition failed"))
        return name, "passes" if r.returncode == 0 else "killed" if asserted else "BROKEN (no assertion failed) " + (r.stdout + r.stderr)[-300:]


pathlib.Path(ENV["TF_PLUGIN_CACHE_DIR"]).mkdir(parents=True, exist_ok=True)
part, parts = map(int, (sys.argv[1] if len(sys.argv) > 1 else "1/1").split("/"))
todo = MUTANTS[2:][part - 1::parts]
bad = 0
for control in MUTANTS[:2]:  # alone, so that the provider cache is filled once
    verdict = one(control)[1]
    print(f"{verdict:8} {control[0]}", flush=True)
    if verdict != "passes":
        sys.exit(1)
with concurrent.futures.ThreadPoolExecutor(4) as ex:
    for name, verdict in ex.map(one, todo):
        print(f"{'SURVIVED' if verdict == 'passes' else verdict:8} {name}", flush=True)
        bad += verdict != "killed"
print(f"{len(todo) - bad} of {len(todo)} killed")
sys.exit(bool(bad))
