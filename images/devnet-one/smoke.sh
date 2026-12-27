#!/bin/bash
# smoke.sh IMAGE [INFRA_DIR] — runs the one-container image the way the Fargate task does (read-only root, the same dropped capabilities, empty root-owned
# volumes, secrets as env vars, LIVE off) against a fake RPC on this host, with a file instead of S3 as the database copy. First as a first start has it
# (keeper key and keyed RPC url only: no tunnel, no pusher), then as a NEW task with every switch of the container on but pushfeed, which proves the restore.
# Needs docker (with network host), node, curl. Signs nothing and reaches no chain.
set -euo pipefail
IMG=${1:?image}; ROOT=${2:-$(cd "$(dirname "$0")/../.." && pwd)}
T=$(mktemp -d); chmod 755 "$T"; mkdir "$T/replica"; chmod 777 "$T/replica"; NAME=one-$$
SUDO=""; sudo -n true 2>/dev/null && SUDO="sudo -n"
node "$ROOT/images/devnet-one/fake-rpc.mjs" 18899 > "$T/rpc.log" 2>&1 & RPC=$!
cleanup() { docker rm -f "$NAME" > /dev/null 2>&1 || true; kill "$RPC" 2>/dev/null || true; $SUDO rm -rf "$T"; }
trap cleanup EXIT
fail() { echo "SMOKE FAIL: $*"; docker logs "$NAME" 2>&1 | tail -80 || true; docker exec "$NAME" cat /run/sup/status.json 2>/dev/null || true; exit 1; }

# throwaway keys, and the settings the task definition sets
node --input-type=module - "$T" "$ROOT" <<'JS'
import { generateKeyPairSync } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
const [dir, root] = process.argv.slice(2);
const { base58 } = await import(`${root}/images/devnet-one/stack.mjs`);
const key = () => { const k = generateKeyPairSync("ed25519"); const s = k.privateKey.export({ format: "der", type: "pkcs8" }).subarray(-32), p = k.publicKey.export({ format: "der", type: "spki" }).subarray(-32); return { text: JSON.stringify([...s, ...p]), pub: base58(p) }; };
const gz = (s) => gzipSync(s).toString("base64"), keeper = key(), pusher = key();
const least = {
  MANIFEST_GZ_B64: gz(readFileSync(`${root}/hosts/manifest/devnet2/stack-manifest.public.json`)),
  LITESTREAM_GZ_B64: gz("dbs:\n  - path: /data/indexer/lean.sqlite\n    replica:\n      type: file\n      path: /replica/lean\n      sync-interval: 1s\n"),
  GW_UPSTREAMS: "http://127.0.0.1:18899;rate=20", GW_RATE: "20", LIVE: "off",
  KEEPER_KEYPAIR: keeper.text, KEEPER_PUBKEY: keeper.pub, RPC_URLS: "http://127.0.0.1:18899/?api-key=smoke-rpc-key-0123456789;rate=20",
};
const more = {
  PYTH_PUSHER: "on", PUSHER_KEYPAIR: pusher.text, PUSHER_PUBKEY: pusher.pub, HERMES_KEY: "smoke-hermes-key-0123456789",
  TUNNEL_TOKEN: "smoke-tunnel-token-0123456789", INDEXER_WS_URL: "ws://127.0.0.1:18899/smoke-indexer-ws-key-0123456789",
  LIMITS_TOKEN: "smoke-limits-token-0123456789abcdef0123456789",
};
const file = (name, env) => writeFileSync(`${dir}/${name}`, Object.entries(env).map(([k, v]) => `${k}=${v}`).join("\n") + "\n");
file("least", least); file("all", { ...least, ...more });
writeFileSync(`${dir}/hunt`, [keeper.text, pusher.text, more.HERMES_KEY, more.TUNNEL_TOKEN, more.LIMITS_TOKEN, "smoke-rpc-key-0123456789", "smoke-indexer-ws-key-0123456789"].join("\n") + "\n");
JS

