// ROLE=seat: one home of one price key outside the Mac, in a task of its own (aws/devnet/seats.tf). And KEEPER=saver: the keeper of #612 in the
// main task. Stack-wide behaviour is in stack.test.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { generateKeyPairSync } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import * as stack from "./stack.mjs"; // as a namespace: on a head without these roles each test fails on its own behaviour
const { base58, buildStack, SECRET_ENV, watchRobot, watchServer, saverAlive, providers, serverLine } = stack;

const key = () => {
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const seed = privateKey.export({ format: "der", type: "pkcs8" }).subarray(-32), pub = publicKey.export({ format: "der", type: "spki" }).subarray(-32);
  return { text: JSON.stringify([...seed, ...pub]), pub: base58(pub) };
};
const [MAC0, SEAT, OTHER, KEEP, SAVE] = [key(), key(), key(), key(), key()];
const gz = (s) => gzipSync(s).toString("base64");
const MANIFEST = gz(readFileSync(new URL("../../hosts/manifest/devnet2/stack-manifest.public.json", import.meta.url), "utf8"));
const RPC = "https://rpc.example/?api-key=abcdefghijklmnopqrstuvwxyz", WSKEY = "wskey-wskey-wskey-0123456789", K1 = "pool-key-one-0123456789", K3 = "pool-key-three-0123456789";
const entry = (url, o = {}) => ({ url, ...o });
const ROBOT = JSON.stringify([entry("https://mainnet.helius-rpc.com/", { header: "x-api-key", key: "POOL_KEY_1" }), entry("https://api.mainnet-beta.solana.com", { callsPerSecond: 0.3 }), entry("https://other.example/", { header: "x-api-key", key: "POOL_KEY_3" })]);
const PEERS = "wss://p1.example,wss://p2.example,wss://p3.example";
// what aws/devnet/seats.tf sets
const env = (over = {}) => ({
  ROLE: "seat", LIVE: "off", ORDERS: "dry", SEAT_IDX: "1", SET_KEYS: [MAC0.pub, SEAT.pub, OTHER.pub].join(","), MANIFEST_GZ_B64: MANIFEST,
  PUSHFEED_PUBKEY: SEAT.pub, PUSHFEED_KEYPAIR: SEAT.text, DENY_PUBKEYS: MAC0.pub, GW_UPSTREAMS: "http://127.0.0.1:9", RPC_URLS: RPC, PFP_TICK_PHASE_MS: "3333",
  ROBOT_PROVIDERS: ROBOT, FEED_PROVIDERS: ROBOT, POOL_KEY_1: K1, POOL_KEY_3: K3, ORDERS_WS_KEY: WSKEY, ORDERS_PEERS: PEERS, ...over,
});
const build = (t, e = env()) => {
  const root = mkdtempSync(join(tmpdir(), "seat-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const out = buildStack(e, { run: join(root, "run"), data: join(root, "data"), tmp: join(root, "tmp"), app: "/app" });
  return { ...out, root, spec: (n) => out.specs.find((s) => s.name === n) };
};
const orders = (s) => JSON.parse(readFileSync(s.spec("orders").env.CFG, "utf8"));

test("a seat is a gateway, the node shim, the price robot, the orders feed and one price server; nothing of the rest of the stack", (t) => {
  const s = build(t);
  assert.deepEqual(s.specs.map((x) => x.name), ["gateway", "shim", "pushfeed", "feed", "orders"]);
  assert.deepEqual(build(t, env({ TUNNEL_TOKEN: "tunnel-token-0123456789" })).specs.map((x) => x.name), ["gateway", "shim", "pushfeed", "feed", "orders", "tunnel"]);
  assert.equal(s.spec("pushfeed").cwd, "/app/price");
  assert.equal(s.spec("feed").cwd, "/app/price");
  assert.ok(s.spec("orders").cmd.includes("/app/orders/orders-server.mjs"));
  // the server reads the file the feed writes: one user
  assert.equal(s.spec("orders").uid, s.spec("feed").uid);
  assert.equal(orders(s).markets, s.spec("feed").env.OF_MARKETS);
  assert.equal(s.spec("feed").env.OF_FEEDS, s.spec("pushfeed").env.PFP_USER_FEEDS_STATE);
  // one file a post and none is ever removed: a full disk fails the post
  assert.equal(s.spec("pushfeed").env.PFP_ARCHIVE_DIR, undefined);
  assert.equal(s.spec("feed").env.OF_RPC_URL, orders(s).rpc, "both read the chain through the shim");
  assert.equal(s.spec("shim").env.UP, "http://127.0.0.1:8821/orders");
  assert.match(s.spec("gateway").env.GW_LABEL_RATES, /orders=30,pushfeed=6/);
  for (const p of s.specs.filter((x) => x.name !== "tunnel")) assert.ok(p.alive, `${p.name} is started again when it hangs`);
  assert.throws(() => build(t, env({ ROLE: "pusher" })), /ROLE is all or seat/);
});

test("dry is dry: the robot does not sign, and the price server has no other server to sign with", (t) => {
  const s = build(t);
  assert.ok(!s.spec("pushfeed").cmd.includes("--live"));
  assert.deepEqual(orders(s).peers, ["ws://127.0.0.1:1", "ws://127.0.0.1:1", "ws://127.0.0.1:1"]);
  // one setting each: the robot's does not open the price server, and the other way round
  const robot = build(t, env({ LIVE: "on" }));
  assert.ok(robot.spec("pushfeed").cmd.includes("--live"));
  assert.deepEqual(orders(robot).peers, orders(s).peers);
  // and no caller can be another server: whoever holds the other keys of the set (the Mac does) proves nothing to a dry one
  const set = [MAC0.pub, SEAT.pub, OTHER.pub], dryKeys = orders(s).keys;
  assert.equal(dryKeys[1], SEAT.pub, "its own place");
  assert.ok(!set.includes(dryKeys[0]) && !set.includes(dryKeys[2]) && dryKeys[0] !== dryKeys[2], "strangers in the other places");
  for (const k of dryKeys) assert.match(k, /^[1-9A-HJ-NP-Za-km-z]{32,44}$/);
  assert.deepEqual(orders(robot).keys.map((k, i) => i === 1 ? k : set.includes(k)), [false, SEAT.pub, false], "the robot's switch does not open the server");
  const server = build(t, env({ ORDERS: "live" }));
  assert.deepEqual(orders(server).keys, set);
  assert.ok(!server.spec("pushfeed").cmd.includes("--live"));
  assert.deepEqual(orders(server).peers, PEERS.split(","));
  assert.equal(orders(server).idx, 1);
  assert.equal(orders(server).port, 24852);
  assert.equal(orders(server).host, "127.0.0.1", "only the tunnel reaches it");
  assert.equal(orders(server).via, "cf-connecting-ip", "a caller is limited by their own address, not the tunnel's");
  assert.throws(() => build(t, env({ ORDERS: "on" })), /ORDERS is dry or live/);
});

test("the seat's key must be the set's key at its place, never a key the settings deny", (t) => {
  assert.equal(build(t).spec("orders").refused, null);
  for (const p of ["pushfeed", "orders"]) {
    assert.match(build(t, env({ SEAT_IDX: "2" })).spec(p).refused, /the set's key 2 is/);
    assert.match(build(t, env({ DENY_PUBKEYS: SEAT.pub })).spec(p).refused, /key of the Mac/);
    assert.match(build(t, env({ PUSHFEED_PUBKEY: OTHER.pub, DENY_PUBKEYS: "" })).spec(p).refused, /the settings expect/);
  }
  assert.throws(() => build(t, env({ SEAT_IDX: "0" })), /the Mac keeps 0/);
  assert.throws(() => build(t, env({ SET_KEYS: `${MAC0.pub},${SEAT.pub}` })), /three keys/);
  assert.throws(() => build(t, env({ PUSHFEED_KEYPAIR: "" })), /PUSHFEED_KEYPAIR is required/);
});

test("providers: a key is named by its secret and read from a file, never written into the settings, an environment or a command line", (t) => {
  const s = build(t, env({ TUNNEL_TOKEN: "tunnel-token-0123456789" }));
  const list = JSON.parse(readFileSync(s.spec("pushfeed").env.PFP_PROVIDERS, "utf8"));
  assert.deepEqual(list.map((p) => [p.url, p.header, p.callsPerSecond, p.key]), [
    ["https://mainnet.helius-rpc.com/", "x-api-key", undefined, undefined], ["https://api.mainnet-beta.solana.com", undefined, 0.3, undefined], ["https://other.example/", "x-api-key", undefined, undefined]]);
  assert.equal(readFileSync(list[0].keyFile, "utf8"), K1);
  assert.equal(readFileSync(list[2].keyFile, "utf8"), K3);
  assert.notEqual(s.spec("feed").env.OF_PROVIDERS, s.spec("pushfeed").env.PFP_PROVIDERS, "the feed has its own list: its calls a second differ");
  const visible = JSON.stringify([s.specs.map((x) => [x.cmd, x.env]), list, orders(s)]);
  for (const secret of [K1, K3, WSKEY, SEAT.text, "abcdefghijklmnopqrstuvwxyz", "tunnel-token-0123456789"]) {
    assert.ok(!visible.includes(secret), "no secret in a command, an environment or a settings file");
    assert.ok(s.secrets.includes(secret), "redacted in the log");
  }
  for (const n of ["POOL_KEY_1", "POOL_KEY_3", "ORDERS_WS_KEY"]) assert.ok(SECRET_ENV.includes(n), `${n} is dropped from the supervisor's environment`);
  assert.equal(readFileSync(orders(s).wssKeyFile, "utf8"), WSKEY);
  assert.notEqual(s.spec("shim").env.WSS_KEY, orders(s).wssKeyFile, "the shim has its own user and its own copy");
  const path = (n) => `/run/x/${n}`;
  assert.throws(() => providers("[]", path), /exactly three/);
  assert.throws(() => providers("x", path), /not JSON/);
  assert.throws(() => providers(JSON.stringify([{ url: "a", keyFile: "/etc/passwd" }, {}, {}]), path), /never by `keyFile`/);
  assert.throws(() => providers(JSON.stringify([{ url: "a", key: "KEEPER_KEYPAIR" }, {}, {}]), path), /POOL_KEY_/);
  assert.throws(() => build(t, env({ POOL_KEY_3: "" })), /POOL_KEY_3 is required/);
});

test("a robot that stops counting is reported while the other home still works", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "seatwatch-")); t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "health.json"), MIN = 60_000;
  const health = (now, o = {}) => writeFileSync(file, JSON.stringify({ keyIdx: 1, txLanded: 0, payerLow: false, lastError: "HTTP 429", markets: { M: { lastValue: { atSec: now / 1000 } } }, ...o }));
  /** one reading a minute for `minutes`, with what the file says at that time */
  const run = (w, from, minutes, o) => { let out = []; for (let i = 1; i <= minutes; i++) { const now = from + i * MIN; health(now, typeof o === "function" ? o(i) : o); out = w(now); } return out; };

  const w = watchRobot({ healthFile: file, live: true, born: 0 });
  assert.deepEqual(w(MIN), [], "no file yet");
  assert.deepEqual(run(w, 0, 20, (i) => ({ txLanded: i })), [], "landing");
  assert.deepEqual(run(w, 20 * MIN, 9, { txLanded: 20 }), [], "not yet 10 minutes");
  assert.match(run(w, 29 * MIN, 3, { txLanded: 20 }).join(), /landed no price for 10 min: HTTP 429/);
  assert.match(run(w, 33 * MIN, 12, (i) => ({ txLanded: 40 + i, markets: { M: {} } })).join(), /read no price for 10 min \(1 markets\)/);
  assert.match(run(w, 45 * MIN, 1, { txLanded: 99, payerLow: true }).join(), /low on SOL/);
  assert.match(run(w, 46 * MIN, 1, { keyIdx: null, txLanded: 99 }).join(), /no longer in the price set/);
  const dry = watchRobot({ healthFile: file, live: false, born: 0 });
  assert.deepEqual(run(dry, 0, 30, {}), [], "a dry robot lands nothing");
  const idle = watchRobot({ healthFile: file, live: true, born: 0 });
  assert.match(run(idle, 0, 31, { markets: {} }).join(), /served no market for 30 min/);
  const silent = watchRobot({ healthFile: join(dir, "none.json"), live: false, born: 0 });
  assert.match(silent(11 * MIN).join(), /written no health/);
});

