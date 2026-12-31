// The second helper and the watch for a keeper that has gone quiet.
import { test } from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { judgeQuiet, lastSeen, parseKeepers, quietWatch } from "./quiet.mjs";
import { base58, buildStack } from "./stack.mjs";

const key = () => {
  const k = generateKeyPairSync("ed25519");
  const seed = k.privateKey.export({ format: "der", type: "pkcs8" }).subarray(-32), pub = k.publicKey.export({ format: "der", type: "spki" }).subarray(-32);
  return { text: JSON.stringify([...seed, ...pub]), pub: base58(pub) };
};
const SAVER = key(), HELPER = key(), MAC = key();
const gz = (s) => gzipSync(s).toString("base64");
const env = (over = {}) => ({
  MANIFEST_GZ_B64: gz(JSON.stringify({ network: "devnet", genesisHash: "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG", programs: { percolator: { id: "P" } } })), LITESTREAM_GZ_B64: gz("dbs: []\n"),
  GW_UPSTREAMS: "http://127.0.0.1:9", RPC_URLS: "https://rpc.example/?api-key=abcdefghijklmnopqrstuvwxyz", DENY_PUBKEYS: MAC.pub, KEEPER: "saver",
  KEEPER_KEYPAIR: SAVER.text, KEEPER_PUBKEY: SAVER.pub, KEEPER_KEYS: `${SAVER.pub},${HELPER.pub}`, SAVER_RPC_URL: "https://saver.example/x", SAVER_NODES: "https://a.example,https://b.example",
  OUTSIDER_NODES: "https://c.example,https://d.example", HELPER_KEYPAIR: HELPER.text, HELPER_PUBKEY: HELPER.pub, HELPER_NODES: "https://e.example", ...over,
});
const build = (t, e) => {
  const root = mkdtempSync(join(tmpdir(), "quiet-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const out = buildStack(e, { run: join(root, "run"), data: join(root, "data"), tmp: join(root, "tmp"), app: "/app" });
  return { ...out, root, spec: (n) => out.specs.find((s) => s.name === n) };
};

test("there is no helper unless it is switched on, and none beside the launch keeper", (t) => {
  assert.equal(build(t, env()).spec("helper"), undefined);
  assert.throws(() => build(t, env({ HELPER: "on", KEEPER: "launch" })), /goes with KEEPER=saver/);
});

test("the helper has its own key, user and health file, asks the keyed node itself, and signs only when LIVE and HELPER_LIVE both say so", (t) => {
  for (const [live, helperLive, signs] of [["off", "off", false], ["on", "off", false], ["off", "on", false], ["on", "on", true]]) {
    const s = build(t, env({ HELPER: "on", LIVE: live, HELPER_LIVE: helperLive }));
    const h = s.spec("helper"), saver = s.spec("saver");
    assert.equal(h.cmd.includes("--live"), signs, `LIVE=${live} HELPER_LIVE=${helperLive}`);
    assert.equal(saver.cmd.includes("--live"), live === "on", "the saver follows LIVE alone");
    assert.equal(h.refused, null);
    assert.equal(h.env.LEAN_KEEPER, "helper");
    // from AWS the free nodes refuse lists, and the task's gateway gives none before a free one has: the helper must ask the keyed node itself
    assert.equal(h.env.LEAN_RPC_URL, undefined, "the url carries a key: it is read from a file");
    assert.equal(readFileSync(h.env.LEAN_RPC_URL_SECRET_FILE, "utf8").trim(), "https://saver.example/x");
    assert.ok(!JSON.stringify([h.env, h.cmd]).includes("saver.example"));
    assert.equal(h.env.LEAN_RPC_FALLBACKS, "https://e.example");
    assert.equal(h.env.LEAN_RPC_PER_MIN, "120");
    assert.notEqual(h.env.LEAN_KEYPAIR, saver.env.LEAN_KEYPAIR);
    assert.notEqual(h.env.LEAN_HEALTH_FILE, saver.env.LEAN_HEALTH_FILE);
    assert.notEqual(h.uid, saver.uid);
    assert.ok(!JSON.stringify([h.env, h.cmd]).includes(HELPER.text), "no key in an environment or a command line");
  }
});

test("a helper with the saver's key, a Mac key or another key than named is refused; the saver runs on", (t) => {
  for (const [over, why] of [[{ HELPER_KEYPAIR: SAVER.text, HELPER_PUBKEY: SAVER.pub }, /already used/], [{ HELPER_KEYPAIR: MAC.text, HELPER_PUBKEY: MAC.pub }, /key of the Mac/], [{ HELPER_PUBKEY: SAVER.pub }, /settings expect/]]) {
    const s = build(t, env({ HELPER: "on", ...over }));
    assert.match(s.spec("helper").refused, why);
    assert.equal(s.spec("saver").refused, null);
  }
});

test("a helper without the keyed node does not start: it would see nothing", (t) => {
  assert.throws(() => build(t, env({ HELPER: "on", SAVER_RPC_URL: "", SAVER_NODES: "https://a.example,https://b.example,https://f.example" })), /needs the keyed node/);
});

test("only a successful transaction that the keeper paid for is a sign of life", async (t) => {
  const K = "K".repeat(44), S = "S".repeat(44);
  let list = [], txs = {};
  t.mock.method(globalThis, "fetch", async (_url, o) => {
    const { method, params } = JSON.parse(o.body);
    return { ok: true, json: async () => ({ result: method === "getSignaturesForAddress" ? list : txs[params[0]] ?? null }) };
  });
  const tx = (payer) => ({ transaction: { message: { accountKeys: [payer, K] } } });
  txs = { dust: tx(S), own: tx(K), failed: tx(K) };
  list = [{ signature: "failed", err: { InstructionError: [0, "x"] }, blockTime: 900 }, { signature: "dust", err: null, blockTime: 800 }, { signature: "own", err: null, blockTime: 100 }];
  assert.equal(await lastSeen("x", K), 100, "its own failed one and a stranger's transfer do not count");
  list = list.slice(0, 2);
  assert.equal(await lastSeen("x", K), null);
});

const A = "A".repeat(44), B = "B".repeat(44), C = "C".repeat(44);
const at = (role, name, pubkey, age) => ({ role, name, pubkey, at: age === undefined || age === null ? age : 10_000 - age });

test("which keepers are named, and nothing else is taken", () => {
  assert.deepEqual(parseKeepers(`saver:mac=${A},helper:mac=${B}`), [{ role: "saver", name: "mac", pubkey: A }, { role: "helper", name: "mac", pubkey: B }]);
  assert.deepEqual(parseKeepers(undefined), []);
  assert.throws(() => parseKeepers(`pusher:mac=${A}`), /not a keeper/);
  assert.throws(() => parseKeepers(A), /not a keeper/);
  assert.throws(() => parseKeepers(`saver:a=${A},saver:b=${A}`), /twice/);
});

test("one that is quiet while its twin signs is said; a kind that rests altogether is said much later", () => {
  const judge = (...seen) => judgeQuiet(seen, 10_000);
  assert.deepEqual(judge(at("saver", "mac", A, 30), at("saver", "aws", B, 5)), []);
  assert.deepEqual(judge(at("saver", "mac", A, 599), at("saver", "aws", B, 5)), []);
  assert.match(judge(at("saver", "mac", A, 600), at("saver", "aws", B, 5))[0], /^saver mac \(AAAAAAAA\) has signed nothing for 10 min while aws signs$/);
  assert.match(judge(at("saver", "mac", A, null), at("saver", "aws", B, 5))[0], /nothing that the node knows of/);
  assert.deepEqual(judge(at("saver", "mac", A, 700), at("saver", "aws", B, 500)), [], "both rest a little: nothing to do");
  assert.deepEqual(judge(at("saver", "mac", A, 700), at("helper", "aws", B, 5)), [], "another kind covers nobody");
  assert.equal(judge(at("saver", "mac", A, 2_400), at("saver", "aws", B, 2_400)).length, 2, "everybody silent for 40 min");
  assert.deepEqual(judge(at("helper", "mac", A, 1_799), at("helper", "aws", B, 5)), []);
  assert.match(judge(at("helper", "mac", A, 1_800), at("helper", "aws", B, 5))[0], /while aws signs/);
  assert.match(judge(at("helper", "mac", A, 7_200))[0], /no other helper covers it/);
});

test("a key that could not be asked is not judged and covers nobody; after half an hour that is said", async () => {
  let answers = { [A]: 1_000, [B]: 1_000 };
  const look = quietWatch({ keepers: parseKeepers(`saver:mac=${A},saver:aws=${B}`), rpc: "x", born: 1_000_000, ask: async (_rpc, k) => { if (answers[k] === undefined) throw new Error("429"); return answers[k]; } });
  assert.deepEqual(await look(1_010_000), []);
  answers = { [B]: 1_990 };
  assert.deepEqual(await look(2_000_000), [], "no answer about A: it is not called quiet on an old one");
  answers = { [A]: 1_000, [B]: 1_990 };
  assert.match((await look(2_000_000))[0], /saver mac .* while aws signs/);
  answers = { [B]: 3_890 };
  assert.match((await look(3_900_000))[0], /saver mac: the node has not said for 30 min/);
});

test("the watch is wired only when keepers are named, and a wrong list is said without stopping the task", (t) => {
  const said = [];
  t.mock.method(console, "log", (l) => said.push(l));
  build(t, env({ QUIET_KEEPERS: `saver:mac=${MAC.pub}` }));
  assert.deepEqual(said, []);
  const s = build(t, env({ QUIET_KEEPERS: "nonsense" }));
  assert.ok(s.spec("saver"));
  assert.match(said.join("\n"), /ALERT devnet-one process=keeper-watch is off/);
});
