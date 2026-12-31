// what a node or a caller sends that is not as it should be: never the process, never a slot for good, and nobody waits because of it: who asked gets an error at once. GW_FILE = another gateway, to see which rows fail on it
import { after, test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
const { makeGateway } = await import(process.env.GW_FILE ?? "./gateway.mjs");
const alive = setInterval(() => {}, 1000); after(() => clearInterval(alive)); // the gateway's own timers do not keep a process alive
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), K = (c) => c.repeat(44), O = { encoding: "base64" };
const text = (result) => ({ status: 200, text: JSON.stringify({ jsonrpc: "2.0", id: 1, result }) }), acc = (n) => ({ data: ["", "base64"], lamports: n, owner: K("1"), executable: false, rentEpoch: 0 });
const mk = (handler, o = {}) => { const calls = []; const g = makeGateway({ upstreams: ["http://one.test", "http://two.test"], rate: 50, burst: 50, methodRate: 50, deadlineMs: 6000, log: () => {}, request: async (url, body) => { const b = JSON.parse(body); calls.push(Object.assign(b, { host: new URL(url).hostname })); return handler(b, calls.length); }, ...o }); return { g, calls }; };
const within = (p, ms, what) => { let t; return Promise.race([p, new Promise((_, no) => { t = setTimeout(() => no(new Error(`no answer in ${ms} ms: ${what}`)), ms); })]).finally(() => clearTimeout(t)); };

// a node that cuts its answer off, or begins it and falls silent: the first `cuts` calls
const node = async (cuts, end) => { let n = 0; const s = http.createServer((q, r) => { q.resume(); q.on("end", () => { if (++n <= cuts) { r.writeHead(200, { "content-length": "1000" }); r.write('{"jsonrpc":'); if (end) setTimeout(() => r.destroy(), 20); return; } r.end(JSON.stringify({ jsonrpc: "2.0", id: 1, result: { value: n } })); }); });
  await new Promise((r) => s.listen(0, "127.0.0.1", r)); after(() => { s.closeAllConnections(); s.close(); }); return { url: `http://127.0.0.1:${s.address().port}`, n: () => n }; };
test("answers that are cut off: an error at once, their places are free again, and the node is asked for the next call", async () => {
  const x = await node(2, true), g = makeGateway({ upstreams: [x.url], rate: 50, burst: 50, methodRate: 50, maxInflight: 2, log: () => {} }); after(() => g.close());
  for (const v of await within(Promise.all([g.submit("a", "getBalance", [K("A")]), g.submit("a", "getBalance", [K("B")])]), 1500, "two cut answers")) assert.ok(v.error); assert.equal(g.stats().inflight, 0);
  assert.equal((await within(g.submit("a", "getBalance", [K("A")]), 1500, "the same call again")).result.value, 3);
});
test("an answer that begins and falls silent ends after the time without a byte, and the other node is asked", async () => {
  const x = await node(2, false), y = await node(0), g = makeGateway({ upstreams: [x.url, y.url], rate: 50, burst: 50, methodRate: 50, maxInflight: 2, upstreamTimeoutMs: 300, log: () => {} }); after(() => g.close());
  assert.ok((await within(Promise.all([g.submit("a", "getBalance", [K("A")]), g.submit("a", "getBalance", [K("B")])]), 5000, "silent")).every((v) => v.result)); assert.equal(x.n(), 2); assert.equal(g.stats().inflight, 0);
});

