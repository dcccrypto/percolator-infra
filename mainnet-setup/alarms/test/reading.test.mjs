/** The faults that an outside reading of the alarms showed. Each test here failed on the code as it was read. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { PublicKey, Keypair } from "@solana/web3.js";
import * as C from "../../clients/lean-clients.mjs";
import { DATA_HEAD, LOADER, PROGRAM_SIZE } from "../../lib/loader.mjs";
import { squads as S } from "../../lib/squads.mjs";
import * as Change from "../lib/change.mjs";
import { Ringer, idOf, writeJson } from "../lib/ring.mjs";
import { TOKEN, checkVault } from "../lib/vault.mjs";
import { beat, loadPlug, makeWatcher } from "../watch.mjs";

const tmp = () => mkdtempSync(join(tmpdir(), "alarms-"));
const plug = () => { const rung = []; return { rung, ring: async (a) => (rung.push(a), null) }; };
const K = () => Keypair.generate().publicKey;
const blank = (size, magic) => { const b = Buffer.alloc(size); b.writeUInt32LE(magic, 0); return b; };

// ---------- the silent-watcher alarm from its own command ----------
test("deadman.mjs rings the way it is given, and refuses to run with none named", () => {
  const dir = tmp(), rang = join(dir, "rang"), way = join(dir, "way.mjs"), cli = fileURLToPath(new URL("../deadman.mjs", import.meta.url));
  writeFileSync(way, `import { writeFileSync } from "node:fs";\nexport default () => ({ async ring(a) { writeFileSync(${JSON.stringify(rang)}, a.title); return null; } });\n`);
  const run = (...more) => spawnSync(process.execPath, [cli, "--dir", join(dir, "state"), "--beat", join(dir, "no-beat.json"), "--once", ...more], { encoding: "utf8", timeout: 30_000 });
  assert.equal(run().status, 2, "no way to ring is named: it must not pretend to watch");
  run("--plug", way);
  assert.ok(existsSync(rang), "the named way was not rung");
  assert.match(readFileSync(rang, "utf8"), /SILENT/);
});

// ---------- an exchange with more accounts than one question takes ----------
/**
 * 100 portfolios of 100. The money moves with the slot: at slot s, books = 10000 + moved(s) and the vault holds that less `drain`.
 * Questions asked at the same time are answered at one slot (`together`), or never. A list is answered at an even slot, a lone read at an odd one.
 */
function big({ moved = () => 0n, drain = 0n, together = true } = {}) {
  const program = K().toBase58(), dex = K().toBase58(), vault = K(), mint = K(), own = new Map();
  const d = blank(C.core.DEX_SIZE, C.core.MAGIC.DEX); mint.toBuffer().copy(d, 8); vault.toBuffer().copy(d, 40); d[5] = 6; own.set(dex, d);
  const names = Array.from({ length: 100 }, () => K().toBase58());
  for (const k of names) { const p = blank(C.core.PORTFOLIO_SIZE, C.core.MAGIC.PORTFOLIO); new PublicKey(dex).toBuffer().copy(p, 8); p.writeBigUInt64LE(100n, 104); own.set(k, p); }
  let tick = 1, busy = 0;
  const at = async (isList, read) => {
    if (!busy || !together) { tick++; while ((tick % 2 === 0) !== isList) tick++; }
    busy++;
    const slot = tick, out = read(slot);
    await new Promise(setImmediate);
    busy--;
    return { slot, ...out };
  };
  const acc = (k, slot) => {
    if (k === vault.toBase58()) { const t = Buffer.alloc(165); mint.toBuffer().copy(t, 0); vault.toBuffer().copy(t, 32); t.writeBigUInt64LE(10_000n + moved(slot) - drain, 64); t[108] = 1; return { owner: TOKEN, data: t }; }
    if (!own.has(k)) return null;
    const data = Buffer.from(own.get(k)); if (k === names[0]) data.writeBigUInt64LE(100n + moved(slot), 104);
    return { owner: program, data };
  };
  const node = { host: "made-up", accounts: (keys) => at(false, (s) => ({ list: keys.map((k) => acc(k, s)) })), owned: () => at(true, (s) => ({ list: [...own.keys()].map((pubkey) => ({ pubkey, ...acc(pubkey, s) })) })) };
  return { program, dex, node, cfg: { core: program, dexes: [dex] } };
}
const look = async (w, memory = {}) => checkVault(w.node, w.cfg, memory, { waitMs: 1, gapMs: 0 });

