#!/bin/bash
# smoke-saver.sh IMAGE [INFRA_DIR] — the image as the main task with the saver keeper (KEEPER=saver), run the way the Fargate task runs it, everything
# dry, against a fake RPC on this host: saver and outsider look, hide their secrets and stop cleanly.
# Needs docker (with network host), node, curl. Signs nothing and reaches no chain.
set -euo pipefail
IMG=${1:?image}; ROOT=${2:-$(cd "$(dirname "$0")/../.." && pwd)}
T=$(mktemp -d); chmod 755 "$T"; NAME=saver-$$
node --input-type=module - "$T" "$ROOT" <<'JS'
import { generateKeyPairSync } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
const [dir, root] = process.argv.slice(2);
const { base58 } = await import(`${root}/images/devnet-one/stack.mjs`);
const key = () => { const k = generateKeyPairSync("ed25519"); const s = k.privateKey.export({ format: "der", type: "pkcs8" }).subarray(-32), p = k.publicKey.export({ format: "der", type: "spki" }).subarray(-32); return { text: JSON.stringify([...s, ...p]), pub: base58(p), raw: p }; };
const manifestText = readFileSync(`${root}/hosts/manifest/devnet2/stack-manifest.public.json`, "utf8");
const gz = (s) => gzipSync(s).toString("base64");
const secrets = { "smoke-rpc": "smoke-rpc-key-0123456789", saver: "smoke-saver-key-0123456789" };
const common = { LIVE: "off", MANIFEST_GZ_B64: gz(manifestText), GW_UPSTREAMS: "http://127.0.0.1:18898;rate=50", GW_RATE: "50", RPC_URLS: `http://127.0.0.1:18898/?api-key=${secrets["smoke-rpc"]};rate=50` };
const file = (name, env) => writeFileSync(`${dir}/${name}`, Object.entries(env).map(([k, v]) => `${k}=${v}`).join("\n") + "\n");
const keeper = key(), helper = key();
file("saver", { ...common, KEEPER: "saver", KEEPER_KEYPAIR: keeper.text, KEEPER_PUBKEY: keeper.pub, KEEPER_KEYS: `${keeper.pub},${helper.pub}`, HELPER: "on", HELPER_KEYPAIR: helper.text, HELPER_PUBKEY: helper.pub, HELPER_NODES: "http://127.0.0.1:18898/h",
  QUIET_KEEPERS: `saver:other=${key().pub}`, LITESTREAM_GZ_B64: gz("dbs:\n  - path: /data/indexer/lean.sqlite\n    replica:\n      type: file\n      path: /tmp/replica\n"),
  SAVER_RPC_URL: `http://127.0.0.1:18898/?api-key=${secrets.saver}`, SAVER_NODES: "http://127.0.0.1:18898/b,http://127.0.0.1:18898/c", OUTSIDER_NODES: "http://127.0.0.1:18898/d,http://127.0.0.1:18898/e" });
writeFileSync(`${dir}/hunt`, [keeper.text, helper.text, ...Object.values(secrets)].join("\n") + "\n");
JS
node "$ROOT/images/devnet-one/fake-rpc.mjs" 18898 "" > "$T/rpc.log" 2>&1 & RPC=$!
cleanup() { docker rm -f "$NAME" > /dev/null 2>&1 || true; kill "$RPC" 2>/dev/null || true; rm -rf "$T"; }
trap cleanup EXIT
fail() { echo "SMOKE FAIL: $*"; docker logs "$NAME" 2>&1 | tail -80 || true; docker exec "$NAME" cat /run/sup/status.json 2>/dev/null || true; exit 1; }
status() { docker exec "$NAME" cat /run/sup/status.json 2>/dev/null || echo '{}'; }
field() { status | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const p=JSON.parse(s)[process.argv[1]]??{};console.log(p[process.argv[2]]??"")})' "$1" "$2"; }

