/** What the chain or a node may show that is not as it seems. No chain. */
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { Keypair, PublicKey, SystemProgram } from "@solana/web3.js";
import * as C from "../clients/lean-clients.mjs";
import { FRESH, PROGRAMS, SQUADS, checkSettings, derive, makePlan, pushParams } from "../lib/plan.mjs";
import { Desk, hasSigned, messageOf } from "../lib/squads.mjs";
import { verify } from "../lib/verify.mjs";
const S = createRequire(import.meta.url)("@sqds/multisig"), json = (f) => JSON.parse(readFileSync(new URL(`../${f}`, import.meta.url))), k = () => Keypair.generate().publicKey, s = () => k().toBase58(), of = (names, f) => Object.fromEntries(names.map((n) => [n, f(n)]));
const settings = () => { const v = [s(), s(), s()], x = { ...json("settings.mainnet.example.json"), setupKey: s() }; x.feed.policyHash = "ab".repeat(32); for (const n of ["upgrade", "admin", "guardian"]) Object.assign(x.roles[n], { multisig: s(), voters: v }); x.roles.pausers = [s(), s()]; x.roles.pushers = [s(), s(), s()]; return x; };
const plan = makePlan(settings(), of(FRESH, s), of(PROGRAMS, s), json("programs.json").programs), d = derive(plan), ixs = [SystemProgram.transfer({ fromPubkey: d.vaults.admin, toPubkey: k(), lamports: 1 })];
const acc = (data, owner = SQUADS) => ({ data, owner, lamports: 1, executable: false });
const vaultTx = (vaultIndex) => { const [a, b, c, keys, list] = JSON.parse(messageOf(d.vaults.admin, ixs)); return acc(S.accounts.VaultTransaction.fromArgs({ multisig: d.multisig.admin, creator: k(), index: 1n, bump: 255, vaultIndex, vaultBump: 255, ephemeralSignerBumps: new Uint8Array(0),
  message: { numSigners: a, numWritableSigners: b, numWritableNonSigners: c, accountKeys: keys.map((x) => new PublicKey(x)), instructions: list.map(([p, i, hex]) => ({ programIdIndex: p, accountIndexes: Buffer.from(i), data: Buffer.from(hex, "hex") })), addressTableLookups: [] } }).serialize()[0]); };
const proposal = (kind) => acc(S.accounts.Proposal.fromArgs({ multisig: d.multisig.admin, transactionIndex: 1n, status: { __kind: kind, timestamp: 1n }, bump: 255, approved: [], rejected: [], cancelled: [] }).serialize()[0]);

test("a proposal for another vault of the multisig is not ours, and does not show that ours can sign", async () => {
  assert.equal(Desk.vaultMessage(vaultTx(0)), messageOf(d.vaults.admin, ixs)); assert.equal(Desk.vaultMessage(vaultTx(1)), null);
  const nodes = (i) => { const f = async (ks) => ks.map((x) => (x.equals(S.getTransactionPda({ multisigPda: d.multisig.admin, index: 1n })[0]) ? vaultTx(i) : proposal("Executed"))); return { many: f, both: f }; };
  assert.equal(await hasSigned(nodes(0), d.multisig.admin, { transactionIndex: 1n }), true); assert.equal(await hasSigned(nodes(1), d.multisig.admin, { transactionIndex: 1n }), false);
});
test("one node alone cannot say that a multisig has signed", async () => {
  const yes = async (ks) => ks.map((x) => (x.equals(S.getTransactionPda({ multisigPda: d.multisig.admin, index: 1n })[0]) ? vaultTx(0) : proposal("Executed")));
  await assert.rejects(hasSigned({ many: yes, both: async () => { throw Object.assign(new Error("they differ"), { code: "nodes-differ" }); } }, d.multisig.admin, { transactionIndex: 1n }), { code: "nodes-differ" });
});
test("a price key that was taken out, and a stranger's key in its stead, are seen", async () => {
  const b = Buffer.alloc(C.pushfeed.SET_SIZE), at = (keys) => { b.fill(0); b.writeUInt32LE(0x54455350, 0); b[4] = 1; b[5] = 3; Object.values(pushParams(plan)).forEach((v, i) => b.writeBigUInt64LE(v, 8 + i * 8)); keys.forEach(([key, live], i) => { new PublicKey(key).toBuffer().copy(b, 200 + i * 48); b[200 + i * 48 + 44] = live; }); return acc(Buffer.from(b), d.P.push_feed); };
  const [x, y, z] = plan.roles.pushers, wrong = async (set) => { const f = async (ks) => ks.map((q) => (q.equals(d.A.set) ? set : null)); return (await verify({ plan, d, nodes: { both: f, each: async (ks) => [await f(ks), await f(ks)], limits: async () => [] } })).filter((r) => r.group === "price set" && /^(key |live)/.test(r.what) && !r.ok).map((r) => r.what); };
  assert.deepEqual(await wrong(at([[x, 1], [y, 1], [z, 1]])), []); assert.deepEqual(await wrong(at([[x, 0], [y, 1], [z, 1], [s(), 1]])), ["key 1"]);
});
test("settings: a cap that is lowered without a seat could be lowered before the market is there", () => {
  const x = settings(); x.money.seatUsd = 0; assert.throws(() => checkSettings(x), { code: "bad-settings" }); x.feed.capNowUsd = x.feed.capUsd; checkSettings(x);
});
