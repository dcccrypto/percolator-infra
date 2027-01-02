/** Every transaction of the set-up fits into Solana's 1232 bytes, also when every account of it is still missing. No chain. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { Keypair, PublicKey, TransactionInstruction, TransactionMessage } from "@solana/web3.js";
import * as C from "../clients/lean-clients.mjs";
import { Sender } from "../lib/chain.mjs";
import * as L from "../lib/loader.mjs";
import { FRESH, PROGRAMS, derive, makePlan } from "../lib/plan.mjs";
import { buildSteps } from "../lib/steps.mjs";
import { verify, wrongIn } from "../lib/verify.mjs";

test("every transaction fits", async () => {
  const json = (f) => JSON.parse(readFileSync(new URL(`../${f}`, import.meta.url))), key = () => Keypair.generate(), k = () => key().publicKey.toBase58(), PROG = json("programs.json").programs, setup = key(), voters = [k(), k(), k()];
  const s = { ...json("settings.mainnet.example.json"), setupKey: setup.publicKey.toBase58() }; s.priceLag = { seconds: 2, hours: 48, day: "2026-12-30", how: "invented for a test, measured by nobody" }; for (const n of ["upgrade", "admin", "guardian"]) Object.assign(s.roles[n], { multisig: k(), voters }); s.roles.pausers = [k(), k()]; s.roles.pushers = [k(), k(), k()];
  const keys = Object.fromEntries([...FRESH, ...PROGRAMS.flatMap((n) => [`program_${n}`, `buffer_${n}`])].map((n) => [n, key()])), of = (names, f) => Object.fromEntries(names.map((n) => [n, f(n)]));
  const plan = makePlan(s, of(FRESH, (n) => keys[n].publicKey.toBase58()), of(PROGRAMS, (n) => keys[`program_${n}`].publicKey.toBase58()), PROG), d = derive(plan);
  const sizes = {}, sender = new Sender({ nodes: null, key: setup, microLamports: 20_000 }); sender.send = async (label, ixs, signers = []) => { sizes[label] = sender.size(ixs, signers); };
  // the programs stand and still belong to the set-up key; the price is there for the market's steps; nothing else is
  const pd = Buffer.alloc(L.DATA_HEAD + 8); pd.writeUInt32LE(3, 0); pd[12] = 1; setup.publicKey.toBuffer().copy(pd, 13);
  const feed = Buffer.alloc(C.pushfeed.FEED_SIZE); feed.writeUInt32LE(0x32524650, 0); feed.writeUInt32LE(0x41444650, 32); feed.writeBigUInt64LE(60_300_000n, 8); feed.writeBigUInt64LE(60_300_000n, 512); feed.writeBigUInt64LE(200_000_000n, 528);
  let withPrice = false; const data = Object.values(d.programData), get = async (a) => data.some((q) => q.equals(a)) ? { data: pd, owner: L.LOADER, lamports: 1 } : withPrice && a.equals(d.A.feed) ? { data: feed, owner: d.P.push_feed, lamports: 1 } : null;
  const nodes = { get, many: (as) => Promise.all(as.map(get)), ask: async () => 0 }, x = { nodes, sender, plan, d, keys, files: of(PROGRAMS, (n) => ({ length: PROG[n].bytes })), rents: { of: (n) => 330_000 + 2_575 * n }, log: () => {}, minutes: 0, again: [] }, steps = buildSteps(x), { desk } = x;
  desk.find = async () => []; desk.read = async () => ({ transactionIndex: 7, threshold: 2, members: [{ key: setup.publicKey }] }); desk.approved = async (name) => ({ index: name }); x.marketMatch = () => () => true; x.checks.alive = x.checks.allRight = async () => {};
  const made = {}; let last; const vaultTx = desk.vaultTx.bind(desk), propose = desk.propose.bind(desk);
  desk.vaultTx = (ixs) => { const f = vaultTx(ixs); return (i) => { last = ixs; return f(i); }; }; desk.propose = async (name, ...more) => { const r = await propose(name, ...more); made[name] = last; return r; };
  // Squads' execute carries every account of the message, and four of its own
  desk.executeIx = async (name) => { const m = new TransactionMessage({ payerKey: desk.vault, recentBlockhash: PublicKey.default.toBase58(), instructions: made[name] }).compileToV0Message(), acc = (pubkey, isSigner, isWritable) => ({ pubkey, isSigner, isWritable });
    return new TransactionInstruction({ programId: key().publicKey, data: Buffer.alloc(8), keys: [acc(desk.multisig, false, false), acc(key().publicKey, false, true), acc(key().publicKey, false, false), acc(setup.publicKey, true, false), ...m.staticAccountKeys.map((q, i) => acc(q, i < m.header.numRequiredSignatures && !q.equals(desk.vault), m.isAccountWritable(i)))] }); };
  for (const st of steps) { if (/^program|hashes|seen|first price|money there|leaves/.test(st.id)) continue; withPrice = /^market( price)?$/.test(st.id); await st.todo(); }
  for (const want of ["hand over", "propose market", "execute market", "execute pool", "execute seat-and-cap", "launcher"]) assert.ok(sizes[want], `${want} was not built`);
  for (const [label, n] of Object.entries(sizes)) assert.ok(n <= 1232, `${label}: ${n} bytes`);
  console.log(Object.entries(sizes).map(([l, n]) => `${l} ${n}`).join(", "));
});
test("the read-back says what is missing, it does not fall over", async () => {
  const json = (f) => JSON.parse(readFileSync(new URL(`../${f}`, import.meta.url))), k = () => Keypair.generate().publicKey.toBase58(), of = (names, f) => Object.fromEntries(names.map((n) => [n, f(n)])), voters = [k(), k(), k()], s = { ...json("settings.mainnet.example.json"), setupKey: k() };
  s.priceLag = { seconds: 2, hours: 48, day: "2026-12-30", how: "invented for a test, measured by nobody" }; for (const n of ["upgrade", "admin", "guardian"]) Object.assign(s.roles[n], { multisig: k(), voters }); s.roles.pausers = [k(), k()]; s.roles.pushers = [k(), k(), k()]; const plan = makePlan(s, of(FRESH, k), of(PROGRAMS, k), json("programs.json").programs);
  const x = { plan, d: derive(plan), nodes: { each: async (ks) => [ks.map(() => null), ks.map(() => null)], both: async (ks) => ks.map(() => null), owned: async () => [] } }, rows = await verify(x); assert.ok(rows.length > 180, `${rows.length}`); assert.ok(rows.filter((r) => !r.ok).length > 150); assert.ok((await wrongIn("roots", x)).length > 60); assert.ok((await wrongIn("market", x)).length > 40);
});
