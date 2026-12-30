/** Two nodes that lag, differ or agree, without a chain. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { Keypair } from "@solana/web3.js";
import { Nodes } from "../lib/chain.mjs";

const owner = Keypair.generate().publicKey, acc = (byte) => ({ owner, executable: false, lamports: 1, data: Buffer.from([byte]) });
/** `final`: what the node calls final, one entry per question (the last one stays) */
const node = (now, final) => { let n = 0; return { getSlot: async () => now, getMultipleAccountsInfoAndContext: async () => { const [slot, byte] = final[Math.min(n++, final.length - 1)]; return { context: { slot }, value: [acc(byte)] }; } }; };
const two = (a, b) => { const x = new Nodes(["http://a.example", "http://b.example"]); x.conns = [a, b]; return x; };

test("an old state that both nodes still call final does not count", async () => {
  const [a] = await two(node(100, [[70, 1], [101, 2]]), node(100, [[70, 1], [102, 2]])).both([owner], "accounts"); assert.equal(a.data[0], 2);
});
test("two nodes that differ, and one that never catches up", async () => {
  await assert.rejects(two(node(100, [[120, 1]]), node(100, [[120, 2]])).both([owner], "accounts", 0), { code: "nodes-differ" });
  await assert.rejects(two(node(100, [[120, 1]]), node(60, [[60, 1]])).both([owner], "accounts", 0), { code: "node-behind" });
});