test("a price server with an old price, or (live) with no other server, or that does not answer, is reported", () => {
  const MIN = 60_000, fresh = { markets: [{ id: "M", priceAgeMs: 800 }], peers: 2 };
  const run = (w, from, minutes, h) => { for (let i = 1; i <= minutes; i++) w.see(h, from + i * MIN); return w.notes(from + minutes * MIN).join(); };
  const w = watchServer({ live: true, born: 0 });
  assert.equal(run(w, 0, 10, fresh), "");
  assert.match(run(w, 10 * MIN, 6, { markets: [{ id: "M", priceAgeMs: 90_000 }], peers: 2 }), /no fresh price for any market/);
  assert.match(run(w, 16 * MIN, 6, { ...fresh, peers: 0 }), /no other price server/);
  assert.equal(run(watchServer({ live: false, born: 0 }), 0, 30, { ...fresh, peers: 0 }), "", "dry: it has none by design");
  assert.equal(run(watchServer({ live: true, born: 0 }), 0, 30, { markets: [], peers: 1 }), "", "no market is no old price");
  assert.match(run(watchServer({ live: true, born: 0 }), 0, 30, null), /no fresh price/);
});

test("a seat says in one line what its price server sees", () => {
  assert.equal(serverLine({ slot: "77", peers: 0, ws: "paid", markets: [{ id: "A", priceAgeMs: 900 }, { id: "B", priceAgeMs: null }, { id: "C", priceAgeMs: 45_000 }] }), "sup: price server slot=77 peers=0 markets=3 fresh=1 websocket=paid");
  assert.equal(serverLine(null), "sup: price server does not answer");
});

