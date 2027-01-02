/** Without a chain: the gate, the settings, the files, the bundle. `npm test`. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Keypair } from "@solana/web3.js";
import { APPROVES, checkApproval, gate, isPractice } from "../lib/gate.mjs";
import { FRESH, GENESIS, MEMO, ON_MAINNET, PROGRAMS, SCHEMA, checkSettings, derive, makePlan, maxOiFor, planHash, readPrograms, sha256, vaultOf } from "../lib/plan.mjs";

const at = (f) => new URL(`../${f}`, import.meta.url), k = () => Keypair.generate().publicKey.toBase58(), PROG = JSON.parse(readFileSync(at("programs.json"))).programs;
const code = (want, f) => assert.throws(f, (e) => { assert.equal(e.code, want, `${e.code}: ${e.message}`); return true; });
const voters = [k(), k(), k()], good = () => ({ schema: SCHEMA, genesis: GENESIS.mainnet, setupKey: k(), mint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", adapterStandIn: MEMO, pyth: { push: ON_MAINNET.pythPush, receiver: ON_MAINNET.pythReceiver },
  roles: { upgrade: { multisig: k(), threshold: 2, timeLockSeconds: 86_400, voters }, admin: { multisig: k(), threshold: 2, timeLockSeconds: 0, voters }, guardian: { multisig: k(), threshold: 1, timeLockSeconds: 0, voters }, pausers: [k(), k()], pushers: [k(), k(), k()] },
  pushSet: { k: 2, maxAgeSlots: 75, maxAgeSecs: 30, maxFutureSecs: 10, bandBps: 100, confCapBps: 100, addDelaySlots: 216_000 }, feed: { minUsd: 40, maxUsd: 90, capUsd: 200, capNowUsd: 40 }, money: { poolUsd: 130, bufferUsd: 50, seatUsd: 20 }, priceLag: { seconds: 2, hours: 48, day: "2026-12-30", how: "invented for a test, measured by nobody" }, spreadBps: 100, microLamports: 20_000 });
const but = (f) => { const s = good(); f(s); return s; };

test("the gate: a practice chain is one of this computer, and never one of the public chains", () => {
  const g = k(), here = ["http://127.0.0.1:8899", "http://localhost:1"];
  assert.equal(isPractice(g, here), true); assert.equal(isPractice(g, ["http://127.0.0.1:1", "https://example.org"]), false); assert.equal(isPractice(g, ["http://127.0.0.1.example.org", "http://127.0.0.1"]), false); assert.equal(isPractice(g, ["not an address", "http://127.0.0.1"]), false);
  for (const c of Object.values(GENESIS)) assert.equal(isPractice(c, here), false, "a tunnel to a public chain is no practice chain");
});
test("the gate: without a file mainnet stays shut", () => {
  const a = { genesis: GENESIS.mainnet, urls: ["http://127.0.0.1:1", "http://127.0.0.1:2"], hash: "x", costLamports: 0n, costUsdc: 0n };
  code("no-approval", () => gate(a)); code("no-approval", () => gate({ ...a, approvalPath: "/nowhere/approval.json" })); code("no-approval", () => gate({ ...a, genesis: GENESIS.devnet }));
});
test("the gate: what an approval has to say", () => {
  // all of this is for an invented chain: no approval for mainnet is written here or anywhere else in this repository
  const chain = k(), x = { hash: "h1", genesis: chain, today: "2026-01-02", costLamports: 2_000_000_000n, costUsdc: 200_000_000n }, a = { approves: APPROVES, by: "A Person", chain, plan: "h1", date: "2026-01-02", costSol: 2, costUsdc: 200 }, t = (o) => JSON.stringify({ ...a, ...o });
  assert.equal(checkApproval(t({}), x).by, "A Person");
  for (const [want, o] of Object.entries({ "approval-other-plan": { plan: "h2" }, "approval-other-chain": { chain: GENESIS.mainnet }, "approval-no-date": { date: undefined }, "approval-other-day": { date: "2026-01-03" }, "approval-no-cost": { costSol: undefined }, "approval-too-little": { costSol: 1.99 }, "approval-wrong": { by: "" } })) code(want, () => checkApproval(t(o), x));
  code("approval-other-day", () => checkApproval(t({ date: "2026-01-01" }), x)); code("approval-no-cost", () => checkApproval(t({ costUsdc: "200" }), x)); code("approval-no-cost", () => checkApproval(t({ costSol: null }), x)); code("approval-too-little", () => checkApproval(t({ costUsdc: 199.99 }), x)); code("approval-wrong", () => checkApproval(t({ approves: "yes" }), x)); code("approval-unreadable", () => checkApproval("yes, go", x));
});
test("the settings: what is right, and what cannot be put right later", () => {
  checkSettings(good());
  code("weak-multisig", () => checkSettings(but((s) => { s.roles.admin.threshold = 1; }))); code("weak-multisig", () => checkSettings(but((s) => { s.roles.upgrade.threshold = 1; }))); code("weak-multisig", () => checkSettings(but((s) => { s.roles.upgrade.timeLockSeconds = 3600; })));
  checkSettings(but((s) => { s.genesis = k(); s.roles.upgrade.timeLockSeconds = 10; })); // a practice chain does not wait a day
  code("setup-key-votes", () => checkSettings(but((s) => { s.setupKey = voters[1]; }))); code("key-twice", () => checkSettings(but((s) => { s.roles.pushers[0] = voters[0]; }))); code("key-twice", () => checkSettings(but((s) => { s.roles.pushers[0] = s.roles.pausers[0]; }))); code("key-twice", () => checkSettings(but((s) => { s.roles.pushers[2] = s.setupKey; })));
  for (const f of [(s) => { s.roles.pushers.pop(); }, (s) => { s.roles.pushers[1] = s.roles.pushers[0]; }, (s) => { s.pushSet.k = 3; }, (s) => { s.pushSet.k = 1; }, (s) => { s.roles.admin.multisig = s.roles.upgrade.multisig; }, (s) => { s.feed.policyHash = "ab".repeat(32); }, (s) => { s.feed.unitExp = 0; }, (s) => { s.feed.maxUsd = 1e5; }, (s) => { s.money.bufferUsd = 49; }, (s) => { s.feed.capNowUsd = 201; }, (s) => { s.mint = "USDC"; }, (s) => { s.roles.pausers = [k()]; }, (s) => { s.spreadBps = 20; }, (s) => { s.pushSet.addDelaySlots = 0; }, (s) => { delete s.roles.guardian; }, (s) => { s.schema = "1"; }]) code("bad-settings", () => checkSettings(but(f)));
});
test("the plan: its hash hangs on every word, and one address stands in one place", () => {
  const s = good(), fresh = Object.fromEntries(FRESH.map((n) => [n, k()])), prog = Object.fromEntries(PROGRAMS.map((n) => [n, k()])), p = makePlan(s, fresh, prog, PROG), h = planHash(p);
  assert.equal(planHash(JSON.parse(JSON.stringify(p))), h); assert.equal(planHash(Object.fromEntries(Object.entries(p).reverse())), h, "the order of the lines does not count");
  for (const f of [(q) => { q.money.poolUsd = 131; }, (q) => { q.roles.pushers.reverse(); }, (q) => { q.programs.launcher.id = k(); }, (q) => { q.accounts.feed = k(); }]) { const q = structuredClone(p); f(q); assert.notEqual(planHash(q), h); }
  code("bad-plan", () => makePlan(s, { ...fresh, set: fresh.feed }, prog, PROG)); const d = derive(p);
  for (const n of ["upgrade", "admin", "guardian"]) { assert.ok(d.vaults[n].equals(vaultOf(p.roles[n].multisig))); assert.ok(!d.vaults[n].equals(d.multisig[n]), "a role goes to the vault, never to the multisig's own address"); }
  assert.ok(d.creator.equals(d.vaults.admin));
});
test("the market's own cap stays under the cap of the price", () => { for (const p of [1_000_000n, 60_300_000n, 89_990_000n]) { const oi = maxOiFor(200, p); assert.ok((oi * p) / 1_000_000n <= 180_000_000n && (oi * p) / 1_000_000n > 179_000_000n); } });
test("a file that is not the reviewed one is refused", () => { const dir = mkdtempSync(join(tmpdir(), "setup-")); code("wrong-file", () => readPrograms(dir, PROG)); writeFileSync(join(dir, "percolator.so"), Buffer.alloc(PROG.percolator.bytes)); code("wrong-file", () => readPrograms(dir, PROG)); });
test("the clients are the bytes that build.sh made", () => { const s = JSON.parse(readFileSync(at("clients/SOURCE.json"))); assert.equal(sha256(readFileSync(at("clients/lean-clients.mjs"))), s.sha256); });

test("on mainnet the addresses of others are the known ones", () => {
  for (const f of [(s) => { s.mint = k(); }, (s) => { s.adapterStandIn = k(); }, (s) => { s.pyth.push = k(); }, (s) => { s.pyth.receiver = k(); }]) code("wrong-address", () => checkSettings(but(f)));
});

test("the six files that lie here are the reviewed ones", () => { assert.equal(Object.keys(readPrograms(new URL("../programs", import.meta.url).pathname, PROG)).length, 6); });
