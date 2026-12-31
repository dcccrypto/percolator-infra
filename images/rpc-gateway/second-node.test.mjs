// A node that fails on one method (Helius' devnet, 28 Dec 2026 from 10:07Z). Every row was red on the gateway of that morning (GW_FILE=<that file> node --test second-node.test.mjs).
import { after, test } from "node:test";
const alive = setInterval(() => {}, 1000); after(() => clearInterval(alive)); // the gateway's own timers do not keep a process alive (seen with the CI's node)
import assert from "node:assert/strict";
import fs from "node:fs"; import os from "node:os"; import path from "node:path";
import { chain, name } from "./fake-chain.mjs";
const { makeGateway } = await import(process.env.GW_FILE ?? "./gateway.mjs");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ok = (result) => ({ status: 200, text: JSON.stringify({ jsonrpc: "2.0", id: 1, result }) }), no = (code, message) => ({ status: 200, text: JSON.stringify({ jsonrpc: "2.0", id: 1, error: { code, message } }) }), IMAX = no(-32005, "IMAX backend unavailable");
const K1 = "https://one.example/?api-key=SECRET-ONE", K2 = "https://two.example/v2/SECRET-TWO", F = "https://free.example";
const who = (u) => (u.includes("one.") ? "one" : u.includes("two.") ? "two" : "free");
// an accounts answer has a context and a value, or the gateway takes it for none (odd-answers): a stand-in's word for who answered goes into the value
const shaped = (b, r) => { if (!(b.method === "getAccountInfo" || b.method === "getMultipleAccounts") || r.status !== 200) return r; let j; try { j = JSON.parse(r.text); } catch { return r; } return typeof j?.result === "string" ? ok({ context: { slot: 1 }, value: b.method === "getAccountInfo" ? j.result : [].concat(b.params[0]).map(() => j.result) }) : r; };
const said = (r) => [].concat(r.result?.value ?? r.result)[0];
const ACCOUNTS = new Set(["getAccountInfo", "getMultipleAccounts", "getBalance", "getTokenAccountBalance"]), LIST = "getProgramAccounts";
/** `on(node, body, n)` = what this node says; nodes: which there are */
const mk = (on, o = {}) => { const calls = [], logs = []; const { nodes = [K1, K2, F], ...rest } = o;
  const g = makeGateway({ rate: 500, burst: 500, burstCap: 500, methodRate: 500, gpaRate: 500, ttl: { getBalance: 0, getMultipleAccounts: 0, getAccountInfo: 0, getProgramAccounts: 0, getLatestBlockhash: 0 }, upstreams: nodes.map((x) => `${x};rate=500`), upstreamFile: undefined, sendFailover: true, WebSocketImpl: null, log: (l) => logs.push(l),
    request: async (url, body) => { const b = JSON.parse(body), c = { n: who(url), m: b.method, at: Date.now(), p: b.params }; calls.push(c); return shaped(b, await on(c.n, b, calls.length)); }, ...rest });
  return { g, calls, logs, of: (n, m) => calls.filter((c) => c.n === n && (!m || c.m === m)) }; };
const today = (n, b) => (n === "one" && (ACCOUNTS.has(b.method) || b.method === "simulateTransaction") ? IMAX : n === "one" && b.method === LIST ? { status: 500, text: "Internal server error" } : ok(`${n}:${b.method}`));
let k = 0; const read = (g, m = "getBalance") => g.submit("keeper", m, [`key${k++}`]);