test("more than 99 accounts: money in and out around the reads does not ring", async () => {
  const w = big({ moved: (s) => (s % 2 === 0 ? 5000n : 0n) }), memory = {};
  for (let pass = 0; pass < 3; pass++) assert.deepEqual((await look(w, memory)).findings, []);
});

test("more than 99 accounts: deposits that keep coming do not hide a shortfall", async () => {
  const w = big({ moved: (s) => 5000n * BigInt(s), drain: 5000n }), memory = {};
  await look(w, memory);
  assert.deepEqual((await look(w, memory)).findings.map((f) => [f.key, f.level]), [[`vault:short:${w.dex}`, 5000n]]);
});

test("more than 99 accounts and never two reads of one moment: it says it cannot tell", async () => {
  const w = big({ together: false }), r = await look(w);
  assert.deepEqual(r.unsure, [w.dex]);
  assert.deepEqual(r.findings, []);
});

test("the watcher rings CANNOT TELL after three passes without one moment, and not before", async () => {
  const program = K().toBase58(), dex = K().toBase58(), vault = K(), mint = K(), own = new Map();
  const d = blank(C.core.DEX_SIZE, C.core.MAGIC.DEX); mint.toBuffer().copy(d, 8); vault.toBuffer().copy(d, 40); d[5] = 6; own.set(dex, d);
  for (let i = 0; i < 100; i++) { const p = blank(C.core.PORTFOLIO_SIZE, C.core.MAGIC.PORTFOLIO); new PublicKey(dex).toBuffer().copy(p, 8); p.writeBigUInt64LE(100n, 104); own.set(K().toBase58(), p); }
  const token = () => { const t = Buffer.alloc(165); mint.toBuffer().copy(t, 0); vault.toBuffer().copy(t, 32); t.writeBigUInt64LE(10_000n, 64); t[108] = 1; return t; };
  let slot = 100;
  const a = await fake({ program, own, vault: vault.toBase58(), token, slot: () => ++slot }), dir = tmp(), way = plug();
  try {
    writeJson(join(dir, "watch.json"), { genesis: "g", core: program, dexes: [dex] }); writeJson(join(dir, "expected.json"), {});
    const watcher = await makeWatcher({ dir, urls: [a.url, a.url], plug: way, check: { vault: { waitMs: 1, gapMs: 0 } } });
    await watcher.pass(1000); await watcher.pass(61_000);
    assert.equal(way.rung.length, 0);
    await watcher.pass(121_000);
    assert.equal(way.rung.length, 1);
    assert.match(way.rung[0].title, /CANNOT TELL/);
  } finally { a.close(); }
});

// ---------- what a stranger can leave on the chain ----------
test("a hundred uploads that a stranger leaves are one ring with a count, and a real change still rings at once", async () => {
  const bufs = Array.from({ length: 100 }, () => K().toBase58()), node = { host: "made-up", owned: async () => ({ slot: 1, list: bufs.map((pubkey) => ({ pubkey })) }), accounts: async () => ({ slot: 1, list: [] }) };
  const cfg = { bufferAuthorities: [K().toBase58()] }, p = plug(), dir = tmp(), r = new Ringer({ dir, plug: p });
  const uploads = async () => (await Change.checkBuffers(node, cfg)).findings;
  await r.pass(await uploads(), { now: 0 });
  assert.equal(p.rung.length, 1, "one ring, not one for each");
  assert.match(`${p.rung[0].title} ${p.rung[0].text}`, /100/);
  bufs.push(...Array.from({ length: 50 }, () => K().toBase58()));
  await r.pass(await uploads(), { now: 120_000 });
  assert.equal(p.rung.length, 1, "not again within the hour");
  const real = (await Change.checkChange(node, {}, {}, { "SOL price: capUsd": "40" })).findings;
  await r.pass([...(await uploads()), ...real], { now: 180_000 });
  assert.equal(p.rung.length, 2, "the real change rings while the uploads stand");
  assert.match(p.rung[1].title, /capUsd/);
  writeJson(join(dir, "answers", `${p.rung[0].id}.json`), { by: "K" });
  await r.pass(await uploads(), { now: 300_000 });
  bufs.push(K().toBase58());
  await r.pass(await uploads(), { now: 900_000 });
  assert.equal(p.rung.filter((a) => a.id === p.rung[0].id).length, 1);
  await r.pass(await uploads(), { now: 3_600_000 });
  assert.equal(p.rung.filter((a) => a.id === p.rung[0].id).length, 2, "a new one rings at the next hour");
});