# the same list as linuxParameters.capabilities.drop in aws/devnet/main.tf
DROP=(); for c in AUDIT_WRITE FSETID MKNOD NET_BIND_SERVICE NET_RAW SETFCAP SETPCAP SYS_CHROOT; do DROP+=(--cap-drop "$c"); done
run() {
  docker run -d --name "$NAME" --network host --read-only "${DROP[@]}" --env-file "$T/$1" --tmpfs /data:mode=0755 --tmpfs /run/sup:mode=0755 --tmpfs /tmp:mode=0755 -v "$T/replica:/replica" "$IMG" > /dev/null
}
status() { docker exec "$NAME" cat /run/sup/status.json 2>/dev/null || echo '{}'; }
field() { status | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const p=JSON.parse(s)[process.argv[1]]??{};console.log(p[process.argv[2]]??"")})' "$1" "$2"; }
# wait until process $1 runs again under another pid than $2, and set pid to it. The status file is written every 5 s, so one read of the pid
# decides (a child that is up has one): two reads may see two files
back() { for _ in $(seq 1 30); do sleep 1; pid=$(field "$1" pid); [ -n "$pid" ] && [ "$pid" != "$2" ] && return 0; done; fail "$1 did not come back"; }
health() { curl -s -m 5 http://127.0.0.1:8791/health || true; }
up() { # the named processes up, the indexer finished a pass
  for _ in $(seq 1 120); do
    sleep 2
    [ "$(docker inspect -f '{{.State.Running}}' "$NAME")" = true ] || fail "the container exited"
    ok=1; for p in "$@"; do [ "$(field "$p" state)" = running ] || ok=0; done
    [ "$ok" = 1 ] && health | grep -q '"backfilled":"2' && return 0
  done
  fail "the processes did not come up: $(status)"
}

run least; up gateway keeper indexer litestream
sleep 20
echo "status: $(status)"
[ "$(field restore state)" = "done" ] || fail "the restore did not finish"
for p in gateway keeper indexer litestream; do [ "$(field "$p" restarts1h)" = 0 ] || fail "$p restarted"; done
for p in pusher pushfeed tunnel limits; do [ -z "$(field "$p" state)" ] || fail "$p runs although it is off"; done
docker logs "$NAME" > "$T/logs" 2>&1
grep -qF 'sup: tunnel off (no TUNNEL_TOKEN)' "$T/logs" || fail "it does not say that there is no tunnel"
grep -qF 'ALERT devnet-one' "$T/logs" && fail "an alert on a first start"
grep -qF 'upgrade /?api-key=smoke-rpc-key-0123456789' "$T/rpc.log" || fail "no websocket with the keyed url"
docker exec "$NAME" node -e "process.exit(Date.now()-require('fs').statSync('/run/sup/heartbeat').mtimeMs<60000?0:1)" || fail "the ECS health check command fails"
docker exec "$NAME" test -s /data/keeper/health.json || fail "no keeper health file"
docker exec "$NAME" grep -q '"keeper": "launch"' /data/keeper/health.json || fail "not the launch keeper"
docker exec "$NAME" grep -q '"mode": "dry"' /data/keeper/health.json || fail "the keeper is not dry"
docker exec "$NAME" sh -c 'touch /app/probe 2>/dev/null' && fail "the root filesystem is writable"

# every process has its own user and can read only its own secret
for p in gateway:10001 keeper:10002 indexer:10004 litestream:10004; do
  pid=$(field "${p%:*}" pid); uid=$(docker exec "$NAME" sh -c "grep '^Uid:' /proc/$pid/status | awk '{print \$2}'")
  [ "$uid" = "${p#*:}" ] || fail "${p%:*} runs as uid $uid"
done
docker exec -u 10002:10002 "$NAME" cat /run/sup/secrets/keeper/keypair.json > /dev/null || fail "the keeper cannot read its key"
for who in 10002:gateway/rpc.urls 10001:keeper/keypair.json 10004:keeper/keypair.json 10002:indexer/ws.url 10001:indexer/ws.url; do
  docker exec -u "${who%%:*}:${who%%:*}" "$NAME" cat "/run/sup/secrets/${who#*:}" > /dev/null 2>&1 && fail "uid ${who%%:*} can read ${who#*:}"
done
docker exec -u 10002:10002 "$NAME" sh -c 'cat /proc/1/environ > /dev/null 2>&1' && fail "a child can read the supervisor's environment (it holds the secrets)"
# no secret in the logs or in the environment of any non-root process
docker logs "$NAME" > "$T/logs" 2>&1
: > "$T/penv"
for p in gateway:10001 keeper:10002 indexer:10004 litestream:10004; do # as that user AND group: the kernel wants both to match
  docker exec -u "${p#*:}:${p#*:}" "$NAME" sh -c "tr '\\0' '\\n' < /proc/$(field "${p%:*}" pid)/environ" >> "$T/penv" || fail "cannot read the environment of ${p%:*}"
done
grep -q '^LEAN_CLUSTER=devnet' "$T/penv" || fail "could not read the process environments: the check would prove nothing"
while IFS= read -r v; do
  grep -qF -- "$v" "$T/logs" && fail "a secret is in the logs"
  grep -qF -- "$v" "$T/penv" && fail "a secret is in a process environment"
done < "$T/hunt"

# kill the keeper: it alone comes back
before="$(field gateway pid) $(field indexer pid)"; old=$(field keeper pid)
docker exec "$NAME" sh -c "kill -9 $old"
back keeper "$old"
[ "$(field gateway pid) $(field indexer pid)" = "$before" ] || fail "another process was restarted with the keeper"

first=$(health | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.parse(s).backfilled))')
echo "memory: $(docker stats --no-stream --format '{{.MemUsage}}' "$NAME")"
start=$(date +%s); docker stop -t 110 "$NAME" > /dev/null; took=$(( $(date +%s) - start ))
[ "$(docker inspect -f '{{.State.ExitCode}}' "$NAME")" = 0 ] || fail "stop: exit $(docker inspect -f '{{.State.ExitCode}}' "$NAME")"
[ "$took" -lt 90 ] || fail "stop took ${took}s"
docker rm "$NAME" > /dev/null

