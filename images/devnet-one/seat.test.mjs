// ROLE=seat: one long-tail price seat in a task of its own (aws/devnet/seats.tf).
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { generateKeyPairSync } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import * as stack from "./stack.mjs"; // as a namespace: on a head without the seat role each test fails on its own behaviour
const { base58, buildStack, SECRET_ENV, UID, watchSeat } = stack;

const key = () => {
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const seed = privateKey.export({ format: "der", type: "pkcs8" }).subarray(-32), pub = publicKey.export({ format: "der", type: "spki" }).subarray(-32);
  return { text: JSON.stringify([...seed, ...pub]), pub: base58(pub) };
};
const SEAT = key(), MAC = key();
const gz = (s) => gzipSync(s).toString("base64");
const MANIFEST = gz(readFileSync(new URL("../../hosts/manifest/devnet2/stack-manifest.public.json", import.meta.url), "utf8"));
const RPC = "https://rpc.example/?api-key=abcdefghijklmnopqrstuvwxyz";
const POOL = "https://pool.example/?api-key=poolkeypoolkeypoolkey0123456789";
// exactly what aws/devnet/seats.tf sets, and no more: no keeper key, no database copy settings
const env = (over = {}) => ({
  ROLE: "seat", PUSHFEED: "on", LIVE: "off", MANIFEST_GZ_B64: MANIFEST, PUSHFEED_PUBKEY: SEAT.pub, PUSHFEED_KEYPAIR: SEAT.text, DENY_PUBKEYS: MAC.pub,
  GW_UPSTREAMS: "http://127.0.0.1:9", RPC_URLS: RPC, PFP_TICK_PHASE_MS: "3333", ...over,
});
const build = (t, e = env()) => {
  const root = mkdtempSync(join(tmpdir(), "seat-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const out = buildStack(e, { run: join(root, "run"), data: join(root, "data"), tmp: join(root, "tmp"), app: "/app" });
  return { ...out, root, spec: (n) => out.specs.find((s) => s.name === n) };
};

test("a seat is a gateway and a pusher, and needs nothing of the rest of the stack", (t) => {
  const s = build(t);
  assert.deepEqual(s.specs.map((x) => x.name), ["gateway", "pushfeed"]);
  const p = s.spec("pushfeed");
  assert.equal(p.refused, null);
  assert.equal(p.uid, UID.pushfeed);
  assert.deepEqual(p.after, ["gateway"]);
  assert.ok(!p.cmd.includes("--live"));
  assert.ok(build(t, env({ LIVE: "on" })).spec("pushfeed").cmd.includes("--live"));
  assert.equal(p.env.PFP_STANDBY, "1", "it waits for its place in the set instead of exiting");
  assert.equal(p.env.PFP_TICK_PHASE_MS, "3333");
  assert.equal(p.env.PFP_USER_FEEDS, "1");
  assert.equal(p.env.PFP_RPC_URL, "http://127.0.0.1:8821/pushfeed");
  assert.equal(p.env.PFP_LOW_BALANCE_SOL, "0.2", "days of warning, not hours");
  assert.ok(p.alive && p.graceMs >= 300_000, "a pusher that hangs is started again");
  assert.throws(() => build(t, env({ ROLE: "pusher" })), /ROLE is all or seat/);
});

test("a seat is woken like the Mac's and may read pools by a keyed url; neither url is in an environment or a command line", async (t) => {
  const s = build(t, env({ POOL_RPC_URL: POOL })), p = s.spec("pushfeed");
  assert.equal(p.env.PFP_WS_WAKE, "1");
  assert.equal(p.env.PFP_WARM, "1");
  // asserted before any file is read: a url passed as a plain setting must fail as that, not as a missing path
  assert.notEqual(p.env.PFP_POOL_RPC_URL, POOL, "the keyed url is no plain setting");
  assert.ok(p.env.PFP_WS_URL_SECRET_FILE && p.env.PFP_POOL_RPC_URL_SECRET_FILE, "both urls are handed over as files");
  assert.equal(readFileSync(p.env.PFP_WS_URL_SECRET_FILE, "utf8"), "wss://rpc.example/?api-key=abcdefghijklmnopqrstuvwxyz");
  assert.equal(readFileSync(p.env.PFP_POOL_RPC_URL_SECRET_FILE, "utf8"), POOL);
  assert.ok(p.cmd.join(" ").includes("--import file:///app/sup/env-from-file.mjs --import tsx/esm"), "the files are read before the pusher starts");
  const visible = JSON.stringify(s.specs.map((x) => [x.cmd, x.env]));
  for (const secret of ["abcdefghijklmnopqrstuvwxyz", "poolkeypoolkeypoolkey0123456789", SEAT.text]) assert.ok(!visible.includes(secret));
  assert.ok(s.secrets.includes(POOL) && s.secrets.includes("poolkeypoolkeypoolkey0123456789") && s.secrets.includes(SEAT.text), "redacted in the log");
  assert.ok(SECRET_ENV.includes("POOL_RPC_URL"), "dropped from the supervisor's environment");
  const bare = build(t, env({ RPC_URLS: undefined })).spec("pushfeed").env;
  assert.equal(bare.PFP_WS_WAKE, undefined);
  assert.equal(bare.PFP_POOL_RPC_URL_SECRET_FILE, undefined);
});

test("a seat refuses a key of the Mac, and a key that is not the one the settings name", (t) => {
  assert.match(build(t, env({ PUSHFEED_KEYPAIR: MAC.text, PUSHFEED_PUBKEY: MAC.pub })).spec("pushfeed").refused, /key of the Mac/);
  assert.match(build(t, env({ PUSHFEED_PUBKEY: MAC.pub, DENY_PUBKEYS: "" })).spec("pushfeed").refused, /the settings expect/);
  assert.throws(() => build(t, env({ PUSHFEED_KEYPAIR: "" })), /PUSHFEED_KEYPAIR is required/);
});

test("a seat that stops counting is reported while the other home still works", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "seatwatch-")); t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "health.json"), MIN = 60_000;
  const health = (now, o = {}) => writeFileSync(file, JSON.stringify({ keyIdx: 3, txLanded: 0, payerLow: false, lastError: "HTTP 429", markets: { M: { lastValue: { atSec: now / 1000 } } }, ...o }));
  /** one reading a minute for `minutes`, with what the file says at that time */
  const run = (w, from, minutes, o) => { let out = []; for (let i = 1; i <= minutes; i++) { const now = from + i * MIN; health(now, typeof o === "function" ? o(i) : o); out = w(now); } return out; };

  const w = watchSeat({ healthFile: file, live: true, born: 0 });
  assert.deepEqual(w(MIN), [], "no file yet");
  assert.deepEqual(run(w, 0, 20, (i) => ({ txLanded: i })), [], "landing");
  assert.deepEqual(run(w, 20 * MIN, 9, { txLanded: 20 }), [], "not yet 10 minutes");
  assert.match(run(w, 29 * MIN, 3, { txLanded: 20 }).join(), /landed no price for 10 min: HTTP 429/);
  assert.deepEqual(run(w, 32 * MIN, 1, { txLanded: 1 }), [], "a restart counts from zero again: that is a landing too");
  assert.match(run(w, 33 * MIN, 12, (i) => ({ txLanded: 1 + i, markets: { M: {} } })).join(), /read no price for 10 min \(1 markets\)/);
  assert.match(run(w, 45 * MIN, 1, { txLanded: 99, payerLow: true }).join(), /low on SOL/);
  assert.match(run(w, 46 * MIN, 1, { keyIdx: null, txLanded: 99 }).join(), /no longer in the price set/);

  const waiting = watchSeat({ healthFile: file, live: true, born: 0 });
  assert.deepEqual(run(waiting, 0, 30, { keyIdx: null }), [], "waiting for its place is not a fault");
  assert.match(run(waiting, 30 * MIN, 12, { keyIdx: null, markets: { M: {} } }).join(), /read no price/, "but a seat that cannot read its sources is, before it is let in");
  const dry = watchSeat({ healthFile: file, live: false, born: 0 });
  assert.deepEqual(run(dry, 0, 30, {}), [], "a dry seat lands nothing");
  const idle = watchSeat({ healthFile: file, live: true, born: 0 });
  assert.deepEqual(run(idle, 0, 29, { markets: {} }), [], "no market awake, for a while");
  assert.match(run(idle, 29 * MIN, 2, { markets: {} }).join(), /served no market for 30 min/, "a restarted seat that cannot list the markets would else be silently dead");
});

test("the seat's alerts are the supervisor's alerts", (t) => {
  const s = build(t, env({ LIVE: "on" })), health = s.spec("pushfeed").env.PFP_HEALTH_FILE;
  assert.deepEqual(s.notes(Date.now()), []);
  writeFileSync(health, JSON.stringify({ keyIdx: 3, txLanded: 1, payerLow: true, markets: {} }));
  assert.match(s.notes(Date.now()).join(), /low on SOL/);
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
  const check = (file, key, takesOver) => {
    const up = mkdtempSync(join(dir, "up-"));
    writeFileSync(join(up, file), key.text);
    return spawnSync(process.execPath, [fileURLToPath(new URL("../../aws/scripts/check-keys.mjs", import.meta.url)), up, vars], { env: { PATH: process.env.PATH, SEAT_TAKES_OVER: takesOver }, encoding: "utf8" }).status;
  };
  assert.equal(check("seat-a-keypair", price, price.pub), 0, "named, movable, a seat");
  assert.equal(check("seat-a-keypair", price, ""), 1, "not named");
  assert.equal(check("seat-a-keypair", other, other.pub), 1, "a Mac key that is no price seat");
  assert.equal(check("keeper-keypair", price, price.pub), 1, "not a seat");
});
