/** Two nodes that lag, differ or agree, without a chain. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { Keypair } from "@solana/web3.js";
import { SystemProgram } from "@solana/web3.js";
import { Nodes, Sender } from "../lib/chain.mjs";

const owner = Keypair.generate().publicKey, acc = (byte) => ({ owner, executable: false, lamports: 1, data: Buffer.from([byte]) });
/** `final`: what the node calls final, one entry per question (the last one stays) */
const node = (final) => { let n = 0; return { getMultipleAccountsInfoAndContext: async () => { const [slot, byte] = final[Math.min(n++, final.length - 1)]; return { context: { slot }, value: [acc(byte)] }; } }; };
const two = (a, b) => { const x = new Nodes(["http://a.example", "http://b.example"]); x.conns = [a, b]; x.since = 100; return x; };

test("an old state that both nodes still call final does not count", async () => {
  const [a] = await two(node([[70, 1], [101, 2]]), node([[70, 1], [102, 2]])).both([owner], "accounts"); assert.equal(a.data[0], 2);
});
test("two nodes that differ, and one that never catches up", async () => {
  await assert.rejects(two(node([[120, 1]]), node([[120, 2]])).both([owner], "accounts", 0), { code: "nodes-differ" });
  await assert.rejects(two(node([[120, 1]]), node([[60, 1]])).both([owner], "accounts", 0), { code: "node-behind" });
});

test("what changes in every slot is read from each node by itself", async () => {
  const x = two(node([[70, 1], [120, 7]]), node([[122, 9]])), [a, b] = await x.each([owner], "the price"); assert.deepEqual([a[0].data[0], b[0].data[0]], [7, 9]); await assert.rejects(two(node([[60, 1]]), node([[120, 1]])).each([owner], "the price", 0), { code: "node-behind" });
});
test("spending limits: what either node knows counts, and one of them has to answer", async () => {
  const has = (...l) => ({ getProgramAccounts: async () => l.map((pubkey) => ({ pubkey })) }), cannot = { getProgramAccounts: async () => { throw new Error("method not found"); } }, k = Keypair.generate().publicKey, ask = (a, b) => two(a, b).owned(owner, Buffer.alloc(8), "spending limits");
  const [one, other, half, none] = await Promise.allSettled([ask(has(), has(k)), ask(has(k), has(k)), ask(cannot, has(k)), ask(cannot, cannot)]); assert.deepEqual([one.value, other.value, half.value], [[k.toBase58()], [k.toBase58()], [k.toBase58()]]); assert.equal(none.reason.code, "node-cannot");
});
test("after the approved day nothing is even signed", () => {
  const key = Keypair.generate(), s = new Sender({ nodes: null, key, microLamports: 0 }), one = () => s.build([SystemProgram.transfer({ fromPubkey: key.publicKey, toPubkey: owner, lamports: 1 })], [], owner.toBase58(), 1_000);
  s.until = Date.now() + 60_000; one(); s.until = Date.now() - 1; assert.throws(one, { code: "approval-other-day" });
});
test("what was spent is what the key's own transactions took, whoever sends money in between", async () => {
  const key = Keypair.generate(), tx = (payer, pre, post) => ({ transaction: { message: { staticAccountKeys: [payer] } }, meta: { preBalances: [pre], postBalances: [post] } });
  const all = { c: tx(key.publicKey, 900, 700), b: tx(owner, 5_000, 4_000) /* somebody pays in */, a: tx(key.publicKey, 1_000, 990) }, x = new Nodes(["http://a.example", "http://b.example"]);
  x.conns = [{ getSignaturesForAddress: async (_, { until }) => ["c", "b", "a"].slice(0, until === "a" ? 2 : 3).map((signature) => ({ signature })), getTransactions: async (l) => l.map((k) => all[k]) }]; const s = new Sender({ nodes: x, key, microLamports: 0 });
  assert.deepEqual(await s.spentSince(null), { spent: 210n, cursor: "c" }); assert.deepEqual(await s.spentSince("a"), { spent: 200n, cursor: "c" });
});
test("a node that keeps no old transactions: the other one is asked, and nothing is counted by guess", async () => {
  const key = Keypair.generate(), k = key.publicKey, tx = (pre, post) => ({ transaction: { message: { staticAccountKeys: [k] } }, meta: { preBalances: [pre], postBalances: [post] } }), txs = { c: tx(900, 700), b: tx(1_000, 900), a: tx(2_000, 1_000) };
  const keeps = (...l) => ({ getSignaturesForAddress: async (_, { until }) => { if (until && !l.includes(until)) throw new Error(`Transaction ${until} not found`); return l.slice(0, until ? l.indexOf(until) : l.length).map((signature) => ({ signature })); }, getTransactions: async (q) => q.map((n) => txs[n]) });
  const spent = async (...n) => { const x = new Nodes(["http://a.example", "http://b.example"]); x.conns = n; return new Sender({ nodes: x, key, microLamports: 0 }).spentSince("a"); };
  const [full, short, none] = await Promise.allSettled([spent(keeps("c", "b", "a"), keeps()), spent(keeps("c"), keeps("c", "b", "a")), spent(keeps("c"), keeps("c"))]);
  assert.deepEqual(full.value, { spent: 300n, cursor: "c" }); assert.deepEqual(short.value, { spent: 300n, cursor: "c" }); assert.equal(none.reason.code, "no-history");
});