test("a program that somebody extends does not ring as changed code; changed code does", async () => {
  const prog = K(), pd = PublicKey.findProgramAddressSync([prog.toBuffer()], LOADER)[0], head = Buffer.alloc(PROGRAM_SIZE);
  head.writeUInt32LE(2, 0); pd.toBuffer().copy(head, 4);
  const made = (slot, zeros, code = 0x45) => { const b = Buffer.alloc(DATA_HEAD + 64 + zeros); b.writeUInt32LE(3, 0); b.writeBigUInt64LE(slot, 4); b[12] = 1; K().toBuffer().copy(b, 13); b[DATA_HEAD] = 0x7f; b[DATA_HEAD + 1] = code; return b; };
  const first = made(100n, 0), owner = LOADER.toBase58();
  let now = first;
  const same = (b) => { first.copy(b, 13, 13, DATA_HEAD); return b; };
  const node = { host: "made-up", accounts: async (keys, o) => ({ slot: 1, list: keys.map((k) => (k === prog.toBase58() ? { owner, data: head } : k === pd.toBase58() ? { owner, data: o?.dataSlice ? now.subarray(0, o.dataSlice.length) : now } : null)) }) };
  const cfg = { programs: { percolator: prog.toBase58() } }, expected = (await Change.snapshot(node, cfg, {})).facts, memory = {};
  now = same(made(101n, 10_240));
  const extended = (await Change.checkChange(node, cfg, memory, expected)).findings;
  assert.deepEqual(extended.map((f) => f.key.split(":").slice(0, 3).join(":")), ["changed:program percolator: last changed in slot"]);
  assert.ok(extended[0].slow, "anybody can do this: at most one ring an hour");
  now = same(made(102n, 10_240, 0x46));
  const changed = (await Change.checkChange(node, cfg, memory, expected)).findings.find((f) => /code sha256/.test(f.key));
  assert.ok(changed && !changed.slow && changed.group !== extended[0].group);
});

// ---------- the way to a phone ----------
test("an answer to an earlier ring of the same thing counts", async () => {
  const answered = new Set(), p = plug(), r = new Ringer({ dir: tmp(), plug: { ring: async (a) => `${p.rung.push(a)}`, answered: async (x) => (answered.has(x) ? "K" : null) } });
  const wrong = { key: "vault:short:x", level: 5n, title: "short", text: "books over vault" };
  await r.pass([wrong], { now: 0 });
  await r.pass([wrong], { now: 120_000 });
  answered.add("1");
  await r.pass([wrong], { now: 240_000 });
  assert.equal(p.rung.length, 2);
});

test("an answer to an earlier ring does not answer what has come since", async () => {
  const answered = new Set(), p = plug(), r = new Ringer({ dir: tmp(), plug: { ring: async (a) => `${p.rung.push(a)}`, answered: async (x) => (answered.has(x) ? "K" : null) } });
  const one = { key: "changed:a:1", group: "role", title: "Changed: a", text: "a" }, two = { key: "changed:b:1", group: "role", title: "Changed: b", text: "b" };
  await r.pass([one], { now: 0 });
  await r.pass([one, two], { now: 1000 });
  assert.equal(p.rung.length, 2, "something new in the same kind rings at once");
  answered.add("1");
  await r.pass([one, two], { now: 2000 });
  assert.equal(p.rung.length, 3, "the second thing was not answered");
  answered.add("3");
  await r.pass([one, two], { now: 3000 });
  await r.pass([one, two], { now: 200_000 });
  assert.equal(p.rung.length, 3);
});

test("two ways to a phone: one that fails does not stop the other, and is reported", async () => {
  const dir = tmp(), log = join(dir, "rang");
  writeFileSync(join(dir, "dead.mjs"), `export default () => ({ async ring() { throw new Error("service away"); } });\n`);
  writeFileSync(join(dir, "good.mjs"), `import { appendFileSync } from "node:fs";\nexport default () => ({ async ring(a) { appendFileSync(${JSON.stringify(log)}, a.title + "\\n"); return "r"; }, async answered() { return "K"; } });\n`);
  const way = await loadPlug({ plug: ["dead.mjs", "good.mjs"] }, dir);
  const receipt = await way.ring({ id: "a", title: "t", text: "x" });
  await way.ring({ id: "a", title: "t", text: "x" });
  assert.equal(readFileSync(log, "utf8"), "t\nt\n");
  assert.match(await way.answered(receipt), /K/);
  assert.deepEqual(way.broken().map((b) => b.name), ["dead.mjs"]);
});

