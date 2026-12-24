#!/bin/bash
# smoke.sh IMAGE [INFRA_DIR] — runs the one-container image the way the Fargate task does (read-only root, the same dropped capabilities, empty root-owned
# volumes, secrets as env vars, LIVE off) against a fake RPC on this host, with a file instead of S3 as the database copy. Twice, to prove the restore.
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
const env = {
  MANIFEST_GZ_B64: gz(readFileSync(`${root}/hosts/manifest/devnet2/stack-manifest.public.json`)),
  LITESTREAM_GZ_B64: gz("dbs:\n  - path: /data/indexer/lean.sqlite\n    replica:\n      type: file\n      path: /replica/lean\n      sync-interval: 1s\n"),
  GW_UPSTREAMS: "http://127.0.0.1:18899;rate=20", GW_RATE: "20", LEAN_WS_URL: "off", LIVE: "off",
  KEEPER_KEYPAIR: keeper.text, KEEPER_PUBKEY: keeper.pub, PUSHER_KEYPAIR: pusher.text, PUSHER_PUBKEY: pusher.pub,
  HERMES_KEY: "smoke-hermes-key-0123456789", TUNNEL_TOKEN: "smoke-tunnel-token-0123456789",
};
writeFileSync(`${dir}/env`, Object.entries(env).map(([k, v]) => `${k}=${v}`).join("\n") + "\n");
writeFileSync(`${dir}/hunt`, [keeper.text, pusher.text, env.HERMES_KEY, env.TUNNEL_TOKEN].join("\n") + "\n");
JS

