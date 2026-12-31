import { after, test } from "node:test";
const alive = setInterval(() => {}, 1000); after(() => clearInterval(alive)); // the gateway's own timers do not keep a process alive (seen with the CI's node)
import assert from "node:assert/strict";
const { makeGateway } = await import(process.env.GW_FILE ?? "./gateway.mjs"); // GW_FILE = another gateway, to see which rows fail on it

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
  const hosts = []; const { g } = mk(async (u) => { hosts.push(u); return ok({ context: { slot: 1 }, value: [u.includes("second") ? "from-secondary" : "from-primary"] }); },
    { upstreams: ["https://primary.example;rate=0.0001", "https://second.example;rate=50;labels=monitor,indexer"], rate: 50, burst: 50, methodRate: 50 });
  // primary has ~no budget: the monitor read goes to the secondary; the keeper read must wait for the primary (and expire), never use the secondary
  const m = await g.submit("monitor", "getMultipleAccounts", [["A"]]); assert.equal(m.result.value[0], "from-secondary");
  const k = await g.submit("keeper", "getMultipleAccounts", [["A"]]);
  assert.equal(k.result.value[0], "from-primary", "own cache group, served by the primary");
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

test("u64 above 2^53 reaches the client digit for digit (plain result and the getAccountInfo -> getMultipleAccounts batch path)", async () => {
  const BIG = "18446744073709551615", LAM = "9007199254740993";
  const raw = (result) => ({ status: 200, text: `{"jsonrpc":"2.0","result":${result},"id":1}` });
  const { g } = mk(async (_u, b) => b.method === "getMultipleAccounts"
    ? raw(`{"context":{"slot":5},"value":[{"lamports":${LAM},"rentEpoch":${BIG},"owner":"O","data":["","base64"],"executable":false}]}`)
    : raw(`{"context":{"slot":5},"value":{"lamports":${LAM},"rentEpoch":${BIG}}}`));
  const one = await g.handle("keeper", { jsonrpc: "2.0", id: 1, method: "getBalance", params: ["A"] });
  const s1 = JSON.stringify(one); assert.ok(s1.includes(`"rentEpoch":${BIG}`) && s1.includes(`"lamports":${LAM}`), s1);
  const two = await g.handle("keeper", { jsonrpc: "2.0", id: 2, method: "getAccountInfo", params: ["Z", { encoding: "base64" }] });
  const s2 = JSON.stringify(two); assert.ok(s2.includes(`"rentEpoch":${BIG}`) && s2.includes(`"lamports":${LAM}`), s2);
  assert.ok(JSON.stringify({ x: JSON.parse('{"a":1.5,"b":42,"c":-7}', (k, v, c) => (typeof v === "number" && String(v) !== c.source ? JSON.rawJSON(c.source) : v)) }) === '{"x":{"a":1.5,"b":42,"c":-7}}', "ordinary numbers unchanged");
});

// ---- infra-harden-1224: per-consumer budgets (GW_LABEL_RATES)
test("label budget: a runaway consumer is held to its rate while another label is not slowed", async () => {
  const stamps = { greedy: [], other: [] };
  const { g } = mk(async (_u, b) => { stamps[b.params[0][0] === "g" ? "greedy" : "other"].push(Date.now()); return ok(1); }, { rate: 200, burst: 200, methodRate: 200, burstCap: 200, labelRates: "greedy=10" });
  const t0 = Date.now();
  const gp = Promise.all(Array.from({ length: 30 }, (_, i) => g.submit("greedy", "getBalance", ["g" + i])));
  const op = Promise.all(Array.from({ length: 30 }, (_, i) => g.submit("other", "getBalance", ["o" + i])));
  await op; const otherMs = Date.now() - t0; await gp; const greedyMs = Date.now() - t0;
  assert.ok(otherMs < 800, `other label took ${otherMs} ms: it must not wait for the greedy one`);
  assert.ok(greedyMs >= 1500, `greedy took ${greedyMs} ms: 30 calls at 10/s (burst 20) cannot be faster than about 1 s`);
  const s = g.stats(); assert.equal(s.labelBudget.greedy.rate, 10); assert.ok(s.labelBudget.greedy.throttled > 0); assert.equal(s.labelBudget.other, undefined);
});

test("label budget: unset means unlimited (the live behaviour is unchanged), and getGenesisHash/getSlot are never budgeted", async () => {
  const { g } = mk(async () => ok(1), { rate: 200, burst: 200, methodRate: 200, burstCap: 200 });
  const t0 = Date.now(); await Promise.all(Array.from({ length: 40 }, (_, i) => g.submit("keeper", "getBalance", ["u" + i]))); assert.ok(Date.now() - t0 < 800);
  const m = mk(async () => ok(1), { rate: 200, burst: 200, methodRate: 200, burstCap: 200, labelRates: "keeper=1" });
  const t1 = Date.now(); await Promise.all(Array.from({ length: 10 }, (_, i) => m.g.submit("keeper", "getSlot", []))); assert.ok(Date.now() - t1 < 800, "getSlot not budgeted");
});

