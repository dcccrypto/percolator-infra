// what a node or a caller sends that is not as it should be: never the process, never a slot for good, and nobody waits for a deadline because of it. GW_FILE = another gateway, to see which rows fail on it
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
for (const end of [true, false]) test(`an answer that is ${end ? "cut off" : "begun and then silent"} gives its place back, and the other node is asked`, async () => {
  const x = await node(2, end), y = await node(0, end), g = makeGateway({ upstreams: [x.url, y.url], rate: 50, burst: 50, methodRate: 50, maxInflight: 2, upstreamTimeoutMs: 300, deadlineMs: 15_000, log: () => {} }); after(() => g.close());
  const two = [g.submit("a", "getBalance", [K("A")]), g.submit("a", "getBalance", [K("B")])]; await sleep(900);
  assert.equal(g.stats().inflight, 0, "both places are free again");
  const r = await within(Promise.all([...two, g.submit("a", "getBalance", [K("C")])]), 13_000, "after two answers without an end"); assert.ok(r.every((v) => v.result), "all three are answered"); assert.equal(x.n(), end ? 3 : 2, "a node that cuts off is asked for the next call, one that falls silent is left alone for 5 s");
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

// one node only, or a second one that may not take the call: the same node once more, and then an error at once
const one = { upstreams: ["http://one.test"] }, notThis = { upstreams: ["http://one.test", "http://two.test;methods=sendTransaction"] };
for (const [name, result] of Object.entries(bad)) for (const [who, up] of [["one node", one], ["a second node for other calls only", notThis]]) test(`${who}, accounts, answer "${name}": right at the second try, and an error at once when it stays so`, async () => {
  for (const [m, p] of [["getMultipleAccounts", [[K("A"), K("B")], O]], ["getAccountInfo", [K("A"), O]]]) { const all = m === "getAccountInfo" && name === "one account too few" ? { context: { slot: 5 }, value: [] } : result, good = (b) => text({ context: { slot: 9 }, value: b.params[0].map((_, i) => acc(i + 1)) });
    const a = mk((b, n) => (n === 1 ? text(all) : good(b)), up); after(() => a.g.close()); const v = await within(a.g.submit("a", m, p), 1500, `${name} ${m}`); assert.ok(v.result?.value, JSON.stringify(v)); assert.equal(a.calls.length, 2);
    const z = mk(() => text(all), up); after(() => z.g.close()); assert.ok((await within(z.g.submit("a", m, p), 1500, `always ${name} ${m}`)).error); assert.equal(z.calls.length, 2); assert.equal(z.g.stats().inflight, 0); }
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
test("a node that answers no accounts for a while is left alone with them: the other one serves, its own other calls go on, one line in the log for each pause", async () => {
  const log = [], { g, calls } = mk((b) => (b.method === "getBalance" ? text(7) : b.host === "one.test" ? text({ context: { slot: 5 }, value: [] }) : text({ context: { slot: 9 }, value: b.params[0].map(() => acc(1)) })), { log: (l) => log.push(l), batchMs: 0 }); after(() => g.close());
  const v = []; for (let i = 0; i < 20; i++) { v.push(g.submit("a", "getMultipleAccounts", [[K(String.fromCharCode(65 + i))], O])); await sleep(100); } assert.ok((await within(Promise.all(v), 3000, "20 reads")).every((x) => x.result?.value.length === 1)); assert.equal((await g.submit("a", "getBalance", [K("a")])).result, 7);
  const n = calls.filter((c) => c.host === "one.test"); assert.ok(n.filter((c) => c.method !== "getBalance").length <= 5, `${n.length} calls to the odd node`); assert.equal(n.filter((c) => c.method === "getBalance").length, 1); assert.ok(log.length <= 2, log.join("\n"));
});
test("one thing in a batch that is no request gets its own error, the others their answers", async () => {
  const { g } = mk(() => text(7)); after(() => g.close()); const v = await within(g.handle("a", [null, { id: 1, method: "getBalance", params: [K("A")] }, 5, { id: 2 }]), 3000, "the batch"); assert.deepEqual(v.map((x) => x.result ?? x.error.code), [-32600, 7, -32600, -32600]); assert.deepEqual(v.map((x) => x.id), [null, 1, null, 2]);
});

// the second node fails, too, after the first one's odd answer: the first is asked once more, nobody waits for the deadline
const fails = { "429": () => ({ status: 429, text: "slow down" }), "500": () => ({ status: 500, text: "" }), "no result": () => ({ status: 200, text: "{}" }), "no connection": () => { throw new Error("refused"); }, "out of quota": () => ({ status: 429, text: "max usage reached" }) };
for (const [name, f] of Object.entries(fails)) test(`one odd answer, and the second node fails (${name}): the first node's next answer comes at once; when that is odd, too, an error within the 3 s`, async () => {
  for (const always of [false, true]) { let n = 0; const { g } = mk((b) => (b.host === "two.test" ? f() : ++n === 1 || always ? text(null) : text({ context: { slot: 9 }, value: b.params[0].map(() => acc(1)) })), { deadlineMs: 30_000 }); after(() => g.close());
    const v = await within(g.submit("a", "getMultipleAccounts", [[K("A")], O]), always ? 3500 : 1500, name); if (always) assert.ok(v.error); else assert.equal(v.result?.value?.[0].lamports, 1); assert.equal(g.stats().inflight, 0); assert.equal(g.stats().queue, 0); }
});
test("after an odd answer no node is free for a long time: an error after 3 s, not at the deadline, and the next read is a new one", async () => {
  let n = 0; const { g } = mk(() => (++n === 1 ? text(null) : { status: 429, text: "max usage reached" }), { deadlineMs: 30_000 }); after(() => g.close()); const at = Date.now(); assert.ok((await within(g.submit("a", "getMultipleAccounts", [[K("A")], O]), 6000, "no node free")).error); assert.ok(Date.now() - at < 5000);
});
test("one node gives odd answers for a while: when it is well its next read is answered at once, no pause holds it", async () => {
  let odd = true; const { g } = mk((b) => (odd ? text(null) : text({ context: { slot: 9 }, value: b.params[0].map(() => acc(1)) })), one); after(() => g.close()); for (const k of "ABCD") assert.ok((await within(g.submit("a", "getMultipleAccounts", [[K(k)], O]), 1500, k)).error);
  odd = false; assert.equal((await within(g.submit("a", "getMultipleAccounts", [[K("E")], O]), 1000, "the first good one")).result?.value.length, 1);
});
test("an address that is none in the settings: its calls fail, the process lives", async () => {
  const g = makeGateway({ upstreams: ["no address"], rate: 50, methodRate: 50, deadlineMs: 300, upstreamTotalMs: 200, log: () => {} }); after(() => g.close()); assert.ok((await within(g.submit("a", "getBalance", [K("A")]), 3000, "no address")).error); await sleep(400);
});
test("a 429 whose body is cut off is a 429: the node is left alone", async () => {
  let n = 0; const s = http.createServer((q, r) => { n++; q.resume(); r.writeHead(429, { "content-length": "1000" }); r.write("slow"); setTimeout(() => r.destroy(), 20); }); await new Promise((r) => s.listen(0, "127.0.0.1", r)); after(() => { s.closeAllConnections(); s.close(); });
  const g = makeGateway({ upstreams: [`http://127.0.0.1:${s.address().port}`], rate: 50, methodRate: 50, deadlineMs: 700, log: () => {} }); after(() => g.close()); assert.ok((await within(g.submit("a", "getBalance", [K("A")]), 4000, "a cut 429")).error); assert.equal(n, 1); assert.equal(g.stats().upstream429, 1);
});