test("the heartbeat goes to every dead-man's switch that is named, also when one is away", async () => {
  const got = [], server = createServer((q, res) => { got.push(q.url); res.end("ok"); });
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  const at = `http://127.0.0.1:${server.address().port}`;
  try { await beat(tmp(), 1, `${at}/one http://127.0.0.1:1/away ${at}/two`); assert.deepEqual(got.sort(), ["/one", "/two"]); } finally { server.closeAllConnections(); server.close(); }
});

// ---------- what the phone says ----------
async function fake({ program, own, vault, token, slot }) {
  const s = createServer((q, res) => { let body = ""; q.on("data", (x) => { body += x; }); q.on("end", () => {
    const { method, params } = JSON.parse(body), b64 = (owner, d) => ({ owner, data: [d.toString("base64"), "base64"], executable: false, lamports: 1 });
    const result = method === "getGenesisHash" ? "g" : method === "getSlot" ? slot() : method === "getProgramAccounts" ? { context: { slot: slot() }, value: [...own].map(([pubkey, d]) => ({ pubkey, account: b64(program, d) })) }
      : { context: { slot: slot() }, value: params[0].map((k) => (k === vault ? b64(TOKEN, token()) : own.has(k) ? b64(program, own.get(k)) : null)) };
    res.end(JSON.stringify({ result }));
  }); });
  await new Promise((ok) => s.listen(0, "127.0.0.1", ok));
  return { url: `http://127.0.0.1:${s.address().port}`, close: () => { s.closeAllConnections(); s.close(); } };
}

test("the text says whose exchange, whether one node or both see it, and the first step", async () => {
  const program = K().toBase58(), dex = K().toBase58(), vault = K(), mint = K(), pfl = K().toBase58();
  const d = blank(C.core.DEX_SIZE, C.core.MAGIC.DEX); mint.toBuffer().copy(d, 8); vault.toBuffer().copy(d, 40); d[5] = 6;
  const p = blank(C.core.PORTFOLIO_SIZE, C.core.MAGIC.PORTFOLIO); new PublicKey(dex).toBuffer().copy(p, 8); p.writeBigUInt64LE(100n, 104);
  const own = new Map([[dex, d], [pfl, p]]), token = (n) => () => { const t = Buffer.alloc(165); mint.toBuffer().copy(t, 0); vault.toBuffer().copy(t, 32); t.writeBigUInt64LE(n(), 64); t[108] = 1; return t; };
  let second = 100n, slot = 100;
  const a = await fake({ program, own, vault: vault.toBase58(), token: token(() => 99n), slot: () => ++slot }), b = await fake({ program, own, vault: vault.toBase58(), token: token(() => second), slot: () => ++slot });
  try {
    const said = async () => {
      const dir = tmp(), way = plug();
      writeJson(join(dir, "watch.json"), { genesis: "g", core: program, dexes: [dex] }); writeJson(join(dir, "expected.json"), {});
      await (await makeWatcher({ dir, urls: [a.url, b.url], plug: way, check: { vault: { waitMs: 1 } } })).pass(1000);
      return way.rung.find((x) => /LESS THAN THE BOOKS/.test(x.title)).text;
    };
    const one = await said();
    second = 99n;
    const both = await said();
    assert.match(one, /^First: /);
    assert.match(one, /OUR exchange/);
    assert.match(one, /ONLY node 1/);
    assert.match(both, /both nodes/);
  } finally { a.close(); b.close(); }
});

test("a proposal whose program stands in a lookup table is not told as a call of nothing", () => {
  const data = S.accounts.VaultTransaction.fromArgs({ multisig: K(), creator: K(), index: 1, bump: 1, vaultIndex: 0, vaultBump: 1, ephemeralSignerBumps: new Uint8Array(),
    message: { numSigners: 1, numWritableSigners: 1, numWritableNonSigners: 0, accountKeys: [K()], instructions: [{ programIdIndex: 1, accountIndexes: new Uint8Array([2, 3]), data: new Uint8Array([3, 0, 0, 0]) }], addressTableLookups: [] } }).serialize()[0];
  const told = Change.describe(data, {});
  assert.match(told, /lookup table/);
  assert.doesNotMatch(told, /undefined/);
});

