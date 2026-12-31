// How long a list or a question waits for the free node, and what answers then. GW_FILE = which gateway.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { chain, name, PROG } from "./fake-chain.mjs";
const alive = setInterval(() => {}, 1000); after(() => clearInterval(alive));
const { makeGateway } = await import(process.env.GW_FILE ?? "./gateway.mjs");

const PAID = "http://paid/;rate=50;notmethods=getProgramAccounts", FREE = "http://free/;rate=20";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const say = (v) => ({ status: 200, text: JSON.stringify({ jsonrpc: "2.0", id: 1, ...v }) });
const Q = [PROG, { encoding: "base64", commitment: "confirmed", withContext: true }];
const N = (r) => { assert.ok(r.result, JSON.stringify(r)); return (r.result.value ?? r.result).length; };
const timed = async (p, ms = 9000) => { const t0 = Date.now(); const r = await Promise.race([p, sleep(ms).then(() => ({ error: `nothing after ${ms} ms` }))]); return { r, ms: Date.now() - t0 }; };

/** a paid node whose lists can leave accounts out, a free node: free.mode = "ok" | "429" | "silent" | ms until it answers */
function two(n = 5, o = {}) {
  const c = chain(); for (let i = 0; i < n; i++) c.put(name(i), Buffer.alloc(8, i));
  const free = { mode: "ok", asked: 0, seen: [] }, clock = { skew: 0 };
  const g = makeGateway({ upstreams: [PAID, FREE], WebSocketImpl: null, deadlineMs: 8000, gpaRate: 20, burst: 20, maxInflight: 24, ttl: { getProgramAccounts: 0 }, log: () => {}, now: () => Date.now() + clock.skew,
    longListLabels: ["monitor", "other", "a", "b", "c", "d"], // these rows stand for the watch label
    ...o,
    gpaComplete: { retryMs: 1, ...(o.gpaComplete ?? {}) },
    request: async (url, body) => {
      const b = JSON.parse(body);
      if (b.method === "getMultipleAccounts") return say(c.single(b.params));
      if (url.startsWith("http://paid")) return say(c.paid(b.params));
      free.asked++; free.seen.push(b.params[1]?.dataSlice?.length ?? "whole");
      if (free.mode === "429") return { status: 429, text: "slow down" };
      if (free.mode === "silent") return new Promise(() => {});
      if (typeof free.mode === "number") await sleep(free.mode);
      return say(c.free(b.params));
    } });
  g.feat.gpaComplete = true;
  const list = (label = "monitor", params = Q) => g.submit(label, "getProgramAccounts", params);
  return { g, c, free, clock, list };
}

test("reference ten minutes old, free node refusing: the list is answered within about 3 s, with what the paid node left out read back", async () => {
  const x = two(); assert.equal(N((await timed(x.list())).r), 5);
  x.free.mode = "429"; x.clock.skew += 600_000; x.c.hide.add(name(2));
  const { r, ms } = await timed(x.list()); assert.equal(N(r), 5); assert.ok(ms < 4500, `${ms} ms`);
});

test("free node slow: the list waits about 3 s for it, and its later answer still renews the reference", async () => {
  const x = two(); await x.list();
  x.free.mode = 5000; x.clock.skew += 180_000;
  const { r, ms } = await timed(x.list()); assert.equal(N(r), 5); assert.ok(ms >= 2500 && ms < 4500, `${ms} ms`);
  await sleep(2600); assert.equal(x.g.stats().gpaComplete.refreshes, 1);
});

test("free node quick and the paid node a slot behind: its list is the answer, asked once, no paid list", async () => {
  const x = two(); await x.list(); x.c.tick(); x.c.lag.paid = 1; x.clock.skew += 180_000;
  const paid = x.c.calls.paid, asked = x.free.asked, { r } = await timed(x.list()); assert.equal(N(r), 5);
  assert.deepEqual([x.free.asked - asked, x.c.calls.paid - paid, r.result.context.slot], [1, 0, x.c.slot]);
});

test("the figures tell a list with a reference from one only asked for", async () => {
  const x = two(5, { deadlineMs: 500 }); x.free.mode = "429"; await timed(x.list());
  const s = x.g.stats().gpaComplete; assert.deepEqual([s.keys, s.referenced], [1, 0]);
  x.free.mode = "ok"; await sleep(2500); await timed(x.list()); assert.equal(x.g.stats().gpaComplete.referenced, 1);
});

test("free node paused for longer than the wait: the list does not wait for it", async () => {
  const x = two(5, { gpaComplete: { refWaitMs: 400 } }); await x.list();
  x.free.mode = "429"; x.clock.skew += 180_000; await timed(x.list()); // refused: the free node is paused for 1.1 s or more
  const { r, ms } = await timed(x.list("other", [PROG, { encoding: "base64", commitment: "confirmed" }])); assert.equal(N(r), 5); assert.ok(ms < 300, `${ms} ms`);
});