test("1 the outage of 28 Dec: accounts -32005 inside HTTP 200, lists HTTP 500: no client sees an error, the second node answers", async () => {
  const { g, of } = mk(today);
  for (let i = 0; i < 30; i++) for (const m of ["getBalance", "getMultipleAccounts", LIST]) { const r = await read(g, m); assert.equal(r.error, undefined, `${m} ${i}: ${r.error?.message}`); assert.equal(said(r), `two:${m}`); }
  assert.equal(of("free").length, 0, "the free node was not needed"); assert.ok(of("one", "getBalance").length <= 4, `the first node was asked ${of("one", "getBalance").length} times for what it can not do`);
});
test("2 both keyed nodes so: the free one answers", async () => {
  const { g } = mk((n, b) => (n === "two" ? today("one", b) : today(n, b)));
  for (let i = 0; i < 10; i++) for (const m of ["getBalance", LIST]) { const r = await read(g, m); assert.equal(r.result, `free:${m}`); }
});
test("3 the first node keeps what it can do: signatures and blockhashes stay there, also between failing lists", async () => {
  const { g, of } = mk(today);
  await Promise.all(Array.from({ length: 40 }, (_, i) => read(g, i % 2 ? LIST : "getSignaturesForAddress")));
  for (let i = 0; i < 10; i++) { await read(g, LIST); await read(g, "getSignaturesForAddress"); await read(g, "getLatestBlockhash"); }
  assert.equal(of("two", "getSignaturesForAddress").length, 0); assert.equal(of("one", "getSignaturesForAddress").length, 30); assert.equal(of("two", "getLatestBlockhash").length, 0);
});
test("4 a real refusal is an answer: it reaches the caller unchanged, one call, no second node", async () => {
  const { g, calls } = mk((n, b) => no(b.method === "sendTransaction" ? -32002 : -32602, `${n} says no`));
  const a = await g.submit("keeper", "sendTransaction", ["tx"]), b = await read(g); assert.deepEqual([a.error, b.error], [{ code: -32002, message: "one says no" }, { code: -32602, message: "one says no" }]); assert.equal(calls.length, 2);
});
test("5 a question that NO node can answer: the caller gets the node's words soon, and no node loses the method for it", async () => {
  const { g, of } = mk((n, b) => (String(b.params[0]).startsWith("poison") ? no(-32603, `${n}: internal`) : ok(n)));
  const t = Date.now(); for (let i = 0; i < 20; i++) { const r = await g.submit("bot", "getBalance", [`poison${i}`]); assert.equal(r.error.code, -32603); } assert.ok(Date.now() - t < 5000, `took ${Date.now() - t} ms`);
  assert.equal((await read(g)).result, "one", "the first node still answers the others"); assert.equal(of("two").length, 20);
});
test("6 back again: one trial call at a time after the rest, then all calls; the rest doubles while it goes on", async () => {
  let bad = true; const { g, of } = mk((n, b) => (bad ? today(n, b) : ok(`${n}:${b.method}`)), { awayMs: 300 });
  for (let i = 0; i < 5; i++) await read(g); const n0 = of("one").length; assert.equal(n0, 3);
  await sleep(330); await Promise.all(Array.from({ length: 20 }, () => read(g))); const n1 = of("one").length - n0; assert.ok(n1 >= 1 && n1 <= 2, `${n1} trial calls`);
  await sleep(330); await read(g); assert.equal(of("one").length - n0, n1, "it rests longer now"); bad = false; await sleep(330); await read(g);
  for (let i = 0; i < 5; i++) assert.equal((await read(g)).result, "one:getBalance");
});
test("7 a send that the first node refuses with -32005 goes to the second with the same bytes", async () => {
  const { g, calls } = mk((n, b) => (n === "one" && b.method === "sendTransaction" ? IMAX : ok("sig"))); const r = await g.submit("orders", "sendTransaction", ["BYTES", { skipPreflight: true }]);
  assert.equal(r.result, "sig"); const s = calls.filter((c) => c.m === "sendTransaction"); assert.deepEqual(s.map((c) => c.n), ["one", "two"]); assert.deepEqual(s[0].p, s[1].p);
});
test("8 only one node, one hiccup (no JSON, no answer, 5xx): asked again soon, not after the deadline", async () => {
  for (const hiccup of [() => ({ status: 200, text: JSON.stringify("Backend error, StatusCode: 429, retried 0") }), () => { throw new Error("socket hang up"); }, () => ({ status: 503, text: "" })]) {
    let n = 0; const { g } = mk(() => (++n === 1 ? hiccup() : ok("fine")), { nodes: [F], deadlineMs: 20_000 }); const t = Date.now(), r = await read(g); assert.equal(r.result, "fine"); assert.ok(Date.now() - t < 7000, `took ${Date.now() - t} ms`);
  }
});
test("9 everything away, then back: the callers get errors, nothing hangs past its deadline, and it goes on by itself", async () => {
  let bad = true; const { g } = mk(() => { if (bad) throw new Error("away"); return ok("fine"); }, { deadlineMs: 1500 });
  const t = Date.now(), rs = await Promise.all(Array.from({ length: 10 }, () => read(g))); assert.ok(rs.every((r) => r.error)); assert.ok(Date.now() - t < 3000); bad = false; await sleep(5100); assert.equal((await read(g)).result, "fine");
});
test("10 the keys are in no log line, no answer and not in /stats", async () => {
  const { g, logs } = mk(today); for (let i = 0; i < 6; i++) { await read(g); await read(g, LIST); } const all = logs.join("\n") + JSON.stringify(g.stats()); assert.ok(!/SECRET/.test(all), all.match(/.{40}SECRET.{10}/)?.[0]); assert.ok(logs.some((l) => /one\.example fails on getBalance/.test(l)), "and it is said"); assert.ok(g.stats().upstreams[0].away.some((a) => a.method === "getBalance"));
});
test("11 two keyed lines in the file come before the free node, in their order", async () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "gw-")), "up"); fs.writeFileSync(f, `${K1};rate=500\n${K2};rate=500\n`); const seen = []; const bad = new Set();
  const { g } = mk((n) => { seen.push(n); return bad.has(n) ? IMAX : ok(n); }, { nodes: [F], upstreamFile: f, keyedFirst: true });
  assert.equal((await read(g)).result, "one"); bad.add("one"); assert.equal((await read(g)).result, "two"); bad.add("two"); assert.equal((await read(g)).result, "free");
});
test("12 gpaComplete: a paid node whose lists fail is left alone for a while; the free node answers at once", async () => {
  const { g, of } = mk((n, b) => (b.method === LIST ? (n === "one" ? IMAX : ok({ context: { slot: 5 }, value: [] })) : ok(n)), { nodes: [`${K1};notmethods=getProgramAccounts`, F] }); g.feat.gpaComplete = true; for (let i = 0; i < 12; i++) { const r = await g.submit("keeper", LIST, ["P", { encoding: "base64", commitment: "confirmed", withContext: true, filters: [{ dataSize: 100 + i }] }]); assert.ok(r.result, r.error?.message); } assert.ok(of("one", LIST).length <= 4, `${of("one", LIST).length} lists asked of the node that has none`);
});
class Sock { static made = []; constructor(u) { this.u = u; Sock.made.push(this); setTimeout(() => this.onopen?.(), 5); } send(s) { const j = JSON.parse(s); if (Sock.bad.test(this.u)) this.onmessage?.({ data: JSON.stringify({ jsonrpc: "2.0", id: j.id, error: { code: -32603, message: "Internal error" } }) }); } close() {} }
test("13 the websocket: an address that opens and brings no slot is followed by the next in the file", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gw-")), f = path.join(dir, "ws"), up = path.join(dir, "up"), ft = path.join(dir, "features.json"); fs.writeFileSync(f, "wss://one.example/?api-key=SECRET-ONE\nwss://two.example/SECRET-TWO\n"); fs.writeFileSync(up, `${K1};rate=5`); fs.writeFileSync(ft, "{}"); Sock.made = []; Sock.bad = /one/; let shift = 0;
  const { g, logs } = mk(() => ok(1), { nodes: [F], upstreamFile: up, keyedFirst: true, wsUrlFile: f, WebSocketImpl: Sock, featuresFile: ft, port: 0, now: () => Date.now() + shift });
  try { await g.listen(); await sleep(50); assert.match(Sock.made[0].u, /one/); shift = 6000; await sleep(4500); assert.match(Sock.made.at(-1).u, /two/); assert.ok(!/SECRET/.test(logs.join())); } finally { g.close(); }
});
test("14 a node that never answers: after the first calls it is tried by one call at a time, rarer and rarer; the others do not wait; back again it is used at once", async () => {
  let bad = true, clock = 0; const now = () => Date.now() + clock; const { g, of } = mk((n) => (n === "one" && bad ? sleep(300).then(() => { throw new Error("timeout"); }) : ok(n)), { now, maxInflight: 4, upstreamTimeoutMs: 300, deadlineMs: 20_000 });
  const MANY = ["getBalance", "getTokenAccountBalance", "getTokenSupply", "getInflationReward", "getStakeMinimumDelegation", "getVoteAccounts", "getLeaderSchedule", "getBlockProduction"]; // (another method each time: it is the node that is silent)
  let slow = 0, asked = 0; for (let round = 0; round < 8; round++) { const t = Date.now(), rs = await Promise.all(Array.from({ length: 12 }, async () => { const r = await read(g, MANY[round]); if (Date.now() - t > 250) slow++; return r; })); assert.ok(rs.every((r) => r.result === "two")); clock += 5100; asked += 12; }
  assert.ok(of("one").length <= 4 + 4, `asked ${of("one").length} times`); assert.ok(slow <= 12 + 4, `${slow} of ${asked} waited`);
  bad = false; clock += 61_000; await read(g); assert.equal((await read(g)).result, "one"); await Promise.all(Array.from({ length: 10 }, () => read(g))); assert.ok(of("one").length >= 12);
});
// ---- what an independent attack found (28 Dec 2026, 1A 1B 2 3B 5A), each red on the first version of this repair ----
const soon = async (p, ms = 3000) => { const t = Date.now(), r = await p; assert.ok(Date.now() - t < ms, `took ${Date.now() - t} ms`); return r; };
test("15 the first node is away for the method, or down, and the second has one hiccup: asked again in a moment, not held to the deadline", async () => {
  let two = 0, hick = null; const { g } = mk((n, b) => (n === "one" ? (b.method === "getBalance" ? IMAX : { status: 429, text: "max usage reached" }) : ++two && hick ? ((x) => ((hick = null), x))(hick) : ok("two")), { nodes: [K1, K2] });
  for (let i = 0; i < 4; i++) assert.equal((await read(g)).result, "two"); for (const h of [IMAX, { status: 503, text: "" }, { status: 200, text: "<html>" }]) { hick = h; assert.equal((await soon(read(g))).result, "two"); }
  assert.equal((await read(g, "getTokenAccountBalance")).result, "two"); for (const h of [IMAX, { status: 503, text: "" }]) { hick = h; assert.equal(said(await soon(read(g, "getMultipleAccounts"))), "two"); }
});
test("16 a key that is refused or used up, a proxy's own page, a method that is not there: the next node answers, and the bad one is asked rarely", async () => {
  for (const x of [{ status: 401, text: JSON.stringify({ jsonrpc: "2.0", id: 1, error: { code: -32401, message: "invalid api key" } }) }, { status: 403, text: JSON.stringify({ error: { code: 403, message: "quota" } }) }, { status: 401, text: JSON.stringify({ error: "Must be authenticated" }) }, { status: 402, text: "" }, no(-32429, "slow down"), no(429, "slow down"), no(-32601, "no such method"), { status: 200, text: `<html>${"x".repeat(5000)}</html>` }, { status: 403, text: "<html>" }]) {
    const { g, of } = mk((n) => (n === "one" ? x : ok("two"))); for (let i = 0; i < 12; i++) assert.equal((await soon(read(g))).result, "two", JSON.stringify(x).slice(0, 60)); assert.ok(of("one").length <= 4, `${JSON.stringify(x).slice(0, 60)}: ${of("one").length} times`);
    const alone = mk(() => x, { nodes: [K1] }); assert.ok((await soon(read(alone.g))).error);
  }
});
test("17 cheap questions of a stranger take nothing from the others: an old block, a heavy question that hangs, one that breaks every node", async () => {
  const a = mk((n) => (n === "one" ? no(-32004, "Block not available") : ok("two"))); for (let i = 0; i < 8; i++) assert.equal((await read(a.g, "getBlock")).result, "two"); assert.equal(a.of("one").length, 8, "not blamed");
  const b = mk((n, x) => { if (n === "one" && x.method === LIST) throw new Error("timeout"); return ok(n); }); for (let i = 0; i < 4; i++) assert.equal((await read(b.g, LIST)).result, "two"); assert.equal((await read(b.g)).result, "one"); assert.equal((await b.g.submit("keeper", "sendTransaction", ["tx"])).result, "one"); assert.ok(b.of("one", LIST).length <= 2);
  const c = mk((n, x) => (x.params[0] === "bad" ? { status: 500, text: "" } : ok(n)), { deadlineMs: 6000 }), bad = Array.from({ length: 6 }, () => c.g.submit("bot", "getBalance", ["bad"])); for (let i = 0; i < 10; i++) { assert.equal((await soon(read(c.g), 1000)).result, "one"); await sleep(50); } assert.ok((await Promise.all(bad)).every((r) => r.error));
});
test("18 accounts of several callers are asked in one question: a wrong key of one costs the others nothing, and an answer without a list hangs nobody", async () => {
  const on = (n, b) => (b.params[0].includes("wrong") ? no(-32602, "Invalid param: WrongSize") : ok({ context: { slot: 5 }, value: b.params[0].map((x) => ({ x })) })), { g } = mk(on);
  const [a, w, c] = await soon(Promise.all([g.submit("keeper", "getAccountInfo", ["k1"]), g.submit("bot", "getAccountInfo", ["wrong"]), g.submit("orders", "getAccountInfo", ["k2"])])); assert.deepEqual([a.result.value.x, w.error.code, c.result.value.x], ["k1", -32602, "k2"]);
  const h = mk(() => ok(5)); assert.ok((await soon(h.g.submit("keeper", "getAccountInfo", ["k1"]))).error);
});
/** says a slot every 50 ms: `at(address)` = which one now, undefined = nothing */
class Ticks { static at = () => undefined; static made = []; constructor(u) { this.u = u; const C = this.constructor; C.made.push(this); if (!u.includes("closed")) setTimeout(() => { this.t = setInterval(() => { const slot = C.at(u); if (slot !== undefined) this.onmessage?.({ data: JSON.stringify({ jsonrpc: "2.0", method: "slotsUpdatesNotification", params: { subscription: 1, result: { type: "optimisticConfirmation", slot, timestamp: 1 } } }) }); }, 50); this.onopen?.(); }, 5); } send() {} close() { clearInterval(this.t); } }
test("19 the websocket: one that never opens is left; a good one that is some slots behind the one before is kept until it has caught up, a slot that never was does not stand for ever", async () => {
  const t0 = Date.now(), tip = () => 1000 + Math.floor((Date.now() - t0) / 100);
  const go = async (urls, at, ms) => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gw-")), f = path.join(dir, "ws"), up = path.join(dir, "up"), ft = path.join(dir, "features.json"); fs.writeFileSync(up, `${K1};rate=5`); fs.writeFileSync(ft, "{}"); fs.writeFileSync(f, urls.join("\n")); class T extends Ticks { static at = at; static made = []; } const { g } = mk(() => ok(1), { nodes: [F], upstreamFile: up, keyedFirst: true, wsUrlFile: f, WebSocketImpl: T, featuresFile: ft, port: 0 }); try { await g.listen(); await sleep(ms); return { made: T.made.map((x) => x.u.slice(6, 9)).join(), ws: g.stats().ws }; } finally { g.close(); } };
  let dead = false; setTimeout(() => (dead = true), 2000);
  const [a, b, c] = await Promise.all([go(["wss://one.example", "wss://two.example"], (u) => (u.includes("one") ? (dead ? undefined : tip()) : tip() - 70), 20_000), go(["wss://closed.example", "wss://two.example"], () => tip(), 9000),
    go(["wss://one.example", "wss://two.example", "wss://six.example"], (u) => (u.includes("one") ? (dead ? undefined : 9_000_000) : tip()), 34_000)]); assert.equal(a.made, "one,two"); assert.ok(a.ws.healthy, "caught up");
  assert.ok(c.ws.healthy && c.ws.confirmedSlot < 9_000_000, "a slot that never was is forgotten again"); assert.equal(b.made, "clo,two"); assert.ok(b.ws.healthy);
});
test("20 a node that was silent for minutes and is well again is used again within a quarter of a minute", async () => {
  let bad = true, clock = 0; const { g } = mk((n) => (n === "one" && bad ? sleep(50).then(() => { throw new Error("timeout"); }) : ok(n)), { now: () => Date.now() + clock, upstreamTimeoutMs: 50, deadlineMs: 20_000 });
  for (let i = 0; i < 40; i++) { await read(g); clock += 5100; } bad = false; const t = clock; while ((await read(g)).result !== "one") { clock += 1000; assert.ok(clock - t < 15_000, `${clock - t} ms`); }
});
test("21 more orders than the node takes: the newest transaction goes first, those of other services in turn", async () => {
  for (const label of ["orders", "keeper"]) { const sent = [], { g } = mk((n, b) => { sent.push(+b.params[0].slice(2)); return ok("sig"); }, { upstreams: [`${F};rate=5;burst=1`], burst: 1, burstCap: 1, methodRate: 5 }), all = []; for (let i = 0; i < 6; i++) { all.push(g.submit(label, "sendTransaction", [`tx${i}`])); await sleep(15); } await Promise.all(all);
    const late = sent.slice(-4); assert.deepEqual(late, [...late].sort((a, b) => (label === "orders" ? b - a : a - b)), `${label}: ${sent}`); }
});
test("22 a method that failed for an hour and is well again: the node answers it again within a minute and a quarter, whenever in its rest that is", async () => {
  for (const long of [62, 64]) { let bad = true, clock = 0; const { g, of } = mk((n, b) => (bad ? today(n, b) : ok(n)), { now: () => Date.now() + clock }); for (let i = 0; i < long; i++) { assert.equal((await read(g)).result.slice(0, 3), "two"); clock += 60_000; } assert.ok(of("one").length <= long + 5, `${of("one").length}`);
    bad = false; const t = clock; while ((await read(g)).result !== "one") { clock += 5000; assert.ok(clock - t < 75_000, `${long}: ${clock - t} ms`); } }
});
test("23 the first node is down and the second does not have that slot or block yet: it says so at once, and is asked once", async () => {
  for (const [m, code] of [["getSlot", -32016], ["getBlock", -32004]]) { const { g, of } = mk((n, b) => { if (n === "one") throw new Error("connect ECONNREFUSED"); return b.method === m ? no(code, "not yet") : ok("two"); }, { nodes: [K1, K2] }); assert.equal((await read(g)).result, "two"); const n = of("two").length, t = Date.now(), r = await g.submit("orders", m, [{ minContextSlot: 9 }]); assert.equal(r.error?.code, code); assert.ok(Date.now() - t < 500, `${m}: ${Date.now() - t} ms`); assert.equal(of("two").length, n + 1); }
  const { g } = mk((n) => (n === "one" ? no(-32016, "not yet") : ok("two"))); assert.equal((await g.submit("orders", "getSlot", [{ minContextSlot: 9 }])).result, "two", "another node that is well is still asked");
});
test("24 a transaction that the silent first node did pass on, the second says it knows it: accounts are read anew", async () => {
  let n1 = 0; const { g } = mk((n, b) => { if (b.method === "sendTransaction") { if (n === "one") throw new Error("timeout"); return no(-32002, "Transaction simulation failed: This transaction has already been processed"); } return ok({ context: { slot: 5 }, value: [{ n: ++n1 }] }); }, { nodes: [K1, K2], ttl: { getMultipleAccounts: 60_000 } });
  const look = async () => JSON.stringify((await g.submit("orders", "getMultipleAccounts", [["k1"]])).result), a = await look(); assert.equal(await look(), a, "kept"); await g.submit("orders", "sendTransaction", ["tx"]); assert.notEqual(await look(), a);
});
test("25 an answer that is cut off is an error at once with a second node too, and a node that was silent before is in use again: it spoke", async () => {
  let jump = 0, n1 = 0; const { g, of } = mk((n) => { if (n !== "one") return ok(n); n1++; if (n1 === 1) throw new Error("upstream timeout"); if (n1 === 2) throw Object.assign(new Error("answer cut off"), { cut: true }); return ok("one"); }, { nodes: [K1, K2], now: () => Date.now() + jump });
  assert.equal((await read(g)).result, "two", "silent: the second node answers"); jump = 6000; // past the rest of a silent node
  assert.ok((await read(g)).error, "cut off: who asked hears it"); assert.equal(of("two").length, 1, "the second node was not asked for that call");
  assert.equal((await read(g)).result, "one", "the next call is the first node's again");
});