# a NEW task (empty /data), now with the switches on: the database comes back from the copy, and only then do the indexer and the copy start
run all; up gateway keeper pusher indexer litestream limits
# the site's limit store: it takes the app's command with the token, refuses without it, keeps what it was told over a restart of its own
L=smoke-limits-token-0123456789abcdef0123456789
once() { curl -s -m 5 -H "authorization: Bearer $1" -d '[["set","smoke:once",1,"nx","ex",300]]' http://127.0.0.1:24880/pipeline; }
[ "$(once "$L")" = '[{"result":"OK"}]' ] || fail "the limit store did not take a command: $(once "$L")"
[ "$(once "${L}x")" = '{"error":"ERR unauthorised"}' ] || fail "the limit store answered a wrong token"
sleep 2; old=$(field limits pid); docker exec "$NAME" sh -c "kill -9 $old"
back limits "$old"
for _ in $(seq 1 10); do [ -n "$(once "$L")" ] && break; sleep 1; done
[ "$(once "$L")" = '[{"result":null}]' ] || fail "the limit store forgot over a restart: $(once "$L")"
[ "$(docker exec "$NAME" sh -c "grep '^Uid:' /proc/$pid/status | awk '{print \$2}'")" = 10010 ] || fail "the limit store does not run as its own user"
docker exec -u 10005:10005 "$NAME" cat /run/sup/secrets/limits/token > /dev/null 2>&1 && fail "the tunnel's user can read the limit store's token"
again=$(health | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.parse(s).backfilled))')
[ "$again" = "$first" ] || fail "the database was not restored: backfilled $first before, $again after"
for _ in $(seq 1 60); do [ "$(field tunnel restarts1h)" -ge 2 ] 2>/dev/null && break; sleep 1; done
[ "$(field tunnel restarts1h)" -ge 2 ] || fail "the tunnel with a bad token was expected to fail and be retried (restarts: $(field tunnel restarts1h))"
for p in gateway keeper pusher indexer litestream; do [ "$(field "$p" restarts1h)" = 0 ] || fail "$p restarted"; done
pid=$(field pusher pid); [ "$(docker exec "$NAME" sh -c "grep '^Uid:' /proc/$pid/status | awk '{print \$2}'")" = 10003 ] || fail "the pusher does not run as its own user"
docker exec -u 10003:10003 "$NAME" cat /run/sup/secrets/pusher/keypair.json > /dev/null || fail "the pusher cannot read its key"
for who in 10002:pusher/keypair.json 10003:keeper/keypair.json 10005:pusher/hermes.key 10001:tunnel/tunnel.token; do
  docker exec -u "${who%%:*}:${who%%:*}" "$NAME" cat "/run/sup/secrets/${who#*:}" > /dev/null 2>&1 && fail "uid ${who%%:*} can read ${who#*:}"
done
for _ in $(seq 1 30); do grep -qF 'upgrade /smoke-indexer-ws-key-0123456789' "$T/rpc.log" && break; sleep 1; done
grep -qF 'upgrade /smoke-indexer-ws-key-0123456789' "$T/rpc.log" || fail "the indexer did not use its own websocket url"
docker logs "$NAME" > "$T/logs2" 2>&1 # a file: grep -q on a pipe would end the writer and fail the pipeline
grep -qF 'sup: restore done' "$T/logs2" || fail "no restore"
: > "$T/penv"
for p in gateway:10001 keeper:10002 pusher:10003 indexer:10004 tunnel:10005 limits:10010; do
  pid=$(field "${p%:*}" pid); [ -n "$pid" ] || continue # the tunnel may be between two tries
  docker exec -u "${p#*:}:${p#*:}" "$NAME" sh -c "tr '\\0' '\\n' < /proc/$pid/environ" >> "$T/penv" || [ "${p%:*}" = tunnel ] || fail "cannot read the environment of ${p%:*}"
done
while IFS= read -r v; do
  grep -qF -- "$v" "$T/logs2" && fail "a secret is in the logs (switches on)"
  grep -qF -- "$v" "$T/penv" && fail "a secret is in a process environment (switches on)"
done < "$T/hunt"
echo "VERIFIED: a first start on two secrets (no tunnel, no pusher, no alert); own users and secrets; the keeper restarts alone; stop ${took}s; database restored (backfilled $again); switches on work"
[ -n "${GITHUB_STEP_SUMMARY:-}" ] && echo "- smoke devnet-one: verified, stop ${took}s" >> "$GITHUB_STEP_SUMMARY"
exit 0
