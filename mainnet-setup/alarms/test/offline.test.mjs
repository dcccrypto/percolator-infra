/** What needs no chain: an alarm repeats until answered, and the vault check does not ring for money that moves while it reads. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PublicKey, Keypair } from "@solana/web3.js";
import * as C from "../../clients/lean-clients.mjs";
import { Ringer, writeJson } from "../lib/ring.mjs";
import { TOKEN, checkVault } from "../lib/vault.mjs";

const tmp = () => mkdtempSync(join(tmpdir(), "alarms-"));
const plug = () => { const rung = []; return { rung, ring: async (a) => (rung.push(a), null) }; };
const wrong = { key: "vault:short:x", level: 5n, title: "short", text: "books over vault" };

test("an alarm repeats until somebody answers, also when its cause is over", async () => {
  const dir = tmp(), p = plug(), r = new Ringer({ dir, plug: p, repeatSeconds: 120, quietSeconds: 3600 });
  await r.pass([wrong], { now: 0 });
  await r.pass([wrong], { now: 60_000 });
  assert.equal(p.rung.length, 1, "not every pass");
  await r.pass([wrong], { now: 120_000 });
  assert.equal(p.rung.length, 2);
  await r.pass([], { now: 240_000 }); // over, nobody has answered
  assert.equal(p.rung.length, 3);
  assert.match(p.rung[2].text, /stopped by itself/);
  await r.pass([], { now: 7_200_000 });
  assert.equal(p.rung.length, 4, "still after two hours");
  writeJson(join(dir, "answers", `${p.rung[0].id}.json`), { by: "K" });
  await r.pass([], { now: 7_400_000 });
  assert.equal(p.rung.length, 4);
  assert.deepEqual(r.open, {}, "answered and over: closed");
});

test("answered: quiet for an hour, at once again when it gets worse, and again when it still stands", async () => {
  const dir = tmp(), p = plug(), r = new Ringer({ dir, plug: p, repeatSeconds: 120, quietSeconds: 3600 }), say = () => writeJson(join(dir, "answers", `${p.rung[0].id}.json`), { by: "K" });
  await r.pass([wrong], { now: 0 });
  say();
  await r.pass([wrong], { now: 200_000 });
  await r.pass([wrong], { now: 900_000 });
  assert.equal(p.rung.length, 1);
  await r.pass([{ ...wrong, level: 6n }], { now: 960_000 });
  assert.equal(p.rung.length, 2, "more is missing");
  say();
  await r.pass([{ ...wrong, level: 6n }], { now: 1_000_000 });
  await r.pass([{ ...wrong, level: 6n }], { now: 1_000_000 + 3_600_000 });
  assert.equal(p.rung.length, 3, "answered, an hour on, still wrong");
});

test("a ring that does not go out is tried again, and is reported", async () => {
  let works = false; const rung = [], r = new Ringer({ dir: tmp(), plug: { ring: async (a) => { if (!works) throw new Error("no signal"); rung.push(a); } } });
  assert.equal((await r.pass([wrong], { now: 0 })).failed.length, 1);
  works = true;
  assert.equal((await r.pass([wrong], { now: 1000 })).failed.length, 0);
  assert.equal(rung.length, 1);
});

test("an alarm is not over because its check did not run", async () => {
  const p = plug(), r = new Ringer({ dir: tmp(), plug: p });
  await r.pass([wrong], { now: 0 });
  await r.pass([], { now: 200_000, looked: () => false });
  assert.doesNotMatch(p.rung[1].text, /stopped by itself/);
});

// ---------- the vault, against a made-up node ----------
const K = () => Keypair.generate().publicKey;
const blank = (size, magic) => { const b = Buffer.alloc(size); b.writeUInt32LE(magic, 0); return b; };
function world() {
  const program = K().toBase58(), dex = K().toBase58(), vault = K(), mint = K(), market = K().toBase58(), pfl = K().toBase58();
  const d = blank(C.core.DEX_SIZE, C.core.MAGIC.DEX); mint.toBuffer().copy(d, 8); vault.toBuffer().copy(d, 40); d[5] = 6;
  const m = blank(C.core.MARKET_SIZE, C.core.MAGIC.MARKET); new PublicKey(dex).toBuffer().copy(m, 16);
  m.writeBigUInt64LE(10n, 360); m.writeBigUInt64LE(20n, 368); m.writeBigUInt64LE(30n, 392); m.writeBigUInt64LE(40n, 400); m.writeBigUInt64LE(999n, 376); // unpaid gains: not money
  const p = blank(C.core.PORTFOLIO_SIZE, C.core.MAGIC.PORTFOLIO); new PublicKey(dex).toBuffer().copy(p, 8); p.writeBigUInt64LE(100n, 104); p.writeBigUInt64LE(50n, 112);
  const t = Buffer.alloc(165); mint.toBuffer().copy(t, 0); vault.toBuffer().copy(t, 32); t.writeBigUInt64LE(250n, 64); t[108] = 1;
  const own = new Map([[dex, d], [market, m], [pfl, p]]), w = { program, dex, market, pfl, vault: vault.toBase58(), own, t, m, p, hide: new Set(), between: null, slot: 5 };
  const acc = (k) => (k === w.vault ? { owner: TOKEN, data: Buffer.from(t) } : own.has(k) ? { owner: program, data: Buffer.from(own.get(k)) } : null);
  w.node = { host: "made-up", accounts: async (keys) => ({ slot: w.slot, list: keys.map(acc) }), owned: async () => { const list = [...own.keys()].filter((k) => !w.hide.has(k)).map((pubkey) => ({ pubkey, ...acc(pubkey) })); w.between?.(); return { slot: w.slot, list }; } };
  return w;
}
const vaultOf = async (w, memory = {}) => (await checkVault(w.node, { core: w.program, dexes: [w.dex] }, memory, { waitMs: 1 })).findings;

test("vault: quiet when it holds what is owed, and when somebody has sent it more", async () => {
  const w = world();
  assert.deepEqual(await vaultOf(w), []);
  w.t.writeBigUInt64LE(1_000_000n, 64);
  assert.deepEqual(await vaultOf(w), []);
});

test("vault: one atom short rings, from the vault's side and from the books'", async () => {
  const a = world(); a.t.writeBigUInt64LE(249n, 64);
  assert.deepEqual((await vaultOf(a)).map((f) => [f.key, f.level]), [[`vault:short:${a.dex}`, 1n]]);
  const b = world(); b.m.writeBigUInt64LE(31n, 392);
  assert.deepEqual((await vaultOf(b)).map((f) => f.level), [1n]);
});

test("vault: a deposit or a withdrawal between the two reads does not ring", async () => {
  for (const [booked, held] of [[150n, 300n], [50n, 200n]]) {
    const w = world();
    w.between = () => { w.p.writeBigUInt64LE(booked, 104); w.t.writeBigUInt64LE(held, 64); w.between = null; };
    assert.deepEqual(await vaultOf(w), []);
  }
});

test("vault: a node that leaves an account out of its list does not hide a shortfall", async () => {
  const w = world(), memory = {};
  await vaultOf(w, memory);
  w.hide.add(w.pfl); w.t.writeBigUInt64LE(200n, 64); w.slot = 6;
  assert.deepEqual((await vaultOf(w, memory)).map((f) => f.key).sort(), ["vault:list:made-up", `vault:short:${w.dex}`]);
});

test("vault: an account that the other node saw first, at a newer slot, is counted and is not a fault of this list", async () => {
  const w = world(), memory = {};
  await vaultOf(w, memory);
  w.hide.add(w.pfl); w.slot = 4; // this node is behind the one that listed it at slot 5
  assert.deepEqual(await vaultOf(w, memory), []);
});

test("vault: an account that was closed is forgotten, not counted", async () => {
  const w = world(), memory = {};
  await vaultOf(w, memory);
  w.own.delete(w.pfl); w.t.writeBigUInt64LE(100n, 64);
  assert.deepEqual(await vaultOf(w, memory), []);
});

test("vault: frozen, or with somebody who may take from it, rings", async () => {
  const w = world(); w.t[108] = 2; w.t.writeUInt32LE(1, 72);
  assert.equal((await vaultOf(w)).length, 2);
});
