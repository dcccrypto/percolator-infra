#!/bin/bash
# smoke-seat.sh IMAGE [INFRA_DIR] — the image as a price seat (ROLE=seat), run the way its Fargate task runs it, against a fake RPC on this host that has
# a price set with three OTHER keys: the seat must stand by (not exit, not sign), keep its health file, hide its secrets and stop cleanly.
# Needs docker (with network host) and node. Signs nothing and reaches no chain.
set -euo pipefail
IMG=${1:?image}; ROOT=${2:-$(cd "$(dirname "$0")/../.." && pwd)}
T=$(mktemp -d); chmod 755 "$T"; NAME=seat-$$
node --input-type=module - "$T" "$ROOT" <<'JS'
import { generateKeyPairSync } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
const [dir, root] = process.argv.slice(2);
const { base58 } = await import(`${root}/images/devnet-one/stack.mjs`);
const key = () => { const k = generateKeyPairSync("ed25519"); const s = k.privateKey.export({ format: "der", type: "pkcs8" }).subarray(-32), p = k.publicKey.export({ format: "der", type: "spki" }).subarray(-32); return { text: JSON.stringify([...s, ...p]), pub: base58(p), raw: p }; };
const manifestText = readFileSync(`${root}/hosts/manifest/devnet2/stack-manifest.public.json`, "utf8"), m = JSON.parse(manifestText);
// the price set as the program lays it out: n live keys @5, params @8, key entries of 48 bytes @200 (key, activeFrom, gen @40, live @44)
const set = Buffer.alloc(640); set[5] = 3;
[2n, 75n, 30n, 10n, 100n, 100n].forEach((v, i) => set.writeBigUInt64LE(v, 8 + 8 * i));
for (let i = 0; i < 3; i++) { const off = 200 + 48 * i; key().raw.copy(set, off); set.writeUInt32LE(1, off + 40); set[off + 44] = 1; }
writeFileSync(`${dir}/accounts.json`, JSON.stringify({ [m.singletons.pushSet]: { owner: m.programs.push_feed.id, data: set.toString("base64") } }));
const seat = key();
const env = {
  ROLE: "seat", PUSHFEED: "on", LIVE: "off", MANIFEST_GZ_B64: gzipSync(manifestText).toString("base64"), PUSHFEED_PUBKEY: seat.pub, PUSHFEED_KEYPAIR: seat.text,
  DENY_PUBKEYS: key().pub, GW_UPSTREAMS: "http://127.0.0.1:18898;rate=20", GW_RATE: "20", PFP_TICK_PHASE_MS: "3333",
  RPC_URLS: "http://127.0.0.1:18898/?api-key=smoke-rpc-key-0123456789;rate=20", POOL_RPC_URL: "https://127.0.0.1:1/?api-key=smoke-pool-key-0123456789",
};
writeFileSync(`${dir}/env`, Object.entries(env).map(([k, v]) => `${k}=${v}`).join("\n") + "\n");
writeFileSync(`${dir}/hunt`, [seat.text, "smoke-rpc-key-0123456789", "smoke-pool-key-0123456789"].join("\n") + "\n");
JS
node "$ROOT/images/devnet-one/fake-rpc.mjs" 18898 "$T/accounts.json" > "$T/rpc.log" 2>&1 & RPC=$!
cleanup() { docker rm -f "$NAME" > /dev/null 2>&1 || true; kill "$RPC" 2>/dev/null || true; rm -rf "$T"; }
trap cleanup EXIT
fail() { echo "SMOKE FAIL: $*"; docker logs "$NAME" 2>&1 | tail -80 || true; docker exec "$NAME" cat /run/sup/status.json 2>/dev/null || true; exit 1; }
status() { docker exec "$NAME" cat /run/sup/status.json 2>/dev/null || echo '{}'; }
field() { status | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const p=JSON.parse(s)[process.argv[1]]??{};console.log(p[process.argv[2]]??"")})' "$1" "$2"; }