// ---- rows 26 on: one keyed node and the free one, at the rates the task runs with (keyed 60 a second, free 1.9, burst 20) ----
const REAL = { nodes: [], upstreams: [`${K1};rate=60;notmethods=getProgramAccounts`, `${F};rate=1.9`], burstCap: 20, methodRate: 40, deadlineMs: 30_000 };
const R429 = { status: 429, text: "" }, R503 = { status: 503, text: "" }, gone = () => { throw new Error("socket hang up"); };
const inTime = async (p, ms = 12_000) => { const t = Date.now(), r = await Promise.race([p, sleep(ms).then(() => ({ error: { message: `nothing in ${ms} ms` } }))]); return { r, ms: Date.now() - t }; };

test("26 the first node fails a question once and the free node says no (429 or quota): the first node is asked again, in seconds", async () => {
  const fails = { "-32005": () => IMAX, "401": () => ({ status: 401, text: "" }), "no JSON": () => ({ status: 200, text: "<html>" }), "503": () => R503, "no such slot": () => no(-32004, "not here"), "no connection": gone };
  const noes = [R429, { status: 429, text: "max usage reached" }];
  await Promise.all(Object.entries(fails).flatMap(([why, bad]) => noes.map(async (said) => {
    let n = 0; const { g } = mk((node) => (node !== "one" ? said : ++n === 1 ? bad() : ok("one")), REAL);
    const { r, ms } = await inTime(read(g)); assert.equal(r.result, "one", `${why} then ${said.text || 429}: ${r.error?.message}`); assert.ok(ms < 9000, `${why}: ${ms} ms`);
  })));
});