# the same list as linuxParameters.capabilities.drop in aws/devnet/main.tf
DROP=(); for c in AUDIT_WRITE FSETID MKNOD NET_BIND_SERVICE NET_RAW SETFCAP SETPCAP SYS_CHROOT; do DROP+=(--cap-drop "$c"); done
run() { docker rm -f "$NAME" > /dev/null 2>&1 || true; docker run -d --name "$NAME" --network host --read-only "${DROP[@]}" --env-file "$T/$1" --tmpfs /data:mode=0755 --tmpfs /run/sup:mode=0755 --tmpfs /tmp:mode=0755 "$IMG" > /dev/null; }
up() { # the named processes run
  for _ in $(seq 1 90); do
    sleep 2
    [ "$(docker inspect -f '{{.State.Running}}' "$NAME")" = true ] || fail "the container exited"
    ok=1; for p in "$@"; do [ "$(field "$p" state)" = running ] && [ "$(field "$p" ready)" = true ] || ok=0; done
    [ "$ok" = 1 ] && return 0
  done
  fail "the processes did not come up: $(status)"
}
# no secret in the log or in a process environment; each process runs as its own user
hidden() { # name:uid ...
  docker logs "$NAME" > "$T/logs" 2>&1
  : > "$T/penv"
  for p in "$@"; do
    pid=$(field "${p%:*}" pid); [ "$(docker exec "$NAME" sh -c "grep '^Uid:' /proc/$pid/status | awk '{print \$2}'")" = "${p#*:}" ] || fail "${p%:*} does not run as user ${p#*:}"
    docker exec -u "${p#*:}:${p#*:}" "$NAME" sh -c "tr '\\0' '\\n' < /proc/$pid/environ" >> "$T/penv" || fail "cannot read the environment of ${p%:*}"
  done
  grep -q '^LEAN_CLUSTER=devnet' "$T/penv" || fail "could not read the process environments: the check would prove nothing"
  while IFS= read -r v; do
    grep -qF -- "$v" "$T/logs" && fail "a secret is in the logs"
    grep -qF -- "$v" "$T/penv" && fail "a secret is in a process environment"
  done < "$T/hunt"
  return 0
}
stop() {
  start=$(date +%s); docker stop -t 60 "$NAME" > /dev/null; took=$(( $(date +%s) - start ))
  [ "$(docker inspect -f '{{.State.ExitCode}}' "$NAME")" = 0 ] || fail "stop: exit $(docker inspect -f '{{.State.ExitCode}}' "$NAME")"
  [ "$took" -lt 45 ] || fail "stop took ${took}s"
}

# ---- the saver, the outsider and the helper ----
run saver; up gateway saver outsider helper
sleep 30
echo "status: $(status)"
for p in gateway saver outsider helper; do [ "$(field "$p" restarts1h)" = 0 ] || fail "$p restarted"; done
[ -z "$(field keeper state)" ] || fail "the launch keeper runs beside the saver"
docker exec -u 10007:10007 "$NAME" sh -c 'grep -q "\"mode\": *\"dry\"" /data/saver/health.json' || fail "the saver is not dry"
docker exec -u 10007:10007 "$NAME" node -e 'const h=JSON.parse(require("fs").readFileSync("/data/saver/health.json")).health;process.exit(h.sinceLookMs<10000&&h.looks>0&&h.sent===0?0:1)' || fail "the saver does not look, or it sent something"
docker exec -u 10008:10008 "$NAME" grep -q '"code"' /data/outsider/health.json || fail "the outsider gives no verdict"
docker exec -u 10011:10011 "$NAME" sh -c 'grep -q "\"mode\": *\"dry\"" /data/helper/health.json' || fail "the helper is not dry"
hidden gateway:10001 saver:10007 outsider:10008 helper:10011
docker exec -u 10011:10011 "$NAME" cat /run/sup/secrets/saver/keypair.json > /dev/null 2>&1 && fail "the helper can read the saver's key"
docker exec -u 10008:10008 "$NAME" cat /run/sup/secrets/saver/keypair.json > /dev/null 2>&1 && fail "the outsider can read the saver's key"
echo "memory: $(docker stats --no-stream --format '{{.MemUsage}}' "$NAME")"
stop
echo "VERIFIED: a dry saver keeper runs from the image, saver, outsider and helper as their own users, with their secrets hidden; stop in ${took}s"
if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then echo "- smoke saver: verified, stop ${took}s" >> "$GITHUB_STEP_SUMMARY"; fi
exit 0