test("many ask for one list with an old reference: the free node is asked once", async () => {
  const x = two(5, { gpaComplete: { refWaitMs: 200 } }); await x.list();
  x.free.mode = 1000; x.clock.skew += 180_000; const before = x.free.asked;
  const rs = await Promise.all(["a", "b", "c", "d"].map((l, i) => x.list(l, i % 2 ? Q : [PROG, { encoding: "base64", commitment: "confirmed" }])));
  for (const r of rs) assert.equal(N(r), 5);
  await sleep(1100); assert.equal(x.free.asked - before, 1);
});

test("reference 29 minutes old is still answered; older than half an hour: no list is taken from the paid node alone", async () => {
  const x = two(5, { deadlineMs: 800, gpaComplete: { refWaitMs: 100 } }); await x.list();
  x.free.mode = "429"; x.clock.skew += 1_740_000; assert.equal(N((await timed(x.list())).r), 5);
  x.clock.skew += 120_000; const paid = x.c.calls.paid;
  const { r } = await timed(x.list()); assert.ok(r.error, JSON.stringify(r)); assert.equal(x.c.calls.paid, paid);
});

test("a list never seen from the free node is not taken from the paid node", async () => {
  const x = two(5, { deadlineMs: 800 }); x.free.mode = "429";
  const { r } = await timed(x.list()); assert.ok(r.error, JSON.stringify(r)); assert.equal(x.c.calls.paid, 0);
});

test("past five minutes each list counts against a ceiling a day; over it, as before; the next day it counts from nothing", async () => {
  const x = two(5, { deadlineMs: 800, gpaComplete: { staleCreditsADay: 25, refWaitMs: 100 } }); await x.list();
  x.free.mode = "429"; x.clock.skew += 600_000;
  assert.equal(N((await timed(x.list())).r), 5); assert.equal(N((await timed(x.list())).r), 5);
  const paid = x.c.calls.paid; assert.ok((await timed(x.list())).r.error); assert.equal(x.c.calls.paid, paid);
  const s = x.g.stats().gpaComplete; assert.deepEqual([s.staleLists, s.staleCredits, s.staleRefused], [2, 20, 1]);
  x.free.mode = "ok"; x.clock.skew += 86_400_000; await sleep(2500); assert.equal(N((await timed(x.list())).r), 5);
  x.free.mode = "429"; x.clock.skew += 600_000; assert.equal(N((await timed(x.list())).r), 5);
});

test("under five minutes the ceiling changes nothing", async () => {
  const x = two(5, { gpaComplete: { staleCreditsADay: 0, refWaitMs: 100 } }); await x.list();
  x.free.mode = "429"; x.clock.skew += 180_000; assert.equal(N((await timed(x.list())).r), 5);
});

test("as shipped: slowed to three quarters for five minutes, 3 s for the free node, 300,000 credits a day", async () => {
  const x = two(); await x.list();
  assert.deepEqual([x.g.cfg.slowMs, x.g.cfg.slowFactor, x.g.cfg.freeWaitMs], [300_000, 0.75, 3_000]);
  x.free.mode = "429"; x.clock.skew += 600_000; assert.equal(N((await timed(x.list())).r), 5); assert.equal(x.g.stats().gpaComplete.staleCredits, 10);
  const { makeGpaComplete } = await import(new URL("gpa-complete.mjs", new URL(process.env.GW_FILE ?? "./gateway.mjs", import.meta.url)));
  const c = makeGpaComplete({}).cfg; assert.deepEqual([c.refWaitMs, c.hardMs, c.staleMs, c.staleCreditsADay], [3_000, 300_000, 1_800_000, 300_000]);
});

test("every label in use keeps the five-minute rule; only the watch label gets half an hour", async () => {
  const x = two(5, { deadlineMs: 700, longListLabels: undefined, gpaComplete: { refWaitMs: 100 } }); await x.list("keeper"); // monitor too keeps five minutes: upgrade scripts read through it
  x.free.mode = "429"; x.clock.skew += 180_000; assert.equal(N((await timed(x.list("keeper"))).r), 5);
  x.clock.skew += 420_000; const paid = x.c.calls.paid;
  for (const l of ["keeper", "relay", "wishes", "pusher", "orders", "monitor", "livetest"]) assert.ok((await timed(x.list(l))).r.error, l);
  assert.equal(x.c.calls.paid, paid); assert.equal(N((await timed(x.list("watch"))).r), 5);
});