// ---- the main task with KEEPER=saver ----
const main = (over = {}) => ({
  KEEPER: "saver", LIVE: "off", MANIFEST_GZ_B64: MANIFEST, LITESTREAM_GZ_B64: gz("dbs: []\n"), GW_UPSTREAMS: "http://127.0.0.1:9", RPC_URLS: RPC,
  KEEPER_KEYPAIR: KEEP.text, KEEPER_PUBKEY: KEEP.pub, KEEPER_KEYS: `${KEEP.pub},${SAVE.pub}`, DENY_PUBKEYS: MAC0.pub,
  SAVER_RPC_URL: "https://keyed.example/?api-key=saverkeysaverkey0123456789", SAVER_NODES: "https://one.example,https://two.example", OUTSIDER_NODES: "https://one.example,https://two.example", ...over,
});

test("KEEPER=saver runs the saver and the outsider instead of the launch keeper", (t) => {
  const s = build(t, main());
  assert.deepEqual(s.specs.map((x) => x.name), ["gateway", "saver", "outsider", "restore", "litestream", "indexer"]);
  const saver = s.spec("saver"), outsider = s.spec("outsider");
  assert.equal(saver.cwd, "/app/saver");
  assert.equal(saver.env.LEAN_KEEPER, "saver");
  // its key is filled for days and its nodes are public: a node that invents work may not spend at the highest fee (keeper#612)
  assert.equal(saver.env.LEAN_FEE_MAX, "100000");
  assert.equal(build(t, main({ LEAN_FEE_MAX: "1000000" })).spec("saver").env.LEAN_FEE_MAX, "1000000");
  assert.equal(outsider.env.LEAN_KEEPER, "outsider");
  assert.equal(outsider.env.LEAN_KEYPAIR, undefined, "the outsider has no key");
  assert.equal(outsider.env.LEAN_WATCH_KEYS, `${KEEP.pub},${SAVE.pub}`);
  assert.ok(!saver.cmd.includes("--live") && !outsider.cmd.includes("--live"));
  const live = build(t, main({ LIVE: "on" }));
  assert.ok(live.spec("saver").cmd.includes("--live"));
  assert.ok(!live.spec("outsider").cmd.includes("--live"), "the outsider never signs");
  // the launch keeper is what runs when nothing is said
  assert.ok(build(t, main({ KEEPER: undefined })).spec("keeper"));
  assert.throws(() => build(t, main({ KEEPER: "both" })), /KEEPER is launch or saver/);
});