// ---------- what a second look at these repairs showed ----------
test("a service that never says whether it was answered holds up one pass once, not once for every ring", async () => {
  const dir = tmp();
  writeFileSync(join(dir, "mute.mjs"), `export default () => ({ async ring() { return "r"; }, answered: () => new Promise(() => {}) });\n`);
  const way = await loadPlug({ plug: ["mute.mjs"] }, dir, { waitMs: 100 }), from = Date.now();
  for (let i = 0; i < 30; i++) await way.answered(["r"]);
  assert.ok(Date.now() - from < 2000, `${Date.now() - from} ms`);
});

test("three hundred exchanges of strangers cost a few questions, not three hundred, and ours is still judged", async () => {
  const program = K().toBase58(), own = new Map(), vaults = new Map();
  const exchange = (held) => {
    const key = K().toBase58(), vault = K(), mint = K(), d = blank(C.core.DEX_SIZE, C.core.MAGIC.DEX), t = Buffer.alloc(165);
    mint.toBuffer().copy(d, 8); vault.toBuffer().copy(d, 40); d[5] = 6; mint.toBuffer().copy(t, 0); vault.toBuffer().copy(t, 32); t.writeBigUInt64LE(held, 64); t[108] = 1;
    own.set(key, d); vaults.set(vault.toBase58(), t);
    return key;
  };
  for (let i = 0; i < 300; i++) exchange(0n);
  const ours = exchange(9n), p = blank(C.core.PORTFOLIO_SIZE, C.core.MAGIC.PORTFOLIO);
  new PublicKey(ours).toBuffer().copy(p, 8); p.writeBigUInt64LE(10n, 104); own.set(K().toBase58(), p);
  let calls = 0;
  const acc = (k) => (vaults.has(k) ? { owner: TOKEN, data: vaults.get(k) } : own.has(k) ? { owner: program, data: own.get(k) } : null);
  const node = { host: "made-up", accounts: async (keys) => { let n = 0; for (let i = 0; i < keys.length; i += 100) n++; calls += n; return { slot: 1, list: keys.map(acc) }; }, owned: async () => ({ slot: 1, list: [...own.keys()].map((pubkey) => ({ pubkey, ...acc(pubkey) })) }) };
  const { findings } = await checkVault(node, { core: program, dexes: [ours] }, {}, { waitMs: 1, gapMs: 0 });
  assert.deepEqual(findings.map((f) => f.key), [`vault:short:${ours}`]);
  assert.ok(calls <= 15, `${calls} questions for three looks`);
});

test("what was answered, went away and came back rings again", async () => {
  const p = plug(), dir = tmp(), r = new Ringer({ dir, plug: p });
  const x = { key: "changed:x:1", group: "role", title: "Changed: x", text: "x" }, y = { key: "changed:y:1", group: "role", title: "Changed: y", text: "y" };
  await r.pass([x, y], { now: 0 });
  writeJson(join(dir, "answers", `${p.rung[0].id}.json`), { by: "K" });
  await r.pass([x, y], { now: 1000 });
  await r.pass([x], { now: 2000 });
  await r.pass([x, y], { now: 3000 });
  assert.equal(p.rung.length, 2);
});

test("ours is told first, however many of a stranger's join the same kind after it", async () => {
  const p = plug(), r = new Ringer({ dir: tmp(), plug: p }), mine = { key: "vault:gone:m", group: "vault-sight", title: "gone", text: "our exchange is not there", ours: true };
  const theirs = Array.from({ length: 9 }, (_, i) => ({ key: `vault:unsure:${i}`, group: "vault-sight", title: "cannot tell", text: `stranger ${i}`, what: `s${i}` }));
  await r.pass([mine], { now: 0 });
  await r.pass([mine, ...theirs], { now: 1000 });
  assert.match(p.rung[1].text, /our exchange is not there/);
});

test("accounts asked in several questions say the oldest and the newest slot they were read at", async () => {
  let slot = 0;
  const server = createServer((q, res) => { let body = ""; q.on("data", (x) => { body += x; }); q.on("end", () => { res.end(JSON.stringify({ result: { context: { slot: ++slot }, value: JSON.parse(body).params[0].map(() => null) } })); }); });
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  try {
    const { Node } = await import("../lib/rpc.mjs"), r = await new Node(`http://127.0.0.1:${server.address().port}`).accounts(Array.from({ length: 150 }, () => K().toBase58()));
    assert.deepEqual([r.slot, r.latest], [1, 2]);
  } finally { server.closeAllConnections(); server.close(); }
});