# the same list as linuxParameters.capabilities.drop in aws/devnet/main.tf
DROP=(); for c in AUDIT_WRITE FSETID MKNOD NET_BIND_SERVICE NET_RAW SETFCAP SETPCAP SYS_CHROOT; do DROP+=(--cap-drop "$c"); done
run() {
  docker run -d --name "$NAME" --network host --read-only "${DROP[@]}" --env-file "$T/env" --tmpfs /data:mode=0755 --tmpfs /run/sup:mode=0755 --tmpfs /tmp:mode=0755 -v "$T/replica:/replica" "$IMG" > /dev/null
}
status() { docker exec "$NAME" cat /run/sup/status.json 2>/dev/null || echo '{}'; }
field() { status | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const p=JSON.parse(s)[process.argv[1]]??{};console.log(p[process.argv[2]]??"")})' "$1" "$2"; }
health() { curl -s -m 5 http://127.0.0.1:8791/health || true; }
up() { # all long-running processes up, the indexer finished a pass
  for _ in $(seq 1 120); do
    sleep 2
    [ "$(docker inspect -f '{{.State.Running}}' "$NAME")" = true ] || fail "the container exited"
    ok=1; for p in gateway keeper pusher indexer litestream; do [ "$(field "$p" state)" = running ] || ok=0; done
    [ "$ok" = 1 ] && health | grep -q '"backfilled":"2' && return 0
  done
  fail "the processes did not come up: $(status)"
}

run; up
sleep 20
echo "status: $(status)"
[ "$(field restore state)" = "done" ] || fail "the restore did not finish"
for p in gateway keeper pusher indexer litestream; do [ "$(field "$p" restarts15m)" = 0 ] || fail "$p restarted"; done
[ "$(field tunnel restarts15m)" -ge 2 ] || fail "the tunnel with a bad token was expected to fail and be retried (restarts: $(field tunnel restarts15m))"
docker exec "$NAME" node -e "process.exit(Date.now()-require('fs').statSync('/run/sup/heartbeat').mtimeMs<60000?0:1)" || fail "the ECS health check command fails"
docker exec "$NAME" test -s /data/keeper/health.json || fail "no keeper health file"
docker exec "$NAME" sh -c 'touch /app/probe 2>/dev/null' && fail "the root filesystem is writable"

# every process has its own user and can read only its own secret
for p in gateway:10001 keeper:10002 pusher:10003 indexer:10004 litestream:10004; do
  pid=$(field "${p%:*}" pid); uid=$(docker exec "$NAME" sh -c "grep '^Uid:' /proc/$pid/status | awk '{print \$2}'")
  [ "$uid" = "${p#*:}" ] || fail "${p%:*} runs as uid $uid"
done
docker exec -u 10002 "$NAME" cat /run/sup/secrets/keeper/keypair.json > /dev/null || fail "the keeper cannot read its key"
for who in 10002:pusher/keypair.json 10003:keeper/keypair.json 10004:keeper/keypair.json 10005:pusher/hermes.key 10001:tunnel/tunnel.token; do
  docker exec -u "${who%%:*}" "$NAME" cat "/run/sup/secrets/${who#*:}" > /dev/null 2>&1 && fail "uid ${who%%:*} can read ${who#*:}"
done
docker exec -u 10002 "$NAME" sh -c 'cat /proc/1/environ > /dev/null 2>&1' && fail "a child can read the supervisor's environment (it holds the secrets)"
# no secret in the logs or in the environment of any non-root process
docker logs "$NAME" > "$T/logs" 2>&1
docker exec "$NAME" sh -c 'for d in /proc/[0-9]*; do u=$(grep "^Uid:" $d/status 2>/dev/null | awk "{print \$2}"); [ "$u" != 0 ] && tr "\0" "\n" < $d/environ 2>/dev/null; done; true' > "$T/penv" || true
[ -s "$T/penv" ] || docker exec -u 10002 "$NAME" sh -c 'tr "\0" "\n" < /proc/$$/environ' > /dev/null
for p in keeper pusher indexer; do docker exec -u "$(docker exec "$NAME" sh -c "grep '^Uid:' /proc/$(field $p pid)/status | awk '{print \$2}'")" "$NAME" sh -c "tr '\\0' '\\n' < /proc/$(field $p pid)/environ" >> "$T/penv"; done
grep -q '^LEAN_CLUSTER=devnet' "$T/penv" || fail "could not read the process environments: the check would prove nothing"
while IFS= read -r v; do
  grep -qF -- "$v" "$T/logs" && fail "a secret is in the logs"
  grep -qF -- "$v" "$T/penv" && fail "a secret is in a process environment"
done < "$T/hunt"

# kill the keeper: it alone comes back
before="$(field gateway pid) $(field pusher pid) $(field indexer pid)"; old=$(field keeper pid)
docker exec "$NAME" sh -c "kill -9 $old"
for _ in $(seq 1 30); do sleep 1; [ "$(field keeper state)" = running ] && [ "$(field keeper pid)" != "$old" ] && break; done
[ "$(field keeper state)" = running ] && [ "$(field keeper pid)" != "$old" ] || fail "the keeper did not come back"
[ "$(field gateway pid) $(field pusher pid) $(field indexer pid)" = "$before" ] || fail "another process was restarted with the keeper"

first=$(health | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.parse(s).backfilled))')
echo "memory: $(docker stats --no-stream --format '{{.MemUsage}}' "$NAME")"
start=$(date +%s); docker stop -t 110 "$NAME" > /dev/null; took=$(( $(date +%s) - start ))
[ "$(docker inspect -f '{{.State.ExitCode}}' "$NAME")" = 0 ] || fail "stop: exit $(docker inspect -f '{{.State.ExitCode}}' "$NAME")"
[ "$took" -lt 90 ] || fail "stop took ${took}s"
docker rm "$NAME" > /dev/null

# a NEW task (empty /data): the database comes back from the copy, and only then do the indexer and the copy start
run; up
again=$(health | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.parse(s).backfilled))')
[ "$again" = "$first" ] || fail "the database was not restored: backfilled $first before, $again after"
docker logs "$NAME" 2>&1 | grep -qF 'sup: restore done' || fail "no restore"
echo "VERIFIED: one container up read-only; own users and secrets; the keeper restarts alone; stop ${took}s; database restored (backfilled $again)"
[ -n "${GITHUB_STEP_SUMMARY:-}" ] && echo "- smoke devnet-one: verified, stop ${took}s" >> "$GITHUB_STEP_SUMMARY"
exit 0
