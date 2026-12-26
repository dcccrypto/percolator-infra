#!/bin/bash
# smoke-seat.sh IMAGE [INFRA_DIR] — the image as a price seat (ROLE=seat) and as the main task with the saver keeper (KEEPER=saver), run the way the
# Fargate tasks run it, everything dry, against a fake RPC on this host. The seat: a price set on the fake chain that names its throwaway key at
# place 1; gateway, shim, robot, orders feed and price server must stay up, hide their secrets and stop cleanly. The saver: saver and outsider look.
# Needs docker (with network host), node, curl. Signs nothing and reaches no chain.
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
const seat = key(), keys = [key(), seat, key()], set = Buffer.alloc(640); set[5] = 3;
[2n, 75n, 30n, 10n, 100n, 100n].forEach((v, i) => set.writeBigUInt64LE(v, 8 + 8 * i));
keys.forEach((k, i) => { const off = 200 + 48 * i; k.raw.copy(set, off); set.writeUInt32LE(1, off + 40); set[off + 44] = 1; });
writeFileSync(`${dir}/accounts.json`, JSON.stringify({ [m.singletons.pushSet]: { owner: m.programs.push_feed.id, data: set.toString("base64") } }));
const gz = (s) => gzipSync(s).toString("base64");
// places 1 and 3 of one operator, as aws/devnet/variables.tf has them: the pinned robot must take that
const providers = JSON.stringify([{ url: "https://a.one.invalid/", header: "x-api-key", key: "POOL_KEY_1" }, { url: "https://b.two.invalid/", callsPerSecond: 0.3 }, { url: "https://c.one.invalid/", header: "x-api-key", key: "POOL_KEY_3", sameOperator: true }]);
const secrets = { "smoke-rpc": "smoke-rpc-key-0123456789", pool1: "smoke-pool-key-one-0123456789", pool3: "smoke-pool-key-three-0123456789", ws: "smoke-ws-key-0123456789", saver: "smoke-saver-key-0123456789" };
const common = { LIVE: "off", MANIFEST_GZ_B64: gz(manifestText), GW_UPSTREAMS: "http://127.0.0.1:18898;rate=50", GW_RATE: "50", RPC_URLS: `http://127.0.0.1:18898/?api-key=${secrets["smoke-rpc"]};rate=50` };
const file = (name, env) => writeFileSync(`${dir}/${name}`, Object.entries(env).map(([k, v]) => `${k}=${v}`).join("\n") + "\n");
file("seat", { ...common, ROLE: "seat", ORDERS: "dry", SEAT_IDX: "1", SET_KEYS: keys.map((k) => k.pub).join(","), PUSHFEED_PUBKEY: seat.pub, PUSHFEED_KEYPAIR: seat.text,
  DENY_PUBKEYS: key().pub, PFP_TICK_PHASE_MS: "3333", ROBOT_PROVIDERS: providers, FEED_PROVIDERS: providers, POOL_KEY_1: secrets.pool1, POOL_KEY_3: secrets.pool3,
  ORDERS_WS_KEY: secrets.ws, ORDERS_WSS: "ws://127.0.0.1:18898", ORDERS_WSS_PAID: "ws://127.0.0.1:18898/paid?api-key=" });
writeFileSync(`${dir}/peer0`, keys[0].text);
file("seat-live", { ...common, ROLE: "seat", ORDERS: "live", ORDERS_PEERS: "ws://127.0.0.1:1,ws://127.0.0.1:1,ws://127.0.0.1:1", SEAT_IDX: "1", SET_KEYS: keys.map((k) => k.pub).join(","), PUSHFEED_PUBKEY: seat.pub, PUSHFEED_KEYPAIR: seat.text,
  DENY_PUBKEYS: key().pub, PFP_TICK_PHASE_MS: "3333", ROBOT_PROVIDERS: providers, FEED_PROVIDERS: providers, POOL_KEY_1: secrets.pool1, POOL_KEY_3: secrets.pool3,
  ORDERS_WS_KEY: secrets.ws, ORDERS_WSS: "ws://127.0.0.1:18898", ORDERS_WSS_PAID: "ws://127.0.0.1:18898/paid?api-key=" });
const keeper = key();
file("saver", { ...common, KEEPER: "saver", KEEPER_KEYPAIR: keeper.text, KEEPER_PUBKEY: keeper.pub, KEEPER_KEYS: keeper.pub, LITESTREAM_GZ_B64: gz("dbs:\n  - path: /data/indexer/lean.sqlite\n    replica:\n      type: file\n      path: /tmp/replica\n"),
  SAVER_RPC_URL: `http://127.0.0.1:18898/?api-key=${secrets.saver}`, SAVER_NODES: "http://127.0.0.1:18898/b,http://127.0.0.1:18898/c", OUTSIDER_NODES: "http://127.0.0.1:18898/d,http://127.0.0.1:18898/e" });
