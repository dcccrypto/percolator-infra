// what a node or a caller sends that is not as it should be: it costs that one call, never the process and never a slot. GW_FILE = another gateway, to see which rows fail on it
import { after, test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
const { makeGateway } = await import(process.env.GW_FILE ?? "./gateway.mjs");
const alive = setInterval(() => {}, 1000); after(() => clearInterval(alive)); // the gateway's own timers do not keep a process alive
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), K = (c) => c.repeat(44), O = { encoding: "base64" };
const text = (result) => ({ status: 200, text: JSON.stringify({ jsonrpc: "2.0", id: 1, result }) }), acc = (n) => ({ data: ["", "base64"], lamports: n, owner: K("1"), executable: false, rentEpoch: 0 });
const mk = (handler, o = {}) => { const calls = []; const g = makeGateway({ upstreams: ["http://one.test", "http://two.test"], rate: 50, burst: 50, methodRate: 50, deadlineMs: 6000, log: () => {}, request: async (url, body) => { const b = JSON.parse(body); calls.push(Object.assign(b, { host: new URL(url).hostname })); return handler(b, calls.length); }, ...o }); return { g, calls }; };
const within = (p, ms, what) => { let t; return Promise.race([p, new Promise((_, no) => { t = setTimeout(() => no(new Error(`no answer in ${ms} ms: ${what}`)), ms); })]).finally(() => clearTimeout(t)); };

// a node that cuts its answer off: the first `cuts` calls get a status, a part of the body and then nothing (end = the connection is closed, else it is held)
const node = async (cuts, end) => { let n = 0; const s = http.createServer((q, r) => { q.resume(); q.on("end", () => { if (++n <= cuts) { r.writeHead(200, { "content-length": "1000" }); r.write('{"jsonrpc":'); if (end) setTimeout(() => r.destroy(), 20); return; } r.end(JSON.stringify({ jsonrpc: "2.0", id: 1, result: { value: n } })); }); });
  await new Promise((r) => s.listen(0, "127.0.0.1", r)); after(() => { s.closeAllConnections(); s.close(); }); return { url: `http://127.0.0.1:${s.address().port}`, n: () => n }; };
for (const end of [true, false]) test(`an answer that is ${end ? "cut off" : "begun and never finished"} gives its place back, and the other node is asked`, async () => {
  const x = await node(2, end), y = await node(0, end), g = makeGateway({ upstreams: [x.url, y.url], rate: 50, burst: 50, methodRate: 50, maxInflight: 2, upstreamTimeoutMs: 300, deadlineMs: 15_000, log: () => {} }); after(() => g.close());
  const two = [g.submit("a", "getBalance", [K("A")]), g.submit("a", "getBalance", [K("B")])]; await sleep(900);
  assert.equal(g.stats().inflight, 0, "both places are free again");
  const r = await within(Promise.all([...two, g.submit("a", "getBalance", [K("C")])]), 13_000, "after two answers without an end"); assert.ok(r.every((v) => v.result), "all three are answered"); assert.equal(x.n(), 2);
});

const bad = { "null": null, "no value": { context: { slot: 5 } }, "value null": { context: { slot: 5 }, value: null }, "no context": { value: [acc(1), acc(2)] }, "one account too few": { context: { slot: 5 }, value: [acc(1)] } };
for (const [name, result] of Object.entries(bad)) test(`accounts, answer "${name}": the other node is asked, nobody hears that an account is gone, and the process lives`, async () => {
  const good = (b) => text({ context: { slot: 9 }, value: b.method === "getBalance" ? 7 : b.params[0].map((_, i) => acc(i + 1)) }), { g, calls } = mk((b, n) => (n === 1 ? text(result) : good(b))); after(() => g.close());
  const r = await within(Promise.all([g.submit("a", "getAccountInfo", [K("A"), O]), g.submit("a", "getAccountInfo", [K("B"), O])]), 5500, name);
  assert.deepEqual(r.map((v) => v.result?.value?.lamports), [1, 2]); assert.deepEqual(calls.map((c) => c.host), ["one.test", "two.test"]);
  assert.equal((await within(g.submit("a", "getBalance", [K("C")]), 3000, "the next call")).result?.value, 7); assert.equal(calls[2].host, "one.test", "the first node is not held back for its other calls");
  const m = mk((b, n) => (n === 1 ? text(result) : good(b))); after(() => m.g.close()); const v = await within(m.g.submit("a", "getMultipleAccounts", [[K("A"), K("B")], O]), 5500, name); assert.equal(v.result?.value?.length, 2);
  const s = mk((b, n) => (n === 1 ? text(result) : text({ context: { slot: 9 }, value: acc(3) })), { batchMs: 0 }); after(() => s.g.close()); if (name !== "one account too few" && name !== "value null") assert.equal((await within(s.g.submit("a", "getAccountInfo", [K("A"), O]), 5500, name)).result?.value?.lamports, 3, "asked for alone");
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