test("notmethods=: an upstream with incomplete lists never gets getProgramAccounts, not even when the complete one is down; other reads still go there", async () => {
  const run = async (first) => { const { g, calls } = mk(async (u) => ok({ from: u }), { upstreams: [first, "http://free/;rate=20"], deadlineMs: 1500, WebSocketImpl: null });
    const l = await g.submit("keeper", "getProgramAccounts", ["P", { encoding: "base64" }]); await g.submit("keeper", "getBalance", ["A"]); return { l, calls }; };
  const { calls } = await run("http://paid/;rate=50;notmethods=getProgramAccounts");
  assert.ok(calls.filter((c) => c.method === "getProgramAccounts").every((c) => c.url.startsWith("http://free")) && calls.some((c) => c.method === "getProgramAccounts"));
  assert.ok(calls.find((c) => c.method === "getBalance").url.startsWith("http://paid"));
  const down = mk(async (u) => (u.startsWith("http://free") ? { status: 503, text: "x" } : ok([])), { upstreams: ["http://paid/;rate=50;notmethods=getProgramAccounts", "http://free/;rate=20"], deadlineMs: 1500, WebSocketImpl: null });
  const r = await down.g.submit("keeper", "getProgramAccounts", ["P", { encoding: "base64" }]);
  assert.ok(r.error, "an error, never a short list"); assert.ok(!down.calls.some((c) => c.url.startsWith("http://paid") && c.method === "getProgramAccounts"));
});

// ---- data-app-1224: complete lists from the paid node (feature gpaComplete, gpa-complete.mjs)
import { chain, name, PROG } from "./fake-chain.mjs";
const PAID = "http://paid/;rate=50;notmethods=getProgramAccounts", FREE = "http://free/;rate=20";
const two = (n, o = {}) => { const c = chain(); for (let i = 0; i < n; i++) c.put(name(i), Buffer.alloc(8, i % 200)); const { ups = [PAID, FREE], ...rest } = o;
  const x = mk(async (u, b) => { const v = b.method === "getProgramAccounts" ? (u.startsWith("http://paid") ? c.paid : c.free)(b.params) : b.method === "getMultipleAccounts" ? c.single(b.params) : { result: 1 }; return { status: 200, text: JSON.stringify({ jsonrpc: "2.0", id: 1, ...v }) }; },
    { upstreams: ups, WebSocketImpl: null, deadlineMs: 3000, gpaRate: 0.4, ttl: { getProgramAccounts: 0 }, gpaComplete: { retryMs: 1 }, ...rest }); x.g.feat.gpaComplete = true; return { c, ...x }; };
const Q = [PROG, { encoding: "base64", commitment: "confirmed", withContext: true }], N = (r) => { assert.ok(r.result, JSON.stringify(r)); return (r.result.value ?? r.result).length; };

test("gpaComplete: lists come from the paid node with what it left out put back, faster than the free node's 0.4/s; the client gets the usual answer", async () => {
  const { g, c, calls } = two(95); await g.submit("app", "getProgramAccounts", Q); for (const i of [3, 40, 41, 94]) c.hide.add(name(i));
  const t0 = Date.now(); for (let i = 0; i < 4; i++) { const r = await g.submit("app", "getProgramAccounts", Q); assert.equal(N(r), 95); assert.equal(r.result.context.slot, 1000); }
  assert.ok(Date.now() - t0 < 2500, `4 lists took ${Date.now() - t0} ms`); assert.equal(c.calls.free, 1); assert.equal(c.calls.paid, 4); assert.equal(calls.filter((x) => x.method === "getMultipleAccounts").every((x) => x.url.startsWith("http://paid")), true);
  const bare = await g.handle("app", { jsonrpc: "2.0", id: 5, method: "getProgramAccounts", params: [PROG, { encoding: "base64", commitment: "confirmed" }] }); assert.equal(bare.id, 5); assert.ok(Array.isArray(bare.result) && bare.result.length === 95); assert.equal(g.stats().gpaComplete.shortLists, 5);
});

test("gpaComplete: a closed account leaves the list; the paid list alone is never given out while the free node is down", async () => {
  const { g, c } = two(5); await g.submit("app", "getProgramAccounts", Q); c.tick(); c.accs.delete(name(1)); assert.equal(N(await g.submit("app", "getProgramAccounts", Q)), 4);
  const d = two(5); d.c.hide.add(name(1)); d.c.down.free = true; assert.ok((await d.g.submit("app", "getProgramAccounts", Q)).error); assert.equal(d.c.calls.paid, 0);
});