writeFileSync(`${dir}/hunt`, [seat.text, keeper.text, ...Object.values(secrets)].join("\n") + "\n");
JS
# calls the price server as server 1 of the set does (percolator-lean orders-server: x-peer, then a signature over the server's number)
cat > "$T/peer.mjs" <<'JS'
import { createPrivateKey, sign } from "node:crypto";
import { readFileSync } from "node:fs";
const seed = Buffer.from(JSON.parse(readFileSync(process.argv[2], "utf8")).slice(0, 32));
const key = createPrivateKey({ key: Buffer.concat([Buffer.from("302e020100300506032b657004220420", "hex"), seed]), format: "der", type: "pkcs8" });
const w = new WebSocket("ws://127.0.0.1:24852/", { headers: { "x-peer": "0" } });
const say = (x) => { console.log(x); process.exit(0); };
let asked = false;
w.onmessage = (e) => { const x = JSON.parse(String(e.data)); if (x.t !== "who") return; asked = true; w.send(JSON.stringify({ t: "iam", sig: sign(null, Buffer.from(`PLPEER1/0/1/${x.n}`), key).toString("base64") })); setTimeout(() => say("taken"), 3000); };
w.onclose = () => say(asked ? "refused" : "closed before it asked");
setTimeout(() => say("never asked"), 8000);
JS
node "$ROOT/images/devnet-one/fake-rpc.mjs" 18898 "$T/accounts.json" ws > "$T/rpc.log" 2>&1 & RPC=$!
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
  grep -q '^LEAN_CLUSTER=devnet\|^PFP_TICK_MS=' "$T/penv" || fail "could not read the process environments: the check would prove nothing"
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

# ---- the price seat ----
run seat; up gateway shim pushfeed feed orders
sleep 30
echo "status: $(status)"
for p in gateway shim pushfeed feed orders; do [ "$(field "$p" restarts1h)" = 0 ] || fail "$p restarted"; done
for p in keeper saver indexer litestream restore tunnel; do [ -z "$(field "$p" state)" ] || fail "$p runs in a seat"; done
curl -s -m 5 http://127.0.0.1:24852/ > "$T/orders.json" || fail "the price server does not answer"
node -e 'const h=JSON.parse(require("fs").readFileSync(process.argv[1]));if(!(h.idx===1&&Number(h.slot)>0&&h.peers===0))process.exit(1)' "$T/orders.json" || fail "not a dry price server with a slot: $(cat "$T/orders.json")"
first=$(node -e 'console.log(JSON.parse(require("fs").readFileSync(process.argv[1])).slot)' "$T/orders.json"); sleep 3
second=$(curl -s -m 5 http://127.0.0.1:24852/ | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.parse(s).slot))')
[ "$second" -gt "$first" ] || fail "the price server's slot does not move ($first, $second)"
curl -s -m 5 http://127.0.0.1:24870/ | grep -q '"ok":true' || fail "the shim has no blockhash"
curl -s -m 5 http://127.0.0.1:24860/ | grep -q '"nodes"' || fail "the orders feed does not answer"
docker exec -u 10006:10006 "$NAME" sh -c 'grep -q "\"keyIdx\": *1" /data/pushfeed/health.json && grep -q "\"dryRun\": *true" /data/pushfeed/health.json' || fail "the robot is not dry at place 1"
docker logs "$NAME" > "$T/logs" 2>&1
grep -qF 'ALERT devnet-one' "$T/logs" && fail "an alert on a first start"
grep -qF 'PFP POST ' "$T/logs" && fail "a dry seat sent a post"
hidden gateway:10001 shim:10009 pushfeed:10006 feed:10006 orders:10006
for who in 10001:pushfeed/keypair.json 10006:gateway/rpc.urls 10009:pushfeed/keypair.json 10009:pushfeed/ws.key; do
  docker exec -u "${who%%:*}:${who%%:*}" "$NAME" cat "/run/sup/secrets/${who#*:}" > /dev/null 2>&1 && fail "uid ${who%%:*} can read ${who#*:}"
done
echo "memory: $(docker stats --no-stream --format '{{.MemUsage}}' "$NAME")"
# dry signs nothing with anybody: who holds a real key of the set is not taken as a server
got=$(node "$T/peer.mjs" "$T/peer0"); [ "$got" = refused ] || fail "a dry price server and a caller with the set's key 0: $got"
stop; seat_took=$took
# the same caller at a live seat is taken, so the refusal above is the dry switch and not a bad caller
run seat-live; up gateway shim pushfeed feed orders
got=$(node "$T/peer.mjs" "$T/peer0"); [ "$got" = taken ] || fail "a live price server and a caller with the set's key 0: $got"
stop

# ---- the saver and the outsider ----
run saver; up gateway saver outsider
sleep 30
echo "status: $(status)"
for p in gateway saver outsider; do [ "$(field "$p" restarts1h)" = 0 ] || fail "$p restarted"; done
[ -z "$(field keeper state)" ] || fail "the launch keeper runs beside the saver"
docker exec -u 10007:10007 "$NAME" sh -c 'grep -q "\"mode\": *\"dry\"" /data/saver/health.json' || fail "the saver is not dry"
docker exec -u 10007:10007 "$NAME" node -e 'const h=JSON.parse(require("fs").readFileSync("/data/saver/health.json")).health;process.exit(h.sinceLookMs<10000&&h.looks>0&&h.sent===0?0:1)' || fail "the saver does not look, or it sent something"
docker exec -u 10008:10008 "$NAME" grep -q '"code"' /data/outsider/health.json || fail "the outsider gives no verdict"
hidden gateway:10001 saver:10007 outsider:10008
docker exec -u 10008:10008 "$NAME" cat /run/sup/secrets/saver/keypair.json > /dev/null 2>&1 && fail "the outsider can read the saver's key"
echo "memory: $(docker stats --no-stream --format '{{.MemUsage}}' "$NAME")"
stop
echo "VERIFIED: a dry price seat and a dry saver keeper run from the one image, as their own users, with their secrets hidden; stop in ${seat_took}s and ${took}s"
if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then echo "- smoke price seat and saver: verified, stop ${seat_took}s / ${took}s" >> "$GITHUB_STEP_SUMMARY"; fi
exit 0