test("what the watching label was given is not handed to a keeper, from the 20 s store or in flight", async () => {
  const x = two(5, { deadlineMs: 700, ttl: {}, gpaComplete: { refWaitMs: 100 } }); await x.list("monitor");
  x.free.mode = "429"; x.clock.skew += 600_000;
  const [m, k] = await Promise.all([timed(x.list("monitor")), timed(x.list("keeper"))]); assert.equal(N(m.r), 5); assert.ok(k.r.error, "in flight: " + JSON.stringify(k.r));
  assert.ok((await timed(x.list("keeper"))).r.error, "stored"); const paid = x.c.calls.paid;
  assert.equal(N((await timed(x.list("monitor"))).r), 5); assert.equal(x.c.calls.paid, paid, "the watching label still has its own store");
  await x.g.submit("monitor", "sendTransaction", ["t"]); x.c.tick(); await timed(x.list("monitor")); assert.ok(x.c.calls.paid > paid, "a send empties that store too");
});

test("what the watching label was given is not handed to a keeper through the many-markets list", async () => {
  const x = two(0, { deadlineMs: 700, gpaSupersetMs: 100, gpaComplete: { refWaitMs: 100 } });
  for (let i = 0; i < 6; i++) x.c.put(name(i), Buffer.from([(i % 3) + 1, 7, 7, 7]));
  const q = (l, b) => x.list(l, [PROG, { encoding: "base64", commitment: "confirmed", filters: [{ dataSize: 4 }, { memcmp: { offset: 0, bytes: b } }] }]);
  for (const b of ["2", "3", "4", "2"]) await q("monitor", b);
  x.free.mode = "429"; x.clock.skew += 600_000;
  assert.equal(N((await timed(q("monitor", "2"))).r), 2);
  const k = await timed(q("keeper", "2")); assert.ok(k.r.error, JSON.stringify(k.r));
});

test("a list on an old reference is counted in /stats and logged, at most one line a minute", async () => {
  const lines = []; const x = two(5, { log: (l) => lines.push(l), gpaComplete: { refWaitMs: 100 } }); await x.list();
  const said = () => lines.filter((l) => l.startsWith("LIST ON AN OLD REFERENCE")).length;
  await x.list(); assert.deepEqual([x.g.stats().gpaComplete.oldRef.lists, said()], [0, 0]);
  x.free.mode = "429"; x.clock.skew += 180_000; await x.list(); await x.list(); await x.list("other");
  const o = x.g.stats().gpaComplete.oldRef; assert.deepEqual([o.lists, o.byLabel, o.lastLabel, o.lastAgeS >= 180, said()], [3, { monitor: 2, other: 1 }, "other", true, 2]); // at once, and again for a label not yet named
  assert.match(lines.filter((l) => l.startsWith("LIST ON")).at(-1), /: monitor 1, other 1 since the last such line/);
  await x.list("other"); assert.equal(said(), 2);
  x.clock.skew += 61_000; await x.list(); assert.equal(said(), 3); assert.match(lines.filter((l) => l.startsWith("LIST ON")).at(-1), /: other 1, monitor 1 since the last such line/);
});

test("the labels with the long limit can be set from the environment", () => {
  const of = () => makeGateway({ request: async () => say({ result: 1 }), log: () => {} }).cfg.longListLabels;
  assert.deepEqual(of(), ["watch"]);
  process.env.GW_LONG_LIST_LABELS = "monitor, obs"; try { assert.deepEqual(of(), ["monitor", "obs"]); } finally { delete process.env.GW_LONG_LIST_LABELS; }
});

test("the one question for a waiting list goes ahead of a watcher's lists in the free node's queue", async () => {
  const x = two(5, { gpaRate: 0.4 }); await x.list("keeper");
  x.clock.skew += 180_000;
  const others = [1, 2, 3].map((n) => x.list("monitor", [PROG, { encoding: "base64", commitment: "confirmed", dataSlice: { offset: 0, length: n } }]));
  await sleep(100); const k = x.list("keeper"); await sleep(2700);
  assert.equal(x.free.seen[2], "whole", x.free.seen.join()); await Promise.all([k, ...others]);
});

test("free node refusing and the paid list failing too: the list gives up after about 13 s, not the whole deadline", async () => {
  const x = two(5, { deadlineMs: 30_000 }); await x.list("keeper");
  x.free.mode = "429"; x.clock.skew += 180_000; x.c.down.paid = true;
  const { r, ms } = await timed(x.list("keeper"), 25_000); assert.ok(r.error, JSON.stringify(r)); assert.ok(ms < 17_000, `${ms} ms`);
});

test("a send on a slow free node is not sent a second time", async () => {
  let keyedSends = 0;
  const g = withKeyed("rate=1", { sendFailover: true }, async (u, body) => { const send = JSON.parse(body).method === "sendTransaction"; if (u.includes("keyed")) { if (send) keyedSends++; return say({ result: "keyed" }); } await sleep(4000); return say({ result: "free" }); });
  const a = g.submit("orders", "getBalance", ["one"]); await sleep(100); // the keyed node's one call is taken: the send goes to the free node
  const { r } = await timed(g.submit("orders", "sendTransaction", ["tx"]));
  await a; assert.deepEqual([r.result, keyedSends], ["free", 0], JSON.stringify(r));
});