# the same list as linuxParameters.capabilities.drop in aws/devnet/main.tf
DROP=(); for c in AUDIT_WRITE FSETID MKNOD NET_BIND_SERVICE NET_RAW SETFCAP SETPCAP SYS_CHROOT; do DROP+=(--cap-drop "$c"); done
docker run -d --name "$NAME" --network host --read-only "${DROP[@]}" --env-file "$T/env" --tmpfs /data:mode=0755 --tmpfs /run/sup:mode=0755 --tmpfs /tmp:mode=0755 "$IMG" > /dev/null
# two rounds of 10 s after the start
for _ in $(seq 1 90); do
  sleep 2
  [ "$(docker inspect -f '{{.State.Running}}' "$NAME")" = true ] || fail "the container exited"
  docker logs "$NAME" > "$T/logs" 2>&1
  grep -qF 'PFP STANDBY ' "$T/logs" && break
done
grep -qF 'PFP START ' "$T/logs" && grep -qF 'keyIdx=standby' "$T/logs" || fail "the pusher did not start with a key that the set does not name"
grep -qF 'PFP STANDBY ' "$T/logs" || fail "no tick that stands by"
sleep 25
docker logs "$NAME" > "$T/logs" 2>&1
echo "status: $(status)"
for p in gateway pushfeed; do [ "$(field "$p" state)" = running ] && [ "$(field "$p" restarts1h)" = 0 ] || fail "$p is not running since the start"; done
for p in keeper indexer litestream restore tunnel pusher; do [ -z "$(field "$p" state)" ] || fail "$p runs in a seat"; done
grep -qF 'ALERT devnet-one' "$T/logs" && fail "an alert while standing by"
grep -qF 'PFP POST ' "$T/logs" && fail "a dry seat sent a post"
grep -qF 'upgrade /?api-key=smoke-rpc-key-0123456789' "$T/rpc.log" || fail "no websocket with the keyed url"
pid=$(field pushfeed pid); [ "$(docker exec "$NAME" sh -c "grep '^Uid:' /proc/$pid/status | awk '{print \$2}'")" = 10006 ] || fail "the pusher does not run as its own user"
docker exec -u 10006:10006 "$NAME" sh -c 'grep -q "\"keyIdx\": *null" /data/pushfeed/health.json' || fail "no health file, or it names a key index"
docker exec -u 10006:10006 "$NAME" cat /run/sup/secrets/pushfeed/keypair.json > /dev/null || fail "the pusher cannot read its key"
for who in 10001:pushfeed/keypair.json 10006:gateway/rpc.urls; do
  docker exec -u "${who%%:*}:${who%%:*}" "$NAME" cat "/run/sup/secrets/${who#*:}" > /dev/null 2>&1 && fail "uid ${who%%:*} can read ${who#*:}"
done
: > "$T/penv"
for p in gateway:10001 pushfeed:10006; do
  docker exec -u "${p#*:}:${p#*:}" "$NAME" sh -c "tr '\\0' '\\n' < /proc/$(field "${p%:*}" pid)/environ" >> "$T/penv" || fail "cannot read the environment of ${p%:*}"
done
grep -q '^PFP_STANDBY=1' "$T/penv" || fail "could not read the process environments: the check would prove nothing"
while IFS= read -r v; do
  grep -qF -- "$v" "$T/logs" && fail "a secret is in the logs"
  grep -qF -- "$v" "$T/penv" && fail "a secret is in a process environment"
done < "$T/hunt"
echo "memory: $(docker stats --no-stream --format '{{.MemUsage}}' "$NAME")"
start=$(date +%s); docker stop -t 60 "$NAME" > /dev/null; took=$(( $(date +%s) - start ))
[ "$(docker inspect -f '{{.State.ExitCode}}' "$NAME")" = 0 ] || fail "stop: exit $(docker inspect -f '{{.State.ExitCode}}' "$NAME")"
[ "$took" -lt 45 ] || fail "stop took ${took}s"
echo "VERIFIED: a price seat stands by with a key outside the set, runs as its own user, hides its secrets and stops in ${took}s"
[ -n "${GITHUB_STEP_SUMMARY:-}" ] && echo "- smoke price seat: verified, stop ${took}s" >> "$GITHUB_STEP_SUMMARY"
exit 0