// one node, two, and a second one that fails, is silent, or may not take the call: the same for who asks
const bad = { "null": null, "no value": { context: { slot: 5 } }, "value null": { context: { slot: 5 }, value: null }, "no context": { value: [acc(1), acc(2)] }, "one account too few": { context: { slot: 5 }, value: [acc(1)] } }, H = "http://one.test";
const others = { "one node": [H], "two nodes": [H, "http://two.test"], "a second node for other calls only": [H, "http://two.test;methods=sendTransaction"], "a second node that is silent": [H, "http://two.test"], "a second node that refuses": [H, "http://two.test"] };
for (const [name, result] of Object.entries(bad)) for (const [who, upstreams] of Object.entries(others)) test(`${who}, accounts, answer "${name}": an error at once and for nobody "it does not exist", and the next read is right`, async () => {
  for (const [method, ask] of [["getMultipleAccounts", (g) => [g.submit("a", "getMultipleAccounts", [[K("A"), K("B")], O]), g.submit("b", "getMultipleAccounts", [[K("A"), K("B")], O])]], ["getAccountInfo", (g) => [g.submit("a", "getAccountInfo", [K("A"), O]), g.submit("a", "getAccountInfo", [K("B"), O])]]]) {
    const { g, calls } = mk((b, n) => (b.host === "two.test" && /silent/.test(who) ? new Promise(() => {}) : b.host === "two.test" && /refuses/.test(who) ? { status: 429, text: "slow down" } : n === 1 ? text(result) : text({ context: { slot: 9 }, value: b.params[0].map((_, i) => acc(i + 1)) })), { upstreams, deadlineMs: 30_000 }); after(() => g.close());
    for (const v of await within(Promise.all(ask(g)), 1000, `${method}, the odd one`)) assert.ok(v.error, JSON.stringify(v)); assert.equal(calls.length, 1); assert.equal(g.stats().inflight + g.stats().queue, 0);
    const v = await within(Promise.all(ask(g)), 1000, `${method}, the next one`); assert.deepEqual(v.map((x) => (method === "getAccountInfo" ? x.result?.value?.lamports : x.result?.value?.length)), method === "getAccountInfo" ? [1, 2] : [2, 2]); assert.equal(calls[1].host, "one.test", "the node goes on");
  }
});
test("null stays an answer where it is one (a transaction that the node does not know), and an account that does not exist stays null", async () => {
  const { g, calls } = mk((b) => text(b.method === "getTransaction" ? null : { context: { slot: 9 }, value: [null] })); after(() => g.close());
  assert.deepEqual(await g.submit("a", "getTransaction", ["sig"]), { result: null }); assert.deepEqual((await g.submit("a", "getAccountInfo", [K("A"), O])).result.value, null); assert.equal(calls.length, 2);
});

for (const label of ["constructor", "__proto__", "toString"]) test(`a label or a method named ${label} is a name like any other`, async () => {
  const keys = Object.keys, { g } = mk((b) => text(b.method === "getMultipleAccounts" ? { context: { slot: 9 }, value: b.params[0].map(() => acc(1)) } : 7)); after(() => g.close());
  try { for (const [l, m] of [[label, "keys"], ["a", label], [label, label], [label, "getBalance"]]) assert.equal((await within(g.submit(l, m, []), 3000, `${l} ${m}`)).result, 7);
    assert.equal(Object.keys, keys, "nothing of the language was changed"); const s = JSON.parse(JSON.stringify(g.stats())); assert.equal(Object.entries(s.byLabel).find(([k]) => k === label)?.[1].getBalance, 1);
    assert.equal((await within(g.submit("a", "getAccountInfo", [K("A"), O]), 3000, "an account after it")).result.value.lamports, 1);
  } finally { Object.keys = keys; }
});