test("the keyed node fails a question once and the free node refuses: the keyed node is asked again, long before the deadline", async () => {
  let keyed = 0;
  const g = withKeyed("rate=60", { upstreams: ["http://free/;rate=1.9"], deadlineMs: 20_000, burstCap: 3 }, async (u) => (!u.includes("keyed") ? { status: 429, text: "slow down" } : ++keyed === 1 ? { status: 503, text: "x" } : say({ result: "keyed" })));
  const { r, ms } = await timed(g.submit("keeper", "getBalance", ["a"]), 15_000); assert.equal(r.result, "keyed", JSON.stringify(r)); assert.ok(ms < 11_000, `${ms} ms`); assert.equal(keyed, 2);
});

test("the free node is silent, then the keyed node fails once: the keyed node is asked again", async () => {
  let keyed = 0;
  const g = withKeyed("rate=1", { deadlineMs: 20_000 }, async (u) => (!u.includes("keyed") ? new Promise(() => {}) : ++keyed === 2 ? { status: 503, text: "x" } : say({ result: "keyed" })));
  const a = g.submit("bot", "getBalance", ["one"]), { r, ms } = await timed(g.submit("bot", "getBalance", ["two"]), 15_000);
  await a; assert.equal(r.result, "keyed", JSON.stringify(r)); assert.ok(ms < 12_000, `${ms} ms`);
});

test("the ceiling can be set from the environment", () => {
  process.env.GW_STALE_CREDITS_A_DAY = "1234";
  try { assert.deepEqual(makeGateway({ request: async () => say({ result: 1 }), log: () => {} }).cfg.gpaComplete, { staleCreditsADay: 1234 }); } finally { delete process.env.GW_STALE_CREDITS_A_DAY; }
});

const questions = async (g, tag, n = 4) => { const t0 = Date.now(); await Promise.all(Array.from({ length: n }, (_, i) => g.submit("bot", "getBalance", [tag + i]))); return Date.now() - t0; };

test("after a refusal the free node is asked at a smaller rate for some minutes, then at its full rate again", async () => {
  let n = 0; const clock = { skew: 0 };
  const g = makeGateway({ upstreams: ["http://free/;rate=10"], methodRate: 100, maxInflight: 24, slowFactor: 0.2, log: () => {}, now: () => Date.now() + clock.skew, request: async () => (++n === 1 ? { status: 429, text: "slow down" } : say({ result: 1 })) });
  await g.submit("bot", "getBalance", ["first"]);
  const slow = await questions(g, "a"); assert.ok(slow >= 1200, `${slow} ms for 4 questions at 2 a second`);
  clock.skew += 301_000; await sleep(200); const full = await questions(g, "b"); assert.ok(full < 900, `${full} ms for 4 questions at 10 a second`);
});

const withKeyed = (extra, o, handler) => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "gw-")), "up"); fs.writeFileSync(f, `http://keyed/;${extra}\n`);
  return makeGateway({ upstreams: ["http://free/;rate=20"], upstreamFile: f, keyedFirst: true, burstCap: 1, methodRate: 100, maxInflight: 24, WebSocketImpl: null, log: () => {}, request: handler, ...o });
};

test("a refusal from a keyed node does not slow it for minutes", async () => {
  let n = 0; const g = withKeyed("rate=10", { slowFactor: 0.2 }, async (u) => (u.includes("keyed") && ++n === 1 ? { status: 429, text: "slow down" } : say({ result: 1 })));
  await g.submit("bot", "getBalance", ["first"]); await sleep(2100);
  const ms = await questions(g, "k"); assert.ok(ms < 900, `${ms} ms`);
});

test("a question on the silent free node goes to the keyed node after about 3 s", async () => {
  const g = withKeyed("rate=5", {}, async (u) => (u.includes("keyed") ? say({ result: "keyed" }) : new Promise(() => {})));
  const a = g.submit("bot", "getBalance", ["one"]), { r, ms } = await timed(g.submit("bot", "getBalance", ["two"]));
  assert.equal((await a).result, "keyed"); assert.equal(r.result, "keyed", JSON.stringify(r)); assert.ok(ms >= 2500 && ms < 4500, `${ms} ms`);
});

test("a question only the free node can take keeps its full wait", async () => {
  const g = withKeyed("rate=5;methods=getSlot", {}, async (u) => { if (!u.includes("keyed")) await sleep(3600); return say({ result: u.includes("keyed") ? "keyed" : "free" }); });
  const { r } = await timed(g.submit("bot", "getBalance", ["only"])); assert.equal(r.result, "free", JSON.stringify(r));
});
