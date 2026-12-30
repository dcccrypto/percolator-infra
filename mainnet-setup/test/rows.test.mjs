/** Every row of the read-back, on the accounts of a finished set-up: right when all is right, and red when what it reads is gone, unreadable or wrong. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { Keypair } from "@solana/web3.js";
import { verify, wrongIn } from "../lib/verify.mjs";
import { readMultisig } from "../lib/squads.mjs";
import { account, bytes, d, names, plan, show, u64 } from "./finished.mjs";

const U = 1_000_000n, ALL = names.filter((n) => !/ (tx|proposal) /.test(n)), red = (rows) => rows.filter((r) => !r.ok).map((r) => `${r.group}/${r.what}`), first = { first: true, seconds: 0 }, later = { seconds: 0 };
const has = (rows, ...want) => { const got = red(rows); for (const w of want) assert.ok(got.some((g) => g.startsWith(w)), `${w} should be red; red are: ${got.join("; ") || "none"}`); }, not = (rows, ...no) => { const got = red(rows); for (const w of no) assert.ok(!got.some((g) => g.startsWith(w)), `${w} should not be red`); };
const token = (n, atoms) => bytes(n, 64, u64(atoms)), capital = (n, atoms) => bytes(n, CAPITAL, u64(atoms));
// where the numbers stand: found by their values in the finished accounts, so that a changed layout is noticed here
const at = (n, v) => { const i = account(n).data.indexOf(u64(v)); assert.ok(i >= 0 && account(n).data.indexOf(u64(v), i + 1) < 0, `${v} stands once in ${n}`); return i; }, CAPITAL = at("pool", 130n * U), BUFFER = at("market", 50n * U);

test("a finished set-up: every row is right, on the first day and later", async () => { for (const o of [first, later]) { const rows = await verify(show(), o); assert.deepEqual(red(rows), []); assert.deepEqual(rows.filter((r) => r.moved).map((r) => r.what), []); assert.equal(new Set(rows.map((r) => `${r.group} | ${r.what}`)).size, rows.length, "every row has a name of its own"); assert.ok(rows.length > 190); } });
test("nothing on the chain: no row is right", async () => { const none = Object.fromEntries(names.map((n) => [n, null])); for (const o of [first, later]) assert.deepEqual((await verify(show(none), o)).filter((r) => r.ok && !/spending limits/.test(r.what)).map((r) => `${r.group}/${r.what}: ${r.got}`), []); });
test("one account gone, or given to another program: something is red, on every day", async () => {
  const other = Keypair.generate().publicKey; for (const n of ALL) for (const [what, a] of [["gone", null], ["another program's", { ...account(n), owner: other }]]) for (const o of [first, later]) assert.notDeepEqual(red(await verify(show({ [n]: a }), o)), [], `${n} is ${what}`);
});
test("money: less than planned is red on the first day, nothing left is red always; more is told", async () => {
  for (const [n, make, row, all] of [["pool", capital, "pool/money", 130n], ["seatPortfolio", capital, "our seat/money", 20n], ["dexVault", token, "exchange/USDC in the vault", 200n], ["market", (_, v) => bytes("market", BUFFER, u64(v)), "market/loss buffer, USDC", 50n]]) {
    has(await verify(show({ [n]: make(n, 0n) }), later), row); has(await verify(show({ [n]: make(n, all * U - 1n) }), first), row); }
  const more = await verify(show({ dexVault: token("dexVault", 200n * U + 1n) }), first); assert.deepEqual(red(more), []); assert.ok(more.some((r) => r.moved && /^USDC in the vault/.test(r.what)));
  has(await verify(show({ dexVault: token("dexVault", 200n * U - 1n) }), later), "exchange/USDC in the vault"); // less than the pool, the seat and the buffer say they have
  const lost = await verify(show({ pool: capital("pool", 120n * U), dexVault: token("dexVault", 190n * U) }), later); assert.deepEqual(red(lost), []); assert.ok(lost.some((r) => r.moved && r.group === "pool"));
});
test("the price and the cap", async () => {
  const price = account("market").data, P = [...Array(price.length / 8).keys()].map((i) => i * 8).filter((i) => { const v = price.readBigUInt64LE(i); return v > 59n * U && v < 62n * U; }), put = (v) => { const a = bytes("market", P[0], u64(v)); for (const i of P) u64(v).copy(a.data, i); return { market: a }; }; assert.ok(P.length > 0);
  for (const o of [first, later]) for (const v of [0n, 1n, 6_000_000n * U]) has(await verify(show(put(v)), o), "market/price"); has(await verify(show(put(95n * U)), first), "market/price"); not(await verify(show(put(95n * U)), later), "market/price");
});
test("a key that may trade for our seat is red on every day", async () => {
  const k = Keypair.generate().publicKey.toBuffer(); for (const o of [first, later]) has(await verify(show({ seat: bytes("seat", 144, k) }), o), "our seat/keys that may trade");
});
test("before the pool's money goes in: the market without price, cap or buffer is refused", async () => {
  for (const [n, a] of [["bufPool", null], ["market", bytes("market", BUFFER, u64(0n))], ["market", null]]) assert.ok((await wrongIn("market", show({ [n]: a }))).length > 0, n);
  const f = (r) => `${r.group}/${r.what}`, bad = (await wrongIn("market", show({ market: null, bufPool: null }))).map(f); for (const w of ["market/loss buffer, USDC", "loss buffer/shares of others", "market/price", "market/cap in contracts", "market/that cap"]) assert.ok(bad.some((b) => b.startsWith(w)), `${w}: ${bad.join("; ")}`);
});
test("a live key in a spare place of the price set, a program that may trade for the pool or our seat: red on every day", async () => {
  for (const o of [first, later]) { has(await verify(show({ set: bytes("set", 200 + 48 * 5 + 44, [1]) }), o), "price set/live keys in the other places"); for (const [n, g] of [["pool", "pool"], ["seatPortfolio", "our seat"]]) has(await verify(show({ [n]: bytes(n, 72, Buffer.alloc(32, 9)) }), o), `${g}/a program that may trade for it`); }
});
test("a price set on the chain that the robots would not run on is red, and no market is made on it", async () => {
  for (const [n, put] of [["bandBps", () => bytes("set", 40, u64(50))], ["confCapBps", () => bytes("set", 48, u64(50))], ["maxAgeSlots", () => bytes("set", 16, u64(100))]]) { const rows = await verify(show({ set: put() }), later); has(rows, `price set/${n}`, "price set/would the robots run"); assert.match(rows.find((r) => /would the robots/.test(r.what)).got, /the set/); assert.ok((await wrongIn("price", show({ set: put() }))).some((r) => /would the robots/.test(r.what))); }
  has(await verify(show({ feed: bytes("feed", 38, [0]) }), later), "SOL price/unit");
});
test("two nodes that show other money do not agree", async () => { await assert.rejects(verify(show({}, { dexVault: token("dexVault", 0n) }), { seconds: 0.01 }), { code: "nodes-differ" }); });
test("a multisig that names more members than fit is no multisig, and is not read into the memory", () => {
  const key = d.multisig.guardian, a = account("guardian"), at = 94 + (a.data[94] ? 33 : 1) + 1, data = Buffer.from(a.data); assert.equal(data.readUInt32LE(at), plan.roles.guardian.voters.length); data.writeUInt32LE(0x7fffffff, at);
  assert.throws(() => readMultisig({ ...a, data }, key, "guardian"), { code: "not-a-multisig" }); assert.equal(readMultisig(a, key, "guardian").threshold, plan.roles.guardian.threshold);
});
