// KEEPER=saver: the keeper of #612 in the main task, in place of the launch keeper. Stack-wide behaviour is in stack.test.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import * as stack from "./stack.mjs"; // as a namespace: on a head without these roles each test fails on its own behaviour
const { base58, buildStack, SECRET_ENV, saverAlive } = stack;

const key = () => {
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const seed = privateKey.export({ format: "der", type: "pkcs8" }).subarray(-32), pub = publicKey.export({ format: "der", type: "spki" }).subarray(-32);
  return { text: JSON.stringify([...seed, ...pub]), pub: base58(pub) };
};
const [MAC0, KEEP, SAVE] = [key(), key(), key()];
const gz = (s) => gzipSync(s).toString("base64");
const MANIFEST = gz(readFileSync(new URL("../../hosts/manifest/devnet2/stack-manifest.public.json", import.meta.url), "utf8"));
const RPC = "https://rpc.example/?api-key=abcdefghijklmnopqrstuvwxyz";
const build = (t, e) => {
  const root = mkdtempSync(join(tmpdir(), "saver-stack-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const out = buildStack(e, { run: join(root, "run"), data: join(root, "data"), tmp: join(root, "tmp"), app: "/app" });
  return { ...out, root, spec: (n) => out.specs.find((s) => s.name === n) };
};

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

test("the outsider asks a keyed node itself: its own, else the saver's; without one it reads through the task's gateway", (t) => {
  const nodes = (o) => [o.env.LEAN_RPC_URL_SECRET_FILE ? readFileSync(o.env.LEAN_RPC_URL_SECRET_FILE, "utf8") : o.env.LEAN_RPC_URL, ...o.env.LEAN_RPC_FALLBACKS.split(",")];
  const s = build(t, main()).spec("outsider");
  assert.deepEqual(nodes(s), ["https://keyed.example/?api-key=saverkeysaverkey0123456789", "https://one.example", "https://two.example"]);
  assert.deepEqual(s.after, []);
  assert.ok(!JSON.stringify([s.cmd, s.env]).includes("saverkeysaverkey0123456789"));
  const own = build(t, main({ OUTSIDER_RPC_URL: "https://other.example/?api-key=outsiderkey0123456789abcdef;rate=5" })).spec("outsider");
  assert.equal(nodes(own)[0], "https://other.example/?api-key=outsiderkey0123456789abcdef");
  const none = build(t, main({ SAVER_RPC_URL: undefined, SAVER_NODES: "https://a.example,https://b.example,https://c.example" })).spec("outsider");
  assert.deepEqual(nodes(none), ["https://one.example", "https://two.example", "http://127.0.0.1:8821/outsider"]);
  assert.deepEqual(none.after, ["gateway"]);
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

test("without a keyed node the outsider reads through this task's gateway, behind its free nodes; the saver does not", (t) => {
  const s = build(t, main({ GW_PORT: "8899", SAVER_RPC_URL: undefined, SAVER_NODES: "https://a.example,https://b.example,https://c.example" })), saver = s.spec("saver"), outsider = s.spec("outsider"), gw = "http://127.0.0.1:8899/outsider";
  assert.deepEqual([outsider.env.LEAN_RPC_URL, ...outsider.env.LEAN_RPC_FALLBACKS.split(",")], ["https://one.example", "https://two.example", gw]);
  assert.deepEqual(outsider.after, ["gateway"]);
  assert.ok(!saver.env.LEAN_RPC_FALLBACKS.includes("127.0.0.1"), "the two share no line of this task");
  assert.match(s.spec("gateway").env.GW_LABEL_RATES, /(^|,)outsider=8(,|$)/, "it takes no more than its share of the budget");
  // its free nodes are still asked for two: the gateway line does not stand in for one
  assert.throws(() => build(t, main({ OUTSIDER_NODES: "https://one.example" })), /outsider needs at least two nodes/);
});