test("the saver's keyed node is a file; it has three nodes and the outsider two", (t) => {
  const s = build(t, main()), saver = s.spec("saver");
  assert.ok(saver.env.LEAN_RPC_URL_SECRET_FILE, "the keyed url is handed over as a file");
  assert.equal(readFileSync(saver.env.LEAN_RPC_URL_SECRET_FILE, "utf8"), "https://keyed.example/?api-key=saverkeysaverkey0123456789");
  assert.equal(saver.env.LEAN_RPC_URL, undefined);
  assert.equal(saver.env.LEAN_RPC_FALLBACKS, "https://one.example,https://two.example");
  assert.ok(saver.cmd.join(" ").includes("--import file:///app/sup/env-from-file.mjs"));
  assert.ok(!JSON.stringify(s.specs.map((x) => [x.cmd, x.env])).includes("saverkeysaverkey0123456789"));
  assert.ok(SECRET_ENV.includes("SAVER_RPC_URL") && SECRET_ENV.includes("OUTSIDER_RPC_URL"));
  const plain = build(t, main({ SAVER_RPC_URL: undefined, SAVER_NODES: "https://a.example,https://b.example,https://c.example" })).spec("saver");
  assert.equal(plain.env.LEAN_RPC_URL, "https://a.example");
  assert.equal(plain.env.LEAN_RPC_FALLBACKS, "https://b.example,https://c.example");
  // the gateway's options after a url are not part of it: a node asked with them refuses
  const opts = build(t, main({ SAVER_RPC_URL: "https://keyed.example/?api-key=saverkeysaverkey0123456789;rate=50;gpa=1" })).spec("saver");
  assert.equal(readFileSync(opts.env.LEAN_RPC_URL_SECRET_FILE, "utf8"), "https://keyed.example/?api-key=saverkeysaverkey0123456789");
  assert.throws(() => build(t, main({ SAVER_RPC_URL: undefined })), /saver needs at least three nodes/);
  assert.throws(() => build(t, main({ OUTSIDER_NODES: "https://one.example" })), /outsider needs at least two nodes/);
});