test("gpaComplete: a paid list that fails, hangs or is rate limited is asked for once more, then the free node answers; the paid node's other reads are not held back", async () => {
  for (const [what, bad] of [["socket", () => { throw new Error("socket"); }], ["503", () => ({ status: 503, text: "x" })], ["429", () => ({ status: 429, text: "slow down" })], ["empty", () => ({ status: 200, text: "{}" })], ["hangs", () => new Promise(() => {})]]) {
    const c = chain(); for (let i = 0; i < 5; i++) c.put(name(i), Buffer.alloc(8, i)); let paidLists = 0, failing = 1;
    const { g, calls } = mk(async (u, b) => { const paid = u.startsWith("http://paid"); if (b.method === "getProgramAccounts" && paid && ++paidLists && paidLists <= failing) return bad(); return { status: 200, text: JSON.stringify({ jsonrpc: "2.0", id: 1, ...(b.method === "getProgramAccounts" ? (paid ? c.paid : c.free)(b.params) : { result: 1 }) }) }; },
      { upstreams: [PAID, FREE], WebSocketImpl: null, deadlineMs: 3000, gpaRate: 20, gpaPaidRate: 50, ttl: { getProgramAccounts: 0 }, gpaComplete: { retryMs: 1, paidWaitMs: 150 } }); g.feat.gpaComplete = true;
    await g.submit("app", "getProgramAccounts", Q); assert.equal(N(await g.submit("app", "getProgramAccounts", Q)), 5, what); assert.deepEqual([paidLists, c.calls.free], [2, 1], `${what}: once more, and good`);
    paidLists = 0; failing = 9; assert.equal(N(await g.submit("app", "getProgramAccounts", Q)), 5, what); assert.deepEqual([paidLists, c.calls.free], [2, 2], `${what}: then the free node`);
    await g.submit("app", "getBalance", ["A"]); assert.ok(calls.at(-1).url.startsWith("http://paid"), `${what}: other reads stay on the paid node`); assert.equal(g.stats().upstreams[0].down || g.stats().upstreams[0].paused, false);
  }
});

test("gpaComplete off (the default), or no upstream marked notmethods=getProgramAccounts: as before; other encodings always go to the free node", async () => {
  assert.equal(makeGateway({ request: async () => ok(1), log: () => {} }).feat.gpaComplete, false);
  const a = two(3, { gpaRate: 20 }); a.g.feat.gpaComplete = false; a.c.hide.add(name(0)); for (let i = 0; i < 3; i++) assert.equal(N(await a.g.submit("app", "getProgramAccounts", Q)), 3); assert.deepEqual([a.c.calls.free, a.c.calls.paid], [3, 0]);
  const b = two(3, { ups: ["http://one/;rate=50"] }); assert.equal(N(await b.g.submit("app", "getProgramAccounts", Q)), 3); assert.equal(b.c.calls.single, 0);
  const d = two(3, { gpaRate: 20 }); for (let i = 0; i < 3; i++) await d.g.submit("app", "getProgramAccounts", [PROG, { encoding: "base64+zstd" }]); assert.deepEqual([d.c.calls.free, d.c.calls.paid], [3, 0]);
});

test("gpaComplete: the many-markets list (gpaSuperset) is repaired too, and u64 stay digit for digit", async () => {
  const { g, c } = two(0, { gpaSupersetMs: 0 }); for (let i = 0; i < 6; i++) c.put(name(i), Buffer.from([i % 3 + 1, 7, 7, 7])); const q = (b) => g.submit("keeper", "getProgramAccounts", [PROG, { encoding: "base64", commitment: "confirmed", filters: [{ dataSize: 4 }, { memcmp: { offset: 0, bytes: b } }] }]);
  await q("2"); await q("3"); await q("4"); for (let i = 0; i < 6; i++) c.hide.add(name(i)); assert.equal(N(await q("2")), 2); assert.ok(c.calls.paid >= 1);
  const BIG = "18446744073709551615", raw = (a) => `{"jsonrpc":"2.0","id":1,"result":{"context":{"slot":9},"value":[${a}]}}`, acc = `{"lamports":9007199254740993,"data":["AQ==","base64"],"owner":"${PROG}","executable":false,"rentEpoch":${BIG},"space":1}`;
  const m = mk(async (u, b) => ({ status: 200, text: b.method === "getMultipleAccounts" ? raw(acc) : raw(u.startsWith("http://paid") ? "" : `{"pubkey":"K","account":${acc}}`) }), { upstreams: [PAID, FREE], WebSocketImpl: null, ttl: { getProgramAccounts: 0 } }); m.g.feat.gpaComplete = true;
  const one = JSON.stringify((await m.g.submit("app", "getProgramAccounts", Q)).result), again = JSON.stringify((await m.g.submit("app", "getProgramAccounts", Q)).result); assert.equal(again, one); assert.ok(one.includes(BIG) && one.includes("9007199254740993")); assert.equal(m.calls.filter((x) => x.method === "getMultipleAccounts").length, 1);
});