test("a list that is cut off holds none of the node's other calls up", async () => {
  const s = http.createServer((q, r) => { let b = ""; q.on("data", (d) => (b += d)); q.on("end", () => { if (/getProgramAccounts/.test(b)) { r.writeHead(200, { "content-length": "1000" }); r.write("{"); setTimeout(() => r.destroy(), 20); } else r.end('{"jsonrpc":"2.0","id":1,"result":7}'); }); }); await new Promise((r) => s.listen(0, "127.0.0.1", r)); after(() => { s.closeAllConnections(); s.close(); });
  const g = makeGateway({ upstreams: [`http://127.0.0.1:${s.address().port}`], rate: 50, methodRate: 50, gpaRate: 50, log: () => {} }); after(() => g.close()); const list = g.submit("a", "getProgramAccounts", ["P"]); await sleep(300);
  assert.equal((await within(g.submit("a", "getBalance", [K("A")]), 1000, "another call")).result, 7); assert.ok((await within(list, 3000, "the list")).error); assert.equal(g.stats().inflight, 0);
});
test("an answer that comes byte by byte ends after the time for a whole call", async () => {
  const s = http.createServer((q, r) => { q.resume(); r.writeHead(200); const t = setInterval(() => r.write(" "), 50); r.on("close", () => clearInterval(t)); }); await new Promise((r) => s.listen(0, "127.0.0.1", r)); after(() => { s.closeAllConnections(); s.close(); });
  const g = makeGateway({ upstreams: [`http://127.0.0.1:${s.address().port}`], upstreamTimeoutMs: 400, upstreamTotalMs: 800, deadlineMs: 1000, rate: 50, methodRate: 50, log: () => {} }); after(() => g.close());
  assert.ok((await within(g.submit("a", "getBalance", [K("A")]), 4000, "a dripping answer")).error); assert.equal(g.stats().inflight, 0);
});
test("a node that gives odd answers for a long time does not fill the log", async () => {
  const log = [], { g } = mk(() => text(null), { log: (l) => log.push(l), upstreams: [H], rate: 1000, burstCap: 200, methodRate: 1000 }); after(() => g.close()); for (let i = 0; i < 150; i++) assert.ok((await g.submit("a", "getMultipleAccounts", [[K("A")], O])).error); assert.equal(log.length, 4, log.join("\n"));
});
test("one thing in a batch that is no request gets its own error, the others their answers", async () => {
  const { g } = mk(() => text(7)); after(() => g.close()); const v = await within(g.handle("a", [null, { id: 1, method: "getBalance", params: [K("A")] }, 5, { id: 2 }]), 3000, "the batch"); assert.deepEqual(v.map((x) => x.result ?? x.error.code), [-32600, 7, -32600, -32600]); assert.deepEqual(v.map((x) => x.id), [null, 1, null, 2]);
});

test("one node gives odd answers for a while: when it is well its next read is answered at once, no pause holds it", async () => {
  let odd = true; const { g } = mk((b) => (odd ? text(null) : text({ context: { slot: 9 }, value: b.params[0].map(() => acc(1)) })), { upstreams: [H] }); after(() => g.close()); for (const k of "ABCD") assert.ok((await within(g.submit("a", "getMultipleAccounts", [[K(k)], O]), 1500, k)).error);
  odd = false; assert.equal((await within(g.submit("a", "getMultipleAccounts", [[K("E")], O]), 1000, "the first good one")).result?.value.length, 1);
});
test("an address that is none in the settings: its calls fail, the process lives", async () => {
  const g = makeGateway({ upstreams: ["no address"], rate: 50, methodRate: 50, deadlineMs: 300, upstreamTotalMs: 200, log: () => {} }); after(() => g.close()); assert.ok((await within(g.submit("a", "getBalance", [K("A")]), 3000, "no address")).error); await sleep(400);
});
test("a 429 whose body is cut off is a 429: the node is left alone", async () => {
  let n = 0; const s = http.createServer((q, r) => { n++; q.resume(); r.writeHead(429, { "content-length": "1000" }); r.write("slow"); setTimeout(() => r.destroy(), 20); }); await new Promise((r) => s.listen(0, "127.0.0.1", r)); after(() => { s.closeAllConnections(); s.close(); });
  const g = makeGateway({ upstreams: [`http://127.0.0.1:${s.address().port}`], rate: 50, methodRate: 50, deadlineMs: 700, log: () => {} }); after(() => g.close()); assert.ok((await within(g.submit("a", "getBalance", [K("A")]), 4000, "a cut 429")).error); assert.equal(n, 1); assert.equal(g.stats().upstream429, 1);
});