test("a saver that only writes its file is started again; the outsider's verdict is the keeper alarm", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "saver-")); t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "health.json"), alive = saverAlive(file), old = { startedAt: Date.now() - 600_000 };
  const write = (sinceLookMs) => writeFileSync(file, JSON.stringify({ health: { sinceLookMs }, writtenAt: new Date().toISOString() }));
  write(2_000); assert.equal(alive(old), true);
  write(90_000); assert.equal(alive(old), false, "it writes, and it has not looked for 90 s");
  write(90_000); assert.equal(alive({ startedAt: Date.now() }), true, "a start has its grace");

  const verdict = (s) => writeFileSync(s.spec("outsider").env.LEAN_HEALTH_FILE, JSON.stringify({ health: { code: 2, reasons: ["pool X has not been looked after for 90 s"] }, writtenAt: new Date().toISOString() }));
  const s = build(t, main({ LIVE: "on" }));
  verdict(s);
  const now = Date.now();
  assert.deepEqual(s.notes(now), [], "not at once");
  assert.match(s.notes(now + 121_000).join(), /keeper has reported a fault for 2 min: pool X/);
  // dry, code 2 is what the outsider says before the first market has a seat: an ALERT for it would hold the one process alarm on, and a later dead process would send no mail
  const dry = build(t, main());
  verdict(dry);
  dry.notes(now);
  assert.deepEqual(dry.notes(now + 121_000), []);
});

test("one apply never restarts both seats at once: seat b's service waits for seat a's", () => {
  const tf = readFileSync(new URL("../../aws/devnet/seats.tf", import.meta.url), "utf8");
  const b = tf.slice(tf.indexOf('resource "aws_ecs_service" "seat_b"'), tf.indexOf('resource "aws_cloudwatch_metric_alarm" "seat_down"'));
  assert.match(b, /depends_on = \[aws_ecs_service\.seat_a,/);
});

test("each seat's service is in the one subnet of its own zone (the plan's mock gives both subnets one id, so it is read here)", () => {
  const tf = readFileSync(new URL("../../aws/devnet/seats.tf", import.meta.url), "utf8");
  for (const k of ["a", "b"]) assert.ok(tf.includes(`subnets          = [aws_subnet.public[local.seats["${k}"].subnet].id]`), k);
  assert.match(tf, /a = \{ subnet = "a",[\s\S]*b = \{ subnet = "b",/);
});

test("check-keys lets a Mac price key go up only to a seat, only when named, and only if it is a movable one", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "checkkeys-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const price = key(), other = key(), vars = join(dir, "variables.tf");
  writeFileSync(vars, `variable "mac_pubkeys" {\n  default = [\n    "${price.pub}",\n    "${other.pub}",\n  ]\n}\nvariable "movable_pubkeys" {\n  default = [\n    "${price.pub}",\n  ]\n}\n`);
  const check = (file, k, takesOver) => {
    const up = mkdtempSync(join(dir, "up-"));
    writeFileSync(join(up, file), k.text);
    return spawnSync(process.execPath, [fileURLToPath(new URL("../../aws/scripts/check-keys.mjs", import.meta.url)), up, vars], { env: { PATH: process.env.PATH, SEAT_TAKES_OVER: takesOver }, encoding: "utf8" }).status;
  };
  assert.equal(check("seat-a-keypair", price, price.pub), 0, "named, movable, a seat");
  assert.equal(check("seat-a-keypair", price, ""), 1, "not named");
  assert.equal(check("seat-a-keypair", other, other.pub), 1, "a Mac key that is no price seat");
  assert.equal(check("keeper-keypair", price, price.pub), 1, "not a seat");
});
