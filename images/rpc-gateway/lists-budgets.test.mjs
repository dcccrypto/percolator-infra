import { test } from "node:test";
import assert from "node:assert/strict";
import { makeGateway } from "./gateway.mjs";

const ok = (result) => ({ status: 200, text: JSON.stringify({ jsonrpc: "2.0", id: 1, result }) });
const mk = (handler, o = {}) => { const calls = []; const g = makeGateway({ rate: 50, burst: 50, methodRate: 50, log: () => {}, request: async (url, body) => { const b = JSON.parse(body); calls.push({ url, ...b }); return handler(url, b, calls.length); }, ...o }); return { g, calls }; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test("identical in-flight reads are coalesced into ONE upstream call, and a short TTL serves the next ones", async () => {
  const { g, calls } = mk(async () => { await sleep(30); return ok({ v: 1 }); });
  const rs = await Promise.all(Array.from({ length: 10 }, () => g.submit("keeper", "getBalance", ["A", { commitment: "confirmed" }])));
  assert.equal(calls.length, 1); assert.ok(rs.every((r) => r.result.v === 1));
  await g.submit("keeper", "getBalance", ["A", { commitment: "confirmed" }]);
  assert.equal(calls.length, 1, "TTL hit");
  await sleep(700); await g.submit("keeper", "getBalance", ["A", { commitment: "confirmed" }]);
  assert.equal(calls.length, 2, "TTL expired");
  const s = g.stats(); assert.equal(s.coalesced, 9); assert.ok(s.cacheHits >= 1);
});

test("sendTransaction is never cached or coalesced and clears the account caches (read-after-write)", async () => {
  const { g, calls } = mk(async (_u, b) => ok(b.method === "sendTransaction" ? "sig" : { v: calls.length }));
  await g.submit("keeper", "getBalance", ["A"]); await g.submit("keeper", "getBalance", ["A"]); assert.equal(calls.length, 1);
  await g.submit("keeper", "sendTransaction", ["tx"]); await g.submit("keeper", "sendTransaction", ["tx"]);
  assert.equal(calls.filter((c) => c.method === "sendTransaction").length, 2);
  await g.submit("keeper", "getBalance", ["A"]); assert.equal(calls.filter((c) => c.method === "getBalance").length, 2, "cache cleared by the send");
});

test("the budget caps the upstream rate: 30 distinct calls at 20 req/s take about 1+ s, never a burst above the bucket", async () => {
  const stamps = []; const { g } = mk(async () => { stamps.push(Date.now()); return ok(1); }, { rate: 20, burst: 5, methodRate: 100 });
  const t0 = Date.now(); await Promise.all(Array.from({ length: 30 }, (_, i) => g.submit("bot", "getBalance", ["X" + i])));
  assert.ok(Date.now() - t0 >= 1000, `took ${Date.now() - t0} ms`);
  const w = stamps.filter((t) => t - stamps[0] < 250).length; assert.ok(w <= 12, `${w} calls in the first 250 ms`);
});

test("per-method cap: one method cannot take more than methodRate", async () => {
  const stamps = []; const { g } = mk(async () => { stamps.push(Date.now()); return ok(1); }, { rate: 100, burst: 100, methodRate: 10 });
  const t0 = Date.now(); await Promise.all(Array.from({ length: 24 }, (_, i) => g.submit("bot", "getBalance", ["Y" + i])));
  assert.ok(Date.now() - t0 >= 800, `took ${Date.now() - t0} ms`);
});

test("a 429 pauses ALL clients together and the request is retried: the client never sees the 429", async () => {
  let n = 0; const { g, calls } = mk(async () => (++n === 1 ? { status: 429, text: '{"error":{"message":"Connection rate limits exceeded"}}' } : ok("fine")));
  const t0 = Date.now(); const [a, b] = await Promise.all([g.submit("pusher", "getSlot", []), g.submit("indexer", "getBlockHeight", [])]);
  assert.equal(a.result, "fine"); assert.equal(b.result, "fine"); assert.ok(Date.now() - t0 >= 1000, "everyone waited out the shared back-off");
  assert.equal(g.stats().upstream429, 1); assert.ok(calls.length >= 3);
});

test("'max usage reached' marks that upstream down and the next one is used", async () => {
  const { g, calls } = mk(async (u) => (u.includes("keyed") ? { status: 429, text: "max usage reached" } : ok("pub")), { upstreams: ["https://keyed.example", "https://pub.example"] });
  const r = await g.submit("keeper", "getSlot", []); assert.equal(r.result, "pub");
  await g.submit("keeper", "getBlockHeight", []); assert.equal(calls.filter((c) => c.url.includes("keyed")).length, 1, "the keyed upstream is not asked again for 5 min");
  assert.equal(g.stats().upstreams[0].down, true);
});

test("priority: a queued sendTransaction goes before queued reads of lower labels", async () => {
  const order = []; const { g } = mk(async (_u, b) => { order.push(b.method); await sleep(5); return ok(1); }, { rate: 5, burst: 1, methodRate: 100, maxInflight: 1 });
  const ps = [g.submit("bot", "getBalance", ["a"]), g.submit("bot", "getBalance", ["b"]), g.submit("bot", "getBalance", ["c"])];
  await sleep(10); ps.push(g.submit("keeper", "sendTransaction", ["t"]));
  await Promise.all(ps); assert.ok(order.indexOf("sendTransaction") <= 2, order.join());
});

test("queue wait beyond the deadline answers a JSON-RPC error (not an HTTP 429), so clients do not retry-storm", async () => {
  const { g } = mk(async () => ok(1), { rate: 0.2, burst: 1, methodRate: 100, deadlineMs: 300 });
  await g.submit("bot", "getBalance", ["a"]); const r = await g.submit("bot", "getBalance", ["b"]);
  assert.equal(r.error.code, -32005); assert.equal(g.stats().expired, 1);
});

test("batch requests are answered in order with the client's ids, through the budget", async () => {
  const { g } = mk(async (_u, b) => ok(b.method));
  const out = await g.handle("monitor", [{ jsonrpc: "2.0", id: 7, method: "getSlot" }, { jsonrpc: "2.0", id: 9, method: "getBlockHeight" }]);
  assert.deepEqual(out.map((o) => [o.id, o.result]), [[7, "getSlot"], [9, "getBlockHeight"]]);
});

test("a restricted secondary upstream serves ONLY its labels; a keeper read never comes from it and never shares its cache", async () => {
  const hosts = []; const { g } = mk(async (u) => { hosts.push(u); return ok(u.includes("second") ? "from-secondary" : "from-primary"); },
    { upstreams: ["https://primary.example;rate=0.0001", "https://second.example;rate=50;labels=monitor,indexer"], rate: 50, burst: 50, methodRate: 50 });
  // primary has ~no budget: the monitor read goes to the secondary; the keeper read must wait for the primary (and expire), never use the secondary
  const m = await g.submit("monitor", "getMultipleAccounts", [["A"]]); assert.equal(m.result, "from-secondary");
  const k = await g.submit("keeper", "getMultipleAccounts", [["A"]]);
  assert.equal(k.result, "from-primary", "own cache group, served by the primary");
  assert.deepEqual([...new Set(hosts)].sort(), ["https://primary.example;rate=0.0001".split(";")[0], "https://second.example"].sort());
  const s = g.stats(); assert.equal(s.upstreams[1].calls, 1);
});

test("sendTransaction is never sent to a secondary upstream", async () => {
  const hosts = []; const { g } = mk(async (u) => { hosts.push(u); return ok("sig"); }, { upstreams: ["https://primary.example;rate=50", "https://second.example;rate=50;labels=keeper"], rate: 50, burst: 50, methodRate: 50 });
  for (let i = 0; i < 6; i++) await g.submit("keeper", "sendTransaction", ["t" + i]);
  assert.ok(hosts.every((h) => h === "https://primary.example"), hosts.join());
});

test("per-upstream budgets add up: two upstreams at 10 req/s each carry 40 reads in about 2 s, not 4", async () => {
  const { g } = mk(async () => ok(1), { upstreams: ["https://a.example;rate=10", "https://b.example;rate=10;labels=bot"], rate: 10, burst: 3, methodRate: 100 });
  const t0 = Date.now(); await Promise.all(Array.from({ length: 40 }, (_, i) => g.submit("bot", "getBalance", ["Z" + i])));
  const dt = Date.now() - t0; assert.ok(dt < 3300 && dt > 1200, `took ${dt} ms`);
});

test("getAccountInfo calls within the batch window become ONE getMultipleAccounts upstream; each caller gets its own account back", async () => {
  const { g, calls } = mk(async (_u, b) => ok(b.method === "getMultipleAccounts" ? { context: { slot: 5 }, value: b.params[0].map((k) => ({ lamports: k.length })) } : null), { batchMs: 30 });
  const rs = await Promise.all(["A", "BB", "CCC", "A"].map((k) => g.submit("keeper", "getAccountInfo", [k, { encoding: "base64", commitment: "confirmed" }])));
  assert.equal(calls.length, 1); assert.equal(calls[0].method, "getMultipleAccounts"); assert.deepEqual(calls[0].params[0], ["A", "BB", "CCC"]);
  assert.deepEqual(rs.map((r) => r.result.value.lamports), [1, 2, 3, 1]); assert.equal(rs[0].result.context.slot, 5);
  const other = await g.submit("keeper", "getAccountInfo", ["Z", { encoding: "base64", dataSlice: { offset: 0, length: 8 } }]);
  assert.equal(calls.at(-1).params[1].dataSlice.length, 8, "different options never share a batch");
  assert.ok(other.result.value);
});

test("a missing account in a batch is null for that caller only; an upstream error reaches every caller", async () => {
  let fail = false; const { g } = mk(async (_u, b) => (fail ? { status: 200, text: JSON.stringify({ jsonrpc: "2.0", id: 1, error: { code: -32602, message: "bad" } }) } : ok({ context: { slot: 1 }, value: b.params[0].map((k) => (k === "gone" ? null : { lamports: 1 })) })), { batchMs: 20 });
  const [a, b] = await Promise.all([g.submit("keeper", "getAccountInfo", ["here"]), g.submit("keeper", "getAccountInfo", ["gone"])]);
  assert.ok(a.result.value); assert.equal(b.result.value, null);
  fail = true; await new Promise((r) => setTimeout(r, 700));
  const [c, d] = await Promise.all([g.submit("keeper", "getAccountInfo", ["x1"]), g.submit("keeper", "getAccountInfo", ["x2"])]);
  assert.equal(c.error.code, -32602); assert.equal(d.error.code, -32602);
});

test("getSignatureStatuses polls of the same signature inside 1.2 s are one upstream call", async () => {
  const { g, calls } = mk(async () => ok({ context: { slot: 1 }, value: [null] }));
  for (let i = 0; i < 3; i++) await g.submit("pusher", "getSignatureStatuses", [["sig1"]]);
  assert.equal(calls.length, 1);
});

test("an upstream that drops withContext on getProgramAccounts (bare array) is skipped for those calls: the client gets {context,value} from the next upstream", async () => {
  const hosts = []; const { g } = mk(async (u, b) => { hosts.push(u); if (b.method !== "getProgramAccounts") return ok(1); return ok(u.includes("second") ? [{ pubkey: "A" }] : { context: { slot: 7 }, value: [{ pubkey: "A" }] }); },
    { upstreams: ["https://primary.example;rate=50", "https://second.example;rate=50;labels=monitor"], rate: 50, burst: 50, methodRate: 50 });
  const r = await g.submit("monitor", "getProgramAccounts", ["P", { withContext: true, encoding: "base64" }]);
  assert.deepEqual(r.result, { context: { slot: 7 }, value: [{ pubkey: "A" }] });
  const before = hosts.filter((h) => h.includes("second")).length;
  await g.submit("monitor", "getProgramAccounts", ["P", { withContext: true, encoding: "base64", commitment: "confirmed" }]);
  assert.equal(hosts.filter((h) => h.includes("second")).length, before, "the secondary is not asked again for withContext gPA");
  const bare = await g.submit("monitor", "getProgramAccounts", ["P", { encoding: "base64" }]);
  assert.ok(bare.result, "a call without withContext may still use any upstream");
});

test("an upstream answer with neither result nor error is retried on the next upstream, never passed on as a success", async () => {
  const hosts = []; const { g } = mk(async (u) => { hosts.push(u); return u.includes("first") ? { status: 200, text: JSON.stringify({ jsonrpc: "2.0", id: 1 }) } : ok({ context: { slot: 3 }, value: [] }); },
    { upstreams: ["https://first.example;rate=50", "https://second.example;rate=50"], rate: 50, burst: 50, methodRate: 50 });
  const r = await g.submit("monitor", "getProgramAccounts", ["P", { withContext: true }]);
  assert.deepEqual(r.result, { context: { slot: 3 }, value: [] });
  assert.ok(hosts.includes("https://first.example") && hosts.includes("https://second.example"));
});