test("27 a fault of a second or two at the first node costs nothing once it is over", async () => {
  const cases = [["getMultipleAccounts", 10, 1000, () => IMAX], ["getMultipleAccounts", 10, 1000, () => R503], ["sendTransaction", 5, 2000, () => IMAX]];
  await Promise.all(cases.map(async ([m, rps, fault, bad]) => {
    const t0 = Date.now(), { g } = mk((node, b) => (node === "one" && Date.now() - t0 < fault ? bad() : ok(`${node}:${b.method}`)), REAL), rec = [], all = [];
    while (Date.now() - t0 < fault + 4000) { const at = Date.now() - t0; all.push(read(g, m).then((r) => rec.push({ at, ms: Date.now() - t0 - at, ok: !r.error }))); await sleep(1000 / rps); }
    await Promise.all(all); const after = rec.filter((x) => x.at > fault + 100);
    assert.ok(after.length >= 15 && after.every((x) => x.ok), `${m}: ${after.filter((x) => !x.ok).length} of ${after.length} failed`);
    const worst = Math.max(...after.map((x) => x.ms)); assert.ok(worst < 2000, `${m}: after the fault the slowest took ${worst} ms`);
  }));
});

test("28 a node that rests is asked at once when no other node can answer", async () => {
  const bads = { "-32005": () => IMAX, "503": () => R503, "429": () => R429, "no connection": gone };
  await Promise.all(Object.entries(bads).flatMap(([why, bad]) => ["getBalance", "sendTransaction"].map(async (m) => {
    let one = true, two = false; const { g } = mk((node) => (node === "one" ? (one ? IMAX : ok("one")) : two ? bad() : ok("two")), REAL);
    for (let i = 0; i < 4; i++) assert.equal((await read(g, m)).result, "two");
    one = false; two = true; const { r, ms } = await inTime(read(g, m), 6000); assert.equal(r.result, "one", `${m}, free ${why}: ${r.error?.message}`); assert.ok(ms < 2000, `${m}, free ${why}: ${ms} ms`);
  })));
});

test("29 the same for lists: the resting list node is asked when the free node cannot answer", async () => {
  const c = chain(); c.put(name(0), Buffer.alloc(8, 1)); let paid = false, free = false;
  const J = (v) => ({ status: 200, text: JSON.stringify({ jsonrpc: "2.0", id: 1, ...v }) });
  const { g } = mk((node, b) => (b.method === LIST ? (node === "one" ? (paid ? { status: 500, text: "x" } : J(c.paid(b.params))) : free ? R429 : J(c.free(b.params))) : b.method === "getMultipleAccounts" ? J(c.single(b.params)) : ok(node)),
    { ...REAL, gpaRate: 20, gpaComplete: { badMs: 0, retryMs: 1 } });
  g.feat.gpaComplete = true; const list = () => g.submit("keeper", LIST, ["Prog1111111111111111111111111111111111111111", { encoding: "base64", commitment: "confirmed", withContext: true }]);
  assert.equal((await list()).result.value.length, 1); paid = true; for (let i = 0; i < 3; i++) assert.equal((await list()).result.value.length, 1);
  paid = false; free = true; await sleep(1500); const { r, ms } = await inTime(list(), 6000); assert.equal(r.result?.value?.length, 1, r.error?.message); assert.ok(ms < 3000, `${ms} ms`);
});

test("30 a resting node that hangs gets one call at a time, also when the free node has no room left", async () => {
  let hang = false, there = 0, most = 0; const { g } = mk(async (node) => { if (node !== "one") return ok("two"); if (!hang) throw new Error("socket hang up"); most = Math.max(most, ++there); await sleep(2000); there--; throw new Error("upstream timeout"); }, REAL);
  await read(g, "getTransaction"); hang = true; await sleep(200);
  const all = Array.from({ length: 12 }, () => read(g, "getTransaction")); await sleep(1500); assert.ok(most <= 1, `${most} calls at once to a node that hangs`); await Promise.all(all);
});

test("31 the free node is out of quota and the first node fails twice in a row: the question still reaches the first node", async () => {
  let n = 0; const { g } = mk((node) => (node !== "one" ? { status: 429, text: "max usage reached" } : ++n <= 2 ? R503 : ok("one")), REAL);
  const { r, ms } = await inTime(read(g)); assert.equal(r.result, "one", r.error?.message); assert.ok(ms < 9000, `${ms} ms`);
});
