#!/usr/bin/env node
// rpc-gateway: ONE request budget for every devnet service on this Mac (soak-ops, 22 Dec 2026).
// Why: the free devnet RPC (api.devnet.solana.com and devnet.rpcpool.com are the SAME backend, 64.130.42.134) allows ~100 requests / 10 s per IP,
// ~40 / 10 s per method, a few dozen connections and a connection RATE; MEASURED 22 Dec 07:40Z from this Mac: 2 req/s over one keep-alive socket = 30/30 OK, 4 req/s = 37% OK, 6 req/s = 16% OK (every 429 also closes the socket -> a new connection per retry); every service on this Mac shares that one IP. This process is the only thing that talks to it:
//   * clients (keepers, pushers, indexer, monitor, bot) use http://127.0.0.1:PORT/<label>; the label is only for accounting and priority
//   * one small keep-alive pool upstream (no connection storms), total + per-method token buckets, priority queue (send > everything; pusher > keepers > monitor > bot: without a fresh price the keepers can do nothing)
//   * identical in-flight reads are coalesced; short TTL cache on reads that can be a little old (blockhash, slot, accounts, gPA); any sendTransaction clears account caches
//   * a 429 from upstream pauses EVERYONE (shared back-off with jitter) and the request is retried, the client never sees the 429 (no client retry storm)
//   * "max usage reached" (a spent keyed plan) marks that upstream down for 5 min; the next upstream is used
// GET /stats = measured calls/s per label and method, cache hits, upstream calls/s, 429s, sockets opened. GET /health.
import http from "node:http";
import https from "node:https";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { makeGpaComplete } from "./gpa-complete.mjs"; // data-app-1224: complete lists from the paid node (feature gpaComplete, off unless features.json says so)
// rpc-diet-1223 (23 Dec 2026): fewer upstream requests for the same answers. A websocket plane (ONE connection to the primary upstream, never to a keyed one) feeds
//   * getSlot("confirmed"/"finalized") from slotsUpdatesSubscribe / rootSubscribe (no HTTP call; the answer is never newer than what the node itself reported)
//   * getSignatureStatuses for signatures this gateway just forwarded in a sendTransaction: signatureSubscribe tells when it is confirmed, so the polls in between are answered
//     "not yet" locally (a transaction cannot be confirmed in the first ~450 ms) and the confirmed answer comes from the notification. Failed transactions, old signatures,
//     unknown signatures and anything while the websocket is down go upstream exactly as before.
// Every feature has a switch in features.json (next to this file, re-read every 5 s; no restart): {"ws":false} = the old behaviour for all of them.

const env = process.env, num = (n, d) => (env[n] !== undefined && env[n] !== "" ? Number(env[n]) : d);
// u64 values above 2^53 (rentEpoch 18446744073709551615, lamports, slots) must reach the client digit for digit: a plain JSON.parse + stringify turns them into 1.8446744073709552e19 (solana CLI fails on it; 22 Dec 10:14Z).
// The reviver sees the source text of every number: any number whose shortest JS rendering differs from its source is kept as raw JSON text.
const keepBigNumbers = (_k, v, ctx) => (typeof v === "number" && ctx?.source !== undefined && String(v) !== ctx.source ? JSON.rawJSON(ctx.source) : v);
// a table whose keys come from callers (labels, methods): without a prototype, or "constructor" would find (and overwrite) a part of the language
const names = (o) => Object.assign(Object.create(null), o);
// what getAccountInfo and getMultipleAccounts must answer; anything else is the node's fault and must not be read as "this account does not exist"
const ofAccounts = (q) => q.method === "getMultipleAccounts" || q.method === "getAccountInfo";
const accountsOk = (q, r) => typeof r?.context?.slot === "number" && (q.method === "getAccountInfo" ? r.value !== undefined : Array.isArray(r.value) && (!Array.isArray(q.params?.[0]) || r.value.length === q.params[0].length));
export function makeGateway(opts = {}) {
  const cfg = {
    port: opts.port ?? num("GW_PORT", 8798),
    // "url" or "url;rate=1.6;labels=a,b;methods=x,y" per upstream, '|'-separated. First = primary (keepers, pushers, sends). rate = sustained req/s of that upstream's OWN limiter
    // (api.devnet.solana.com and devnet.rpcpool.com are ONE backend: list only one of them). labels / methods restrict what may be sent there (a lagging node must never serve a keeper).
    upstreams: opts.upstreams ?? (env.GW_UPSTREAMS ?? "https://api.devnet.solana.com").split("|").map((s) => s.trim()).filter(Boolean),
    keyedFirst: opts.keyedFirst ?? env.GW_KEYED_FIRST === "1",
    sendFailover: opts.sendFailover ?? env.GW_SEND_FAILOVER === "1", // sendTransaction may also go to any other upstream that is not restricted by methods= (same bytes: idempotent)
    wsUrlFile: opts.wsUrlFile ?? env.GW_WS_URL_FILE,                 // wss URL of the PRIMARY upstream when that one is keyed (first line; never logged)
    upstreamFile: opts.upstreamFile ?? env.GW_UPSTREAM_FILE, // optional file with more (keyed) upstreams, comma separated, appended LAST; never logged
    rate: opts.rate ?? num("GW_RATE", 1.6),                       // sustained upstream requests / s, all methods
    burst: opts.burst ?? num("GW_BURST", 3),
    methodRate: opts.methodRate ?? num("GW_METHOD_RATE", 1.2),  // sustained / s for one method
    maxInflight: opts.maxInflight ?? num("GW_INFLIGHT", 4),
    maxSockets: opts.maxSockets ?? num("GW_SOCKETS", 3),
    deadlineMs: opts.deadlineMs ?? num("GW_DEADLINE_MS", 40_000),
    awayMs: opts.awayMs ?? num("GW_AWAY_MS", 15_000), awayMaxMs: opts.awayMaxMs ?? num("GW_AWAY_MAX_MS", 60_000), awayAfter: opts.awayAfter ?? 3, // a method that a node fails on while another node answers it: see "a node that fails on one method"
    againMs: opts.againMs ?? 500, // no node is left that could be asked now: asked again after so long, then twice as long, to 4 s
    upstreamTimeoutMs: opts.upstreamTimeoutMs ?? num("GW_UPSTREAM_TIMEOUT_MS", 12_000), // this long without a byte
    upstreamTotalMs: opts.upstreamTotalMs ?? num("GW_UPSTREAM_TOTAL_MS", 60_000), // one call as a whole, also when its answer drips
    ttl: { getLatestBlockhash: 1500, getSlot: 1000, getSignatureStatuses: 1200, getBlockHeight: 800, getGenesisHash: 3_600_000, getVersion: 3_600_000, getBlockTime: 600_000, getMinimumBalanceForRentExemption: 600_000, getEpochInfo: 5000,
      getAccountInfo: 600, getMultipleAccounts: 600, getBalance: 600, getTokenAccountBalance: 1000, getProgramAccounts: 20_000, getRecentPrioritizationFees: 5000, getRecentPerformanceSamples: 30_000, getFeeForMessage: 5000,
      ...(env.GW_GPA_TTL_MS ? { getProgramAccounts: num("GW_GPA_TTL_MS", 20_000) } : {}), ...(opts.ttl ?? {}) },
    // infra-harden-1224: per-consumer budgets. GW_LABEL_RATES="keeper=20,relay=8,indexer=6" = most upstream calls a second that label may use (unset label = unlimited, as before). A label over its budget waits in the queue (and expires at the deadline) while the others go on; with a paid key this protects the monthly credit allowance from a runaway consumer.
    labelRate: names(Object.fromEntries(String(opts.labelRates ?? env.GW_LABEL_RATES ?? "").split(",").map((x) => x.trim().split("=")).filter((x) => x.length === 2 && Number(x[1]) > 0).map(([k, v]) => [k, Number(v)]))),
    labelPrio: names({ orders: 0, keeper: 1, rc: 1, relay: 1, pusher: 0, pusherb: 2, monitor: 2, indexer: 1, sampler: 3, bot: 4, ...(opts.labelPrio ?? {}) }),
    burstCap: opts.burstCap ?? num("GW_BURST_CAP", 3),            // token-bucket burst; 3 suits the free endpoint, raise it with a paid plan
    methodRateOverride: names({ getProgramAccounts: opts.gpaRate ?? num("GW_GPA_RATE", 0.3), ...(opts.methodRateOverride ?? {}) }),
    gpaPaidRate: opts.gpaPaidRate ?? num("GW_GPA_PAID_RATE", 3), // lists / s asked of the upstream marked notmethods=getProgramAccounts (its lists can be short), only with the feature gpaComplete
    gpaComplete: opts.gpaComplete ?? {}, // times and caps of gpa-complete.mjs (tests)
    now: opts.now ?? Date.now, log: opts.log ?? ((l) => console.log(`${new Date().toISOString()} ${l}`)),
    batchMs: opts.batchMs ?? num("GW_BATCH_MS", 40),
    request: opts.request, // test seam: async (upstreamUrl, bodyString) => { status, text }
    WebSocketImpl: opts.WebSocketImpl ?? (env.GW_WS === "0" ? null : (globalThis.WebSocket ?? null)), // test seam: a WebSocket-like class (null = no websocket plane)
    featuresFile: opts.featuresFile ?? env.GW_FEATURES_FILE ?? path.join(path.dirname(fileURLToPath(import.meta.url)), "features.json"),
    sigAuditEvery: opts.sigAuditEvery ?? 5, sigAuditDelayMs: opts.sigAuditDelayMs ?? 1200,
    sigHoldMs: opts.sigHoldMs ?? 450,        // a signature this gateway just forwarded cannot be confirmed earlier than this
    sigWsWaitMs: opts.sigWsWaitMs ?? 3000,   // with the websocket up: "not yet" is answered locally for at most this long after the send, then polls go upstream again
    sigLocalMs: opts.sigLocalMs ?? 3000,     // a confirmed (not finalized) answer built from the notification is served for at most this long, then upstream answers (finalized)
    gpaSupersetMs: opts.gpaSupersetMs ?? 20_000, // one upstream getProgramAccounts(program, dataSize) serves every per-market memcmp variant of it for this long
    acctAdmitReads: opts.acctAdmitReads ?? 3, acctAdmitWindowMs: opts.acctAdmitWindowMs ?? 120_000, acctEvictIdleMs: opts.acctEvictIdleMs ?? 30_000, clockWaitMs: opts.clockWaitMs ?? 400,
    acctMax: opts.acctMax ?? num("GW_ACCT_MAX", 200), // most accounts kept subscribed (the free endpoint allows 250 subscriptions per connection in total)
    acctVerifyMs: opts.acctVerifyMs ?? 30_000, // a cached account is served only if a real HTTP read confirmed it this recently (a lost subscription can never freeze a value for longer)
    acctIdleMs: opts.acctIdleMs ?? 180_000,  // an account nobody read for this long is unsubscribed
    wsStaleMs: opts.wsStaleMs ?? 1500,       // no confirmed-slot notification for this long = the websocket plane is not trusted
  };
  const mkUp = (spec, keyed = false) => {
    const [url, ...kv] = spec.split(";").map((x) => x.trim()), o = Object.fromEntries(kv.map((x) => x.split("=")).filter((x) => x.length === 2));
    const rate = Number(o.rate ?? cfg.rate);
    return { url, keyed, rate, burst: Math.max(1, Math.min(cfg.burstCap, rate * 2)), n: Math.max(1, Math.min(cfg.burstCap, rate)), last: cfg.now(), perM: new Map(), pauseUntil: 0, backoffMs: 0, downUntil: 0, odd: 0, why: "",
      labels: o.labels ? new Set(o.labels.split(",")) : null, methods: o.methods ? new Set(o.methods.split(",")) : null, not: new Set(o.notmethods ? o.notmethods.split("+") : []), // "notmethods=a+b": never sent there. Helius devnet, 25 Dec 04:50Z: 4 of 95 accounts missing in 10 of 25 getProgramAccounts answers, no error
      calls: 0, n429: 0, nErr: 0, away: new Map(), quiet: 0 };
  };
  let ups = cfg.upstreams.map((u) => mkUp(u));
  // keyed (paid) upstreams from the file, never logged. One per line or comma separated; a line may carry its own options: "url;rate=150;methods=..;labels=.." (default rate=1).
  // keyedFirst (GW_KEYED_FIRST=1): they come BEFORE the free upstream (= primary: keepers, pushers, sends); the free one then only serves what its own labels= allow first and is the last resort for the rest.
  if (cfg.upstreamFile && fs.existsSync(cfg.upstreamFile)) {
    const keyed = fs.readFileSync(cfg.upstreamFile, "utf8").trim().split(/[\s,]+/).filter(Boolean).map((u) => mkUp(/;rate=/.test(u) ? u : u + ";rate=1", true));
    ups = cfg.keyedFirst ? [...keyed, ...ups] : [...ups, ...keyed];
  }
  const agent = new https.Agent({ keepAlive: true, maxSockets: cfg.maxSockets, maxFreeSockets: cfg.maxSockets, keepAliveMsecs: 30_000 });
  const st = { startedAt: new Date(cfg.now()).toISOString(), upstreamCalls: 0, upstream429: 0, upstreamErr: 0, socketsOpened: 0, cacheHits: 0, coalesced: 0, sent: 0, expired: 0, pausedMs: 0, batched: 0, byLabel: names(), upByLabel: names(), local: names(), win: [] };
  const win = (label, method, kind) => { st.win.push([cfg.now(), label, method, kind]); };
  // runtime switches (features.json). Defaults: all on. {"ws":false} turns the whole websocket plane off.
  const feat = { ws: true, wsSlot: true, wsClock: true, sigWait: true, sigLocal: true, sigHold: true, wsAccounts: false, gpaSuperset: true, gpaComplete: false };
  let featMtime = -1;
  const loadFeatures = () => {
    try {
      const m = fs.statSync(cfg.featuresFile).mtimeMs; if (m === featMtime) return; featMtime = m;
      const j = JSON.parse(fs.readFileSync(cfg.featuresFile, "utf8")); const before = JSON.stringify(feat);
      for (const k of Object.keys(feat)) if (typeof j[k] === "boolean") feat[k] = j[k];
      if (JSON.stringify(feat) !== before) cfg.log(`features: ${JSON.stringify(feat)}`);
      wsApply();
    } catch (e) { if (featMtime !== -1 && e.code === "ENOENT") { featMtime = -1; } }
  };
  const cache = new Map(), inflightKeys = new Map(), queue = [];
  let inflight = 0, timer = null;
  const defaultRequest = (url, body) => new Promise((resolve, reject) => {
    const u = new URL(url), mod = u.protocol === "https:" ? https : http;
    const req = mod.request({ hostname: u.hostname, port: u.port || (u.protocol === "https:" ? 443 : 80), path: u.pathname + u.search, method: "POST", agent: u.protocol === "https:" ? agent : undefined,
      headers: { "content-type": "application/json", "content-length": Buffer.byteLength(body) }, timeout: cfg.upstreamTimeoutMs }, (res) => {
      const ch = []; res.on("data", (c) => ch.push(c)); res.on("end", () => { clearTimeout(end); whole(); });
      const whole = () => resolve({ status: res.statusCode, text: Buffer.concat(ch).toString("utf8") }), broken = () => { clearTimeout(end); if (late) reject(new Error("upstream timeout")); else if (res.statusCode !== 200) whole(); /* a 429 says enough without its body */ else reject(Object.assign(new Error("answer cut off"), { cut: true })); };
      res.on("error", broken); res.on("aborted", broken); // without these a call that is cut off never ends, and its place in `inflight` is lost
    });
    let late = false; const giveUp = () => { late = true; req.destroy(new Error("upstream timeout")); }, end = setTimeout(giveUp, cfg.upstreamTotalMs); // (after `req`: an address that is none has thrown by now)
    req.on("socket", (s) => { if (!s.__gw) { s.__gw = 1; st.socketsOpened++; } });
    req.on("timeout", giveUp); req.on("error", (e) => { clearTimeout(end); reject(e); }); req.end(body);
  });
  const request = cfg.request ?? defaultRequest;

  const lbk = new Map(); // label -> { n, rate, cap, last, throttled }
  const labelBucket = (l) => { const rate = cfg.labelRate[l]; if (!rate) return null; let b = lbk.get(l); if (!b) { b = { n: Math.max(2, rate), rate, cap: Math.max(2, rate * 2), last: cfg.now(), throttled: 0 }; lbk.set(l, b); } return b; };
  const refillLabels = () => { const t = cfg.now(); for (const b of lbk.values()) { b.n = Math.min(b.cap, b.n + Math.max(0, (t - b.last) / 1000) * b.rate); b.last = t; } };
  const refill = (u) => {
    const t = cfg.now(), dt = Math.max(0, (t - u.last) / 1000); u.last = t;
    u.n = Math.min(u.burst, u.n + dt * u.rate);
    for (const b of u.perM.values()) b.n = Math.min(b.cap, b.n + dt * b.rate);
  };
  const bucket = (u, m) => { let b = u.perM.get(m); if (!b) { const rate = Math.min(u.rate, m === PAID_LIST ? cfg.gpaPaidRate : cfg.methodRateOverride[m] ?? cfg.methodRate); b = { n: Math.max(1, Math.min(rate, cfg.burstCap)), cap: Math.max(1, Math.min(rate * 2, cfg.burstCap + 2)), rate }; u.perM.set(m, b); } return b; };
  const PAID_LIST = "getProgramAccounts#paid", shortLists = (u) => u.not.has("getProgramAccounts"); // an upstream whose lists can miss accounts: asked for a list only by gpa-complete (q.paidList), which repairs it
  // ---- a node that fails on one method (28 Dec 2026: Helius' devnet answered every account read with HTTP 200 and {"error":{"code":-32005,"message":"IMAX backend unavailable"}} for hours, its signatures and blockhashes were fine) ----
  // Such an answer is no answer: the question goes to the next node. The node is blamed only when ANOTHER node then answers the same question, so a question that nobody can answer takes no node away from the others.
  // `awayAfter` blames in a row: the method stays away from that node for awayMs, doubling to awayMaxMs; then ONE call tries it. Its other methods go on.
  // node unhealthy or behind, internal error, no such method there, a key that is refused or used up (-324xx, or the http status as the code). Everything else is an answer (a refused simulation, wrong parameters)
  const nodeError = (c) => c === -32005 || c === -32603 || c === -32601 || (c <= -32400 && c >= -32499) || [401, 402, 403, 429].includes(c);
  const NOT_HERE = new Set([-32004, -32016]); // this node does not have that block, or not yet: the next one is asked, nobody is blamed (whoever asks for old blocks would take the node from the others)
  const HEAVY = new Set(["getProgramAccounts", "getSignaturesForAddress", "getTransaction", "getBlock", "getBlocks", "getTokenAccountsByOwner", "getTokenLargestAccounts"]); // no answer in time to one of these says nothing about the node's small reads and sends
  const keyOf = (q) => (q.paidList ? PAID_LIST : q.method);
  const isAway = (u, m) => { const a = u.away.get(m); return !!a && (cfg.now() < a.until || a.trial); };
  const blame = (u, m) => {
    if (m === PAID_LIST) return; // lists do not rest (see rests): nothing to note, and nothing to say in the log
    const a = u.away.get(m) ?? { n: 0, ms: 0, until: 0, trial: false }; u.away.set(m, a); if (cfg.now() < a.until && a.ms && !a.tried) return; /* (calls that were under way when it was put away) */ a.tried = false;
    if (++a.n < cfg.awayAfter) return; a.ms = Math.min(cfg.awayMaxMs, a.ms ? a.ms * 2 : cfg.awayMs); a.until = cfg.now() + a.ms; a.trial = false; cfg.log(`upstream ${hostOf(u.url)} fails on ${m}: other nodes answer it for ${a.ms / 1000} s`);
  };
  /** a heavy question without an answer: that method rests there at once for 5 s, whoever else answers; one that hangs costs upstreamTimeoutMs */
  const blameAlone = (u, m, first) => { const a = u.away.get(m) ?? { n: 0, ms: 0, until: 0, trial: false }; u.away.set(m, a); a.until = Math.max(a.until, cfg.now() + 5000); if (first) u.downUntil = cfg.now() + 5000; };
  const fine = (u, m) => { const a = u.away.get(m); if (!a) return; u.away.delete(m); if (a.ms) cfg.log(`upstream ${hostOf(u.url)} answers ${m} again`); };
  /** could this node ever be asked this question (now or when it is back) */
  const could = (u, q) => (!u.labels || u.labels.has(q.label)) && (!u.methods || u.methods.has(q.method)) && !u.not.has(q.method) && !(q.method === "sendTransaction" && u !== ups[0] && !(cfg.sendFailover && !u.methods) && !u.methods?.has("sendTransaction")) && !(u.noGpaCtx && q.method === "getProgramAccounts" && q.params?.[1]?.withContext);
  const room = (u, q) => cfg.now() >= u.downUntil && cfg.now() >= u.pauseUntil && u.n >= 1 && bucket(u, q.method).n >= 1;
  /** a node's rest for a method holds while another node can take the question now (not tried for it, not resting, with room in its budget) and while one call is already there to see how it is.
   *  Lists do not wait for a rest: gpa-complete has its own pause for a paid node whose list fails */
  const rests = (u, q) => !q.paidList && isAway(u, keyOf(q)) && (u.away.get(keyOf(q)).trial || ups.some((x) => x !== u && could(x, q) && !q.tried?.has(x) && !isAway(x, keyOf(q)) && room(x, q)));
  /** could it be asked now, but for its budget */
  const usable = (u, q) => could(u, q) && cfg.now() >= u.downUntil && cfg.now() >= u.pauseUntil && !rests(u, q);
  const allowed = (u, q) => cfg.now() >= u.downUntil && cfg.now() >= u.pauseUntil && (!u.labels || u.labels.has(q.label)) && (!u.methods || u.methods.has(q.method)) && (q.paidList ? shortLists(u) : !u.not.has(q.method)) && !rests(u, q) && !(q.method === "sendTransaction" && u !== ups[0] && !(cfg.sendFailover && !u.methods) && !u.methods?.has("sendTransaction")) && !q.tried?.has(u) && !(u.noGpaCtx && q.method === "getProgramAccounts" && q.params?.[1]?.withContext);
  const mprio = (m) => (m === "getSlot" || m === "getGenesisHash" || m === "getBlockHeight" || m === "getVersion" ? -20 : m === "sendTransaction" ? 0 : m === "simulateTransaction" || m === "getSignatureStatuses" || m === "getLatestBlockhash" ? 1 : m === "getProgramAccounts" ? 4 : 2);
  const score = (q) => (mprio(q.method) < -10 ? mprio(q.method) : (cfg.labelPrio[q.label] ?? 5) * 10 + mprio(q.method)) - (cfg.now() - q.at) / 2000;

  /** Of the order servers' transactions that wait, the newest goes first: an order lives about 10 s and is signed anew, so when there are more than the node takes, those in turn are all too old when they get there */
  const newestSends = () => { const at = []; queue.forEach((q, i) => { if (q.label === "orders" && q.method === "sendTransaction") at.push(i); }); if (at.length < 2) return; const v = at.map((i) => queue[i]).sort((a, b) => b.at - a.at); at.forEach((i, k) => (queue[i] = v[k])); };

  const pump = () => { if (timer) return; timer = setTimeout(() => { timer = null; run(); }, 40); };
  const run = () => {
    const t = cfg.now();
    for (let i = queue.length - 1; i >= 0; i--) if (t > queue[i].deadline) { const q = queue.splice(i, 1)[0]; st.expired++; q.done(q.said ?? { error: { code: -32005, message: `rpc-gateway: waited ${t - q.at} ms for the shared request budget (queue ${queue.length})` } }); }
    for (const u of ups) refill(u);
    refillLabels();
    queue.sort((a, b) => score(a) - score(b)); newestSends();
    for (let i = 0; i < queue.length && inflight < cfg.maxInflight; ) {
      const q = queue[i]; let hit = null; if (q.notBefore > t) { i++; continue; }
      // no node it has not asked has room: after a moment a node that already failed it is asked once more
      if (q.tried?.size && !q.back) { q.triedAt ??= t; if (t - q.triedAt >= cfg.againMs && !ups.some((x) => !q.tried.has(x) && could(x, q) && room(x, q))) { q.tried.clear(); q.back = true; } } const lb = q.method === "getGenesisHash" || q.method === "getSlot" ? null : labelBucket(q.label);
      if (lb && lb.n < 1) { lb.throttled++; i++; continue; }
      for (const u of ups.filter((x) => x.labels?.has(q.label)).concat(ups.filter((x) => !x.labels?.has(q.label)))) { if (!allowed(u, q)) continue; const b = bucket(u, q.paidList ? PAID_LIST : q.method); if (u.n >= 1 && b.n >= 1) { hit = [u, b]; break; } }
      if (hit) { hit[0].n -= 1; hit[1].n -= 1; if (lb) lb.n -= 1; queue.splice(i, 1); dispatch(q, hit[0]); } else i++;
    }
    if (queue.length) pump();
  };
  const backoff = (u, why) => {
    st.upstream429++; u.n429++; u.backoffMs = Math.min(30_000, u.backoffMs ? u.backoffMs * 2 : 1500);
    const j = Math.round(u.backoffMs * (0.75 + Math.random() * 0.5)); u.pauseUntil = Math.max(u.pauseUntil, cfg.now() + j); st.pausedMs += j; u.n = 0;
    cfg.log(`upstream rate limited (${why}): everything for ${hostOf(u.url)} paused ${j} ms`);
  };
  // a list the paid node fails on says nothing about its other reads: they are not held back for it (gpa-complete asks once more, then the free node)
  const NO_LIST = { error: { code: -32603, message: "rpc-gateway: the paid node gave no list" } };
  const dispatch = async (q, u) => {
    inflight++; const mk = keyOf(q), aw = u.away.get(mk), mine = !!aw && !aw.trial && (!!aw.ms || cfg.now() < aw.until); if (mine) aw.trial = true;
    // a node that gave no answer at all is asked by ONE call; while that waits, the others go elsewhere (each would hang for upstreamTimeoutMs)
    const first = !!u.quiet; if (first) u.downUntil = cfg.now() + cfg.upstreamTimeoutMs + 1000;
    try {
      st.upstreamCalls++; u.calls++; win(q.label, q.method, "up"); ((st.upByLabel[q.label] ??= names())[q.method] = ((st.upByLabel[q.label] ??= names())[q.method] ?? 0) + 1);
      let res;
      try { res = await request(u.url, JSON.stringify({ jsonrpc: "2.0", id: 1, method: q.method, params: q.params })); } catch (e) {
        if (e.cut) { st.upstreamErr++; if (u.quiet) { u.quiet = 0; u.downUntil = 0; } /* it spoke: it is not silent */ if (q.paidList) { q.done(NO_LIST); return; } odd(q, u, "was cut off"); return; }
        st.upstreamErr++; u.why = String(e.message).slice(0, 80); if (!u.quiet) (q.failed ??= new Set()).add(u); /* (a node that is silent altogether is down, that is not the method's fault) */ if (HEAVY.has(q.method)) { if (q.paidList) { blame(u, mk); if (first) u.downUntil = cfg.now() + 5000; q.done(NO_LIST); } else { blameAlone(u, mk, first); requeue(q, u); } return; }
        // the calls that were under way together count as one; it doubles, up to 10 s, only while another node can answer: a trial costs one call, and until it is seen that the node is back the others carry everything
        if (cfg.now() >= u.downUntil || (u.quiet && first)) { u.quiet = ups.some((x) => x !== u && could(x, q) && cfg.now() >= x.downUntil) ? u.quiet + 1 : 1; const ms = Math.min(10_000, 5000 * 2 ** (u.quiet - 1)); u.downUntil = cfg.now() + ms; cfg.log(`upstream error ${hostOf(u.url)}: ${u.why}; down ${ms / 1000} s`); }
        requeue(q, u); return;
      }
      if (u.quiet) { u.quiet = 0; u.downUntil = 0; }
      if (res.status === 429 || (/max usage reached|rate limit/i.test(res.text.slice(0, 400)) && res.status >= 400)) {
        if (/max usage reached/i.test(res.text.slice(0, 400))) { u.downUntil = cfg.now() + 300_000; u.why = "max usage reached"; cfg.log(`upstream ${hostOf(u.url)} out of quota: down 300 s`); st.upstream429++; u.n429++; }
        else if (q.paidList) { st.upstream429++; u.n429++; } else backoff(u, `${hostOf(u.url)} HTTP ${res.status}`);
        requeue(q); return;
      }
      // a 5xx, or a key that is refused or used up: says something about this method there, not about the node's others. The node is blamed when another one answers
      if (res.status >= 500 || res.status === 401 || res.status === 402 || res.status === 403) {
        st.upstreamErr++; u.nErr++; u.why = `HTTP ${res.status}`; if (q.paidList) { blame(u, mk); q.done(NO_LIST); return; }
        (q.failed ??= new Set()).add(u); if (res.status < 500) next(q, u, { error: { code: -32603, message: `rpc-gateway: upstream HTTP ${res.status}` } }); else requeue(q, u); return;
      }
      u.backoffMs = u.backoffMs > 400 ? u.backoffMs / 2 : 0;
      let j; try { j = JSON.parse(res.text, keepBigNumbers); } catch { st.upstreamErr++; u.nErr++; u.why = "no JSON"; if (q.paidList) { blame(u, mk); q.done(NO_LIST); return; } (q.failed ??= new Set()).add(u); next(q, u, { error: { code: -32603, message: "rpc-gateway: upstream sent invalid JSON" } }); return; } // (a proxy's own page)
      // an answer with neither result nor error (a proxy's own error body, an empty 200) must never reach a client as a success: it would crash `r.value.map` in the monitor (22 Dec 11:05Z). Treat it as an upstream failure and retry elsewhere.
      if (j === null || typeof j !== "object" || (j.result === undefined && !j.error)) { st.upstreamErr++; if (q.paidList) { q.done(NO_LIST); return; } u.downUntil = cfg.now() + 3000; u.why = "answer without result or error"; cfg.log(`upstream ${hostOf(u.url)} sent an answer without result or error (${res.text.slice(0, 80).replace(/[\r\n]+/g, " ")}); down 3 s`); requeue(q, u); return; }
      // a proxy that drops `withContext` answers getProgramAccounts with a bare array: clients that asked for {context,value} would crash on it (monitor 22 Dec). Never use that upstream for such calls again; retry on another.
      if (q.method === "getProgramAccounts" && q.params?.[1]?.withContext && Array.isArray(j.result)) { u.noGpaCtx = true; cfg.log(`upstream ${hostOf(u.url)} ignores withContext on getProgramAccounts: not used for those calls`); requeue(q, u); return; }
      if (!j.error && ofAccounts(q) && !accountsOk(q, j.result)) { st.upstreamErr++; odd(q, u, "has no accounts"); return; } // no slot, no value, or fewer than asked for
      if (j.error && (nodeError(j.error.code) || NOT_HERE.has(j.error.code))) {
        const ill = nodeError(j.error.code); if (ill) { st.upstreamErr++; u.nErr++; u.why = `${q.method}: ${j.error.code}`; } if (q.paidList) { if (ill) blame(u, mk); q.done(NO_LIST); return; }
        if (ill) (q.failed ??= new Set()).add(u); next(q, u, { error: j.error }, ill); return;
      }
      fine(u, mk); if (q.failed) for (const x of q.failed) if (x !== u) blame(x, mk);
      q.done(j.error ? { error: j.error } : { result: j.result });
    } finally { inflight--; const a = u.away.get(mk); if (a === aw && a?.trial && mine) { a.trial = false; if (q.failed?.has(u)) { a.tried = true; a.until = Math.max(a.until, cfg.now() + cfg.againMs); } /* the next trial waits until another node has answered this one, or a moment */ } pump(); }
  };
  /** `wait` false: a node that is well has said that it does not have it (yet): whoever asked decides whether to ask again. It is not held back for a node that is down.
   *  This node gave no answer, but words. The next one is asked; when none is left that was not asked, those words are the answer. Another one that is only away, down or resting now: up to three more rounds, it or the others may be well again in a moment */
  const next = (q, u, said, wait = true) => {
    (q.tried ??= new Set()).add(u); q.said = said; if (cfg.now() >= q.deadline) { q.done(said); return; } if (ups.some((x) => !q.tried.has(x) && usable(x, q))) { queue.push(q); pump(); return; }
    if (wait && ups.some((x) => could(x, q) && (!q.tried.has(x) || isAway(x, keyOf(q)))) && (q.rounds = (q.rounds ?? 0) + 1) <= 3) { later(q); return; } q.done(said);
  };
  const later = (q) => { q.tried.clear(); q.again = Math.min(4000, q.again ? q.again * 2 : cfg.againMs); q.notBefore = cfg.now() + q.again; queue.push(q); pump(); };
  const requeue = (q, u) => {
    if (q.paidList) { q.done(NO_LIST); return; } if (cfg.now() >= q.deadline) { st.expired++; q.done(q.said ?? { error: { code: -32005, message: "rpc-gateway: deadline while retrying upstream" } }); return; }
    if (u) { (q.tried ??= new Set()).add(u); if (!ups.some((x) => !q.tried.has(x) && usable(x, q))) { later(q); return; } /* else it would wait for nobody until its deadline */ } queue.push(q); pump();
  };
  // an answer that is none is an error for who asked, at once, like one that is not JSON: identical reads join a call, so it does not go back into the queue, and the next read is a new call. The node goes on
  const odd = (q, u, what) => { if (++u.odd < 4 || u.odd % 100 === 0) cfg.log(`upstream ${hostOf(u.url)}: an answer to ${String(q.method).slice(0, 40)} ${what} (${u.odd} so far)`); q.done({ error: { code: -32603, message: `rpc-gateway: the upstream's answer ${what}` } }); };
  const hostOf = (u) => { try { return new URL(u).host; } catch { return "?"; } };


  // ---- websocket plane (one connection to the primary, non-keyed upstream) ----
  const wsp = { ws: null, line: 0, askedAt: 0, saidAt: 0, /* the last word of a slot, also of an old one */ up: false, confirmedSlot: 0, confirmedAt: 0, rootSlot: 0, rootAt: 0, nextId: 1, reqs: new Map(), subSig: new Map(), retryMs: 1000, retryTimer: null, openedAt: 0, reconnects: 0, notifs: 0, lastErr: "" };
  const clockBySlot = new Map(); // bank slot -> Clock sysvar unix_timestamp (what getBlockTime answers), from accountSubscribe on the Clock sysvar
  const clockWaiters = new Map(); // slot -> [fn(ts)]
  const CLOCK_ID = "SysvarC1ock11111111111111111111111111111111";
  const sigs = new Map(); // signature -> { sentAt, subscribed, notif: { at, slot, err } | null }
  // the file may name several addresses, one a line (never logged); one that brought no slot is followed by the next
  const wsUrlKeyed = () => { try { const l = cfg.wsUrlFile ? fs.readFileSync(cfg.wsUrlFile, "utf8").split(/\r?\n/).map((x) => x.trim()).filter(Boolean) : []; return l.length ? l[wsp.line % l.length] : null; } catch { return null; } };
  const wsUrl = () => { const u = ups[0]; if (!u) return null; if (u.keyed) { const k = wsUrlKeyed(); return k && /^wss?:\/\//.test(k) ? k : null; } try { const x = new URL(u.url); if (x.search || x.username || x.password) return null; x.protocol = x.protocol === "https:" ? "wss:" : "ws:"; return x.toString(); } catch { return null; } };
  const wsHealthy = () => wsp.up && cfg.now() - wsp.confirmedAt < cfg.wsStaleMs;
  const wsWanted = () => feat.ws && (feat.wsSlot || feat.wsClock || feat.sigWait || feat.sigLocal || feat.wsAccounts) && !!cfg.WebSocketImpl && !!wsUrl();
  const wsSend = (method, params, tag) => { const id = wsp.nextId++; wsp.reqs.set(id, tag); try { wsp.ws.send(JSON.stringify({ jsonrpc: "2.0", id, method, params })); } catch { /* the close handler reconnects */ } return id; };
  const wsSubSig = (sig) => { const r = sigs.get(sig); if (r && wsp.up && !r.notif) wsSend("signatureSubscribe", [sig, { commitment: "confirmed" }], { k: "sig", sig }); };
  const wsOnMessage = (data) => {
    let j; try { j = JSON.parse(typeof data === "string" ? data : Buffer.from(data).toString("utf8"), keepBigNumbers); } catch { return; }
    const t = cfg.now();
    if (j.id !== undefined && j.method === undefined) {
      const tag = wsp.reqs.get(j.id); wsp.reqs.delete(j.id);
      if (tag?.k === "clock" && typeof j.result === "number") wsp.clockSub = j.result;
      if (tag?.k === "acct" && typeof j.result === "number") acctOnAck(tag.key, j.result);
      if (tag?.k === "acct" && j.error) { accts.delete(tag.key); wsp.acctFullUntil = t + 60_000; acctStat.refused++; if (acctStat.refused === 1 || acctStat.refused % 50 === 0) cfg.log(`wsAccounts: subscription refused (${String(j.error.message).slice(0, 70)}); no new account subscriptions for 60 s`); }
      if (tag?.k === "sig" && typeof j.result === "number") { wsp.subSig.set(j.result, tag.sig); const r = sigs.get(tag.sig); if (r) r.subscribed = true; }
      return;
    }
    const res = j.params?.result;
    if (j.method === "slotsUpdatesNotification" && res) {
      if (res.type === "optimisticConfirmation" && typeof res.slot === "number") wsp.saidAt = t; if (res.type === "optimisticConfirmation" && typeof res.slot === "number" && res.slot >= wsp.confirmedSlot) { wsp.confirmedSlot = res.slot; wsp.confirmedAt = t; }
      else if (res.type === "root" && typeof res.slot === "number" && res.slot >= wsp.rootSlot) { wsp.rootSlot = res.slot; wsp.rootAt = t; }
    } else if (j.method === "accountNotification" && accSubId.has(j.params?.subscription) && j.params.subscription !== wsp.clockSub) {
      acctOnNote(j.params.subscription, res);
    } else if (j.method === "accountNotification" && res?.value?.data?.[0]) {
      const b = Buffer.from(res.value.data[0], "base64");
      if (b.length >= 40) { const slot = Number(b.readBigUInt64LE(0)), ts = Number(b.readBigInt64LE(32)); if (Number.isSafeInteger(slot) && ts > 1_000_000_000) { wsp.clockNotes = (wsp.clockNotes ?? 0) + 1; wsp.clockAt = cfg.now(); wsp.clockSlot = slot; clockBySlot.set(slot, ts); const cw = clockWaiters.get(slot); if (cw) { clockWaiters.delete(slot); for (const f of cw) f(ts); } if (clockBySlot.size > 4096) clockBySlot.delete(clockBySlot.keys().next().value); } }
    } else if (j.method === "signatureNotification" && res) {
      const sig = wsp.subSig.get(j.params.subscription); wsp.subSig.delete(j.params.subscription); wsp.notifs++;
      const r = sig && sigs.get(sig); if (r) { r.notif = { at: t, slot: res.context?.slot ?? 0, err: res.value?.err ?? null }; if (!r.notif.err && cfg.sigAuditEvery > 0 && ++sigAudit.n % cfg.sigAuditEvery === 0) setTimeout(() => sigAuditRun(sig, r.notif.slot), cfg.sigAuditDelayMs); }
    }
  };
  const wsDown = (why, bad = false) => {
    if (wsp.up) cfg.log(`websocket plane down (${why}); HTTP only until it is back`);
    wsp.line = wsp.confirmedAt && !bad ? 0 : wsp.line + 1; wsp.confirmedAt = 0;
    wsp.up = false; wsp.lastErr = why; wsp.reqs.clear(); wsp.subSig.clear(); accts.clear(); accSubId.clear();
    for (const r of sigs.values()) r.subscribed = false;
    try { wsp.ws?.close(); } catch { /* already closed */ }
    wsp.ws = null;
    if (wsWanted() && !wsp.retryTimer) { wsp.retryTimer = setTimeout(() => { wsp.retryTimer = null; wsConnect(); }, wsp.retryMs); wsp.retryTimer.unref?.(); wsp.retryMs = Math.min(30_000, wsp.retryMs * 2); }
  };
  const wsConnect = () => {
    if (wsp.ws || !wsWanted()) return;
    let w; try { w = new cfg.WebSocketImpl(wsUrl()); } catch { wsDown("connect failed"); return; }
    wsp.ws = w; wsp.askedAt = cfg.now(); wsp.saidAt = 0;
    w.onopen = () => {
      if (wsp.ws !== w) return;
      wsp.up = true; wsp.openedAt = cfg.now(); wsp.reconnects++; wsp.confirmedAt = 0; wsp.retryMs = 1000; cfg.log(`websocket plane up (#${wsp.reconnects})`);
      wsSend("slotsUpdatesSubscribe", [], { k: "slots" }); wsSend("rootSubscribe", [], { k: "root" }); clockBySlot.clear(); accts.clear(); accSubId.clear(); wsSend("accountSubscribe", [CLOCK_ID, { encoding: "base64", commitment: "confirmed" }], { k: "clock" });
      for (const sig of sigs.keys()) wsSubSig(sig);
    };
    w.onmessage = (ev) => { if (wsp.ws === w) { try { wsOnMessage(ev.data); } catch (e) { wsp.lastErr = `message: ${String(e.message).slice(0, 60)}`; } } };
    w.onerror = () => { if (wsp.ws === w) wsDown("error"); };
    w.onclose = () => { if (wsp.ws === w) wsDown("closed"); };
  };
  const wsApply = () => { if (!feat.wsAccounts) { for (const k of [...accts.keys()]) acctDrop(k, false); } if (wsWanted()) wsConnect(); else if (wsp.ws) { const w = wsp.ws; wsp.up = false; wsp.ws = null; try { w.close(); } catch { /* */ } cfg.log("websocket plane switched off"); } };
  const wsWatchdog = () => {
    acctTick();
    const t0 = cfg.now(); if (wsp.up && t0 - Math.max(wsp.saidAt, wsp.openedAt) > 5000) wsDown("no slot updates for 5 s", true);
    else if (wsp.up && t0 - Math.max(wsp.confirmedAt, wsp.openedAt) > 15_000) { wsDown("only old slots for 15 s", true); wsp.confirmedSlot = 0; } // (behind the line before it, or that one said a slot that never was)
    else if (wsp.ws && !wsp.up && t0 - wsp.askedAt > 5000) wsDown("does not open", true);
    // a signature that never confirmed (blockhash expired): free its server-side subscription
    if (wsp.up) { const t = cfg.now(); for (const [id, sig] of [...wsp.subSig]) { const r = sigs.get(sig); if (!r || t - r.sentAt > 90_000) { wsp.subSig.delete(id); wsSend("signatureUnsubscribe", [id], { k: "unsub" }); } } }
  };

  // ---- websocket account cache (feature wsAccounts) ----
  // getMultipleAccounts / getAccountInfo with exactly {encoding:"base64", commitment:"confirmed"}: an account is served from the cache only when
  //   (1) its accountSubscribe was acknowledged BEFORE the HTTP read that seeded it started (so no change after that read can be missed),
  //   (2) the websocket is healthy (slot updates flowing), and (3) a real HTTP read confirmed it within acctVerifyMs.
  // The answer's context slot is max(last confirmed slot - 1, newest slot among the accounts): never claimed newer than what the websocket has delivered.
  const accts = new Map(); // key -> { value, slot, ackAt, subId, seeded, verifiedAt, lastUse, pending }
  const accSubId = new Map(); // subscription id -> key
  const acctStat = { sharedId: 0, notAdmitted: 0, full: 0, refused: 0, partial: 0, notes: 0, changed: 0, served: 0, seeded: 0, reseeds: 0, reseedDiff: 0, missed: 0, delivered: 0, evicted: 0, subscribed: 0 };
  const acctSig = (v) => [v.data?.[0], v.lamports, v.owner, v.executable, String(v.rentEpoch?.rawJSON ?? v.rentEpoch ?? ""), v.space ?? ""].join("|");
  const acctShape = (params, single) => {
    const keys = single ? [params?.[0]] : params?.[0], o = params?.[1];
    if (!Array.isArray(keys) || keys.length === 0 || keys.length > 100 || !keys.every((k) => typeof k === "string" && k.length >= 32 && k.length <= 44)) return null;
    if (!o || typeof o !== "object" || params.length !== 2 || o.encoding !== "base64" || o.commitment !== "confirmed" || Object.keys(o).some((k) => k !== "encoding" && k !== "commitment")) return null;
    if (keys.includes(CLOCK_ID)) return null; // the gateway's own clock subscription has the same (account, params): the server hands out ONE id for both
    return keys;
  };
  const acctSeen = new Map(); // key -> { n, at }: reads of keys that are not subscribed (bulk scans must not churn the subscriptions)
  const acctSubscribe = (key) => {
    if (accts.has(key) || cfg.now() < (wsp.acctFullUntil ?? 0)) return;
    const t = cfg.now(); let sn = acctSeen.get(key);
    if (!sn || t - sn.at > cfg.acctAdmitWindowMs) sn = { n: 0, at: t }; sn.n++; acctSeen.set(key, sn);
    if (acctSeen.size > 20_000) { for (const [k, v] of acctSeen) if (t - v.at > cfg.acctAdmitWindowMs) acctSeen.delete(k); if (acctSeen.size > 20_000) acctSeen.clear(); }
    if (sn.n < cfg.acctAdmitReads) { acctStat.notAdmitted++; return; }
    if (accts.size >= cfg.acctMax) { // evict the least recently used, only if nobody read it for acctEvictIdleMs
      let old = null; for (const [k, e] of accts) if (!old || e.lastUse < accts.get(old).lastUse) old = k;
      if (old && t - accts.get(old).lastUse > cfg.acctEvictIdleMs) acctDrop(old, true); else { acctStat.full++; return; }
    }
    accts.set(key, { value: null, slot: 0, ackAt: 0, subId: null, seeded: false, verifiedAt: 0, lastUse: cfg.now(), pending: null });
    acctStat.subscribed++;
    wsSend("accountSubscribe", [key, { encoding: "base64", commitment: "confirmed" }], { k: "acct", key });
  };
  const acctDrop = (key, evict) => {
    const e = accts.get(key); if (!e) return; accts.delete(key); if (evict) acctStat.evicted++;
    if (e.subId !== null) { accSubId.delete(e.subId); if (wsp.up) wsSend("accountUnsubscribe", [e.subId], { k: "unsub" }); }
  };
  // only call with a healthy plane
  const acctLocal = (keys) => {
    const t = cfg.now(); let maxSlot = 0; const value = [];
    for (const k of keys) {
      const e = accts.get(k);
      if (!e || !e.seeded || e.ackAt === 0 || t - e.verifiedAt > cfg.acctVerifyMs) return undefined;
      value.push(e.value); if (e.slot > maxSlot) maxSlot = e.slot;
    }
    for (const k of keys) accts.get(k).lastUse = t;
    acctStat.served++;
    return { context: { slot: Math.max(wsp.confirmedSlot - 1, maxSlot) }, value };
  };
  const acctPartial = (keys) => {
    const t = cfg.now(), have = new Map(), rest = []; let slot = Infinity;
    for (const k of keys) { const e = accts.get(k); if (e && e.seeded && e.ackAt !== 0 && t - e.verifiedAt <= cfg.acctVerifyMs) { have.set(k, e.value); slot = Math.min(slot, Math.max(wsp.confirmedSlot - 1, e.slot)); e.lastUse = t; } else rest.push(k); }
    return have.size ? { have, rest, slot } : null;
  };
  // after an HTTP read: seed / re-verify every account of the request. reqAt = when the read was queued.
  const acctSeed = (keys, reqAt, result) => {
    if (!feat.wsAccounts || !feat.ws || !result?.value || result.value.length !== keys.length || typeof result.context?.slot !== "number") return;
    const t = cfg.now(), hs = result.context.slot;
    keys.forEach((k, i) => {
      const v = result.value[i], e = accts.get(k);
      if (!e || e.ackAt === 0 || e.ackAt >= reqAt || v === null || v === undefined) { if (e && (v === null || v === undefined) && e.seeded) { e.seeded = false; } return; }
      const raw = acctSig(v);
      if (e.seeded) {
        acctStat.reseeds++;
        if (raw !== e.raw && hs >= e.slot) { acctStat.reseedDiff++; e.pending = { raw, at: t }; e.value = v; e.raw = raw; e.slot = hs; } // HTTP saw a change the websocket has not delivered yet (a lag, or a missed notification: `missed` tells which)
      } else { if (hs >= e.slot) { e.value = v; e.raw = raw; e.slot = hs; } e.seeded = true; acctStat.seeded++; }
      e.verifiedAt = t;
    });
  };
  const acctOnAck = (key, subId) => {
    const e = accts.get(key);
    // the server returns the same id for an identical subscription: an id someone else holds (the clock, another key) is never owned or unsubscribed here
    if (subId === wsp.clockSub || accSubId.has(subId) || wsp.subSig.has(subId)) { if (e) { accts.delete(key); acctStat.sharedId++; } return; }
    if (!e) { if (wsp.up) wsSend("accountUnsubscribe", [subId], { k: "unsub" }); return; } e.subId = subId; e.ackAt = cfg.now(); accSubId.set(subId, key); };
  const acctOnNote = (subId, res) => {
    const key = accSubId.get(subId), e = key && accts.get(key); if (!e || !res?.value || typeof res.context?.slot !== "number") return;
    const slot = res.context.slot, v = res.value; acctStat.notes++;
    if (!v.data || !Array.isArray(v.data) || v.lamports === 0 || v.lamports === undefined) { e.seeded = false; return; } // closed / odd: read it from HTTP again
    const raw = acctSig(v);
    if (e.pending && raw === e.pending.raw) { e.pending = null; acctStat.delivered++; }
    if (slot < e.slot || (slot === e.slot && e.seeded)) return; // older than what we hold
    if (e.seeded || e.ackAt) { if (raw !== e.raw) acctStat.changed++; e.value = v; e.raw = raw; e.slot = slot; }
  };
  const acctTick = () => { // idle accounts out, undelivered HTTP-seen changes counted as missed
    const t = cfg.now();
    for (const [k, e] of [...accts]) {
      if (e.pending && t - e.pending.at > 4000) { acctStat.missed++; cfg.log(`wsAccounts: a change seen over HTTP was not delivered by the websocket within 4 s (account ${k.slice(0, 6)}…)`); e.pending = null; e.seeded = false; }
      if (t - e.lastUse > cfg.acctIdleMs) acctDrop(k, false);
    }
  };

  // evidence for the signature-notification answer: for 1 in sigAuditEvery confirmed signatures one real getSignatureStatuses is made and its slot / status compared with what the notification said
  const sigAudit = { n: 0, ok: 0, notIn: 0, slotSame: 0, slotNotifLater: 0, slotNotifEarlier: 0, failed: 0 };
  const rawUpstream = (label, method, params) => new Promise((resolve) => { const t = cfg.now(); queue.push({ label, method, params, at: t, deadline: t + 15_000, done: resolve }); pump(); });
  const sigAuditRun = async (sig, notifSlot) => {
    try {
      const v = await rawUpstream("gwaudit", "getSignatureStatuses", [[sig]]); const x = v.result?.value?.[0];
      if (!x) { sigAudit.notIn++; return; }
      if (x.err) { sigAudit.failed++; return; }
      sigAudit.ok++; if (x.slot === notifSlot) sigAudit.slotSame++; else if (notifSlot > x.slot) sigAudit.slotNotifLater++; else { sigAudit.slotNotifEarlier++; cfg.log(`sig audit: notification slot ${notifSlot} is EARLIER than the landing slot ${x.slot}`); }
    } catch { /* an audit never matters */ }
  };
  const watchSig = (sig) => {
    if (typeof sig !== "string" || sigs.has(sig)) return;
    sigs.set(sig, { sentAt: cfg.now(), subscribed: false, notif: null });
    if (sigs.size > 400) { const t = cfg.now(); for (const [k, r] of sigs) if (t - r.sentAt > 120_000) sigs.delete(k); if (sigs.size > 800) for (const k of [...sigs.keys()].slice(0, sigs.size - 400)) sigs.delete(k); }
    wsSubSig(sig);
  };
  const slotParams = (params) => { // [] | [{commitment}] | [commitment]
    if (!params || params.length === 0) return "finalized";
    const p = params[0]; if (params.length > 1) return null;
    if (typeof p === "string") return p;
    if (p && typeof p === "object" && Object.keys(p).every((k) => k === "commitment") && typeof p.commitment === "string") return p.commitment;
    return null;
  };
  // an answer that needs no upstream call, or undefined
  const localAnswer = (method, params) => {
    const t = cfg.now();
    if (method === "getSlot" && feat.wsSlot && feat.ws && wsHealthy()) {
      const c = slotParams(params);
      if (c === "confirmed" && wsp.confirmedSlot) return { result: wsp.confirmedSlot };
      if (c === "finalized" && wsp.rootSlot && t - wsp.rootAt < 5000) return { result: wsp.rootSlot };
      return undefined;
    }
    if (method === "getBlockTime" && feat.wsClock && feat.ws && wsHealthy() && params?.length === 1 && Number.isSafeInteger(params[0])) { const ts = clockBySlot.get(params[0]); return ts === undefined ? undefined : { result: ts }; }
    if (method === "getSignatureStatuses" && Array.isArray(params?.[0]) && params[0].length > 0 && params[0].length <= 16 && params[0].every((x) => typeof x === "string")) {
      const out = []; const wsOk = feat.ws && wsHealthy();
      for (const sig of params[0]) {
        const r = sigs.get(sig); if (!r) return undefined;
        const age = t - r.sentAt;
        if (r.notif) { // confirmed according to the node's own notification
          if (!feat.sigLocal || !wsOk || r.notif.err || t - r.notif.at > cfg.sigLocalMs) return undefined;
          out.push({ slot: r.notif.slot, confirmations: 1, err: null, status: { Ok: null }, confirmationStatus: "confirmed" });
        } else if (wsOk && r.subscribed && feat.sigWait && age < cfg.sigWsWaitMs) out.push(null);
        else if (feat.sigHold && age < cfg.sigHoldMs) out.push(null);
        else return undefined;
      }
      const slot = wsp.confirmedSlot || wsp.rootSlot || 0;
      return { result: { context: { slot }, value: out } };
    }
    return undefined;
  };

  // ---- getProgramAccounts superset (feature gpaSuperset) ----
  // The rc keeper asks, once per market, for the TakerRecs of that market: [dataSize N, memcmp offset 16 = <cfg>]. With 50-200 markets that is 50-200 upstream gPA per cycle
  // (the most expensive method there is: 10 credits at Helius, 10 per 10 s on the free endpoint). The same bytes come back from ONE call with only the dataSize filter, filtered here.
  const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  const b58dec = (str) => { let n = 0n; for (const ch of str) { const v = B58.indexOf(ch); if (v < 0) return null; n = n * 58n + BigInt(v); } let hex = n.toString(16); if (hex.length % 2) hex = "0" + hex; let b = n === 0n ? Buffer.alloc(0) : Buffer.from(hex, "hex"); let z = 0; while (z < str.length && str[z] === "1") z++; return Buffer.concat([Buffer.alloc(z), b]); };
  const gpaSup = new Map(); // key -> { at, list, bufs, fetching: Promise|null, seen: Map(memcmpbytes -> t) }
  const gpaShape = (params) => {
    const prog = params?.[0], o = params?.[1];
    if (typeof prog !== "string" || params.length !== 2 || !o || typeof o !== "object" || !Array.isArray(o.filters)) return null;
    if (Object.keys(o).some((k) => k !== "commitment" && k !== "encoding" && k !== "filters") || (o.encoding !== undefined && o.encoding !== "base64")) return null;
    let size = null; const mem = [];
    for (const f of o.filters) {
      if (f && Object.keys(f).length === 1 && Number.isSafeInteger(f.dataSize) && size === null) size = f.dataSize;
      else if (f && Object.keys(f).length === 1 && f.memcmp && Number.isSafeInteger(f.memcmp.offset) && typeof f.memcmp.bytes === "string" && f.memcmp.bytes.length <= 90 && Object.keys(f.memcmp).every((k) => k === "offset" || k === "bytes")) { const w = b58dec(f.memcmp.bytes); if (!w || w.length === 0) return null; mem.push({ offset: f.memcmp.offset, want: w, raw: f.memcmp.bytes }); }
      else return null;
    }
    if (size === null || mem.length === 0) return null;
    return { key: `${prog}|${o.commitment ?? ""}|${size}`, prog, size, mem, opts: { ...(o.commitment ? { commitment: o.commitment } : {}), encoding: "base64", filters: [{ dataSize: size }] } };
  };
  const gpaApply = (sup, mem) => { const out = []; for (let i = 0; i < sup.list.length; i++) { const b = sup.bufs[i]; if (mem.every((m) => b.length >= m.offset + m.want.length && b.subarray(m.offset, m.offset + m.want.length).equals(m.want))) out.push(sup.list[i]); } return out; };
  // returns a result array or undefined (= take the normal path)
  const gpaLocal = async (lab, shape) => {
    const t = cfg.now(); let sup = gpaSup.get(shape.key);
    if (!sup) { sup = { at: 0, list: [], bufs: [], fetching: null, seen: new Map(), bad: 0 }; gpaSup.set(shape.key, sup); if (gpaSup.size > 64) gpaSup.delete(gpaSup.keys().next().value); }
    if (t < sup.bad) return undefined;
    for (const [k, at] of sup.seen) if (t - at > 60_000) sup.seen.delete(k);
    sup.seen.set(shape.mem.map((m) => m.raw).join("|"), t);
    if (sup.seen.size < 3) return undefined;                     // not a many-markets pattern (yet): ask exactly what was asked
    if (!sup.fetching && t - sup.at >= cfg.gpaSupersetMs) {
      sup.fetching = submit(lab, "getProgramAccounts", [shape.prog, shape.opts], true).then((v) => {
        if (v.error || !Array.isArray(v.result)) { sup.bad = cfg.now() + 30_000; return; }
        sup.list = v.result; sup.bufs = v.result.map((a) => Buffer.from(a.account?.data?.[0] ?? "", "base64")); sup.at = cfg.now(); gpaStat.fetched++; gpaStat.accounts = sup.list.length;
        if (sup.list.length > 200_000) sup.bad = cfg.now() + 600_000;
      }).finally(() => { sup.fetching = null; });
    }
    if (sup.fetching) await sup.fetching;
    if (!sup.at || cfg.now() - sup.at > cfg.gpaSupersetMs + 15_000) return undefined;
    gpaStat.served++; return gpaApply(sup, shape.mem);
  };
  const gpaStat = { fetched: 0, served: 0, accounts: 0 };

  // ---- complete lists from the paid node (feature gpaComplete, gpa-complete.mjs) ----
  // straight to the queue: no cache and no sharing between the list and the reads that check it
  const ask = (more) => (label, method, params, ms) => new Promise((resolve) => { const t = cfg.now(); queue.push({ label, method, params, at: t, deadline: t + ms, done: resolve, ...more }); pump();
    if (more.timed) setTimeout(() => resolve({ error: { code: -32005, message: `rpc-gateway: no answer in ${ms} ms` } }), ms).unref?.(); }); // one node that hangs costs ms, not the 12 s of upstreamTimeoutMs
  const askList = ask({ paidList: true, timed: true }), askSingle = ask({ timed: true }), askPlain = ask({});
  const gpaC = makeGpaComplete({
    paidUp: () => ups.some((u) => shortLists(u) && !u.noGpaCtx && cfg.now() >= u.downUntil && cfg.now() >= u.pauseUntil),
    paid: (l, p, ms) => askList(l, "getProgramAccounts", p, ms), ref: (l, p, ms) => askPlain(l, "getProgramAccounts", p, ms), single: (l, p, ms) => askSingle(l, "getMultipleAccounts", p, ms),
    cfg: { now: cfg.now, ...cfg.gpaComplete } });

  const READ_ONLY = (m) => /^get[A-Z]/.test(m) || m === "isBlockhashValid";
  const submit = (label, method, params, noSuperset) => new Promise((resolve) => {
    const lab = String(label || "other").slice(0, 24), st0 = (st.byLabel[lab] ??= names()); st0[method] = (st0[method] ?? 0) + 1; win(lab, method, "in");
    { let la; try { la = localAnswer(method, params); } catch (e) { la = undefined; wsp.lastErr = `local: ${String(e.message).slice(0, 60)}`; } if (la) { st.local[method] = (st.local[method] ?? 0) + 1; win(lab, method, "loc"); resolve(la); return; } }
    if (method === "getProgramAccounts" && feat.gpaSuperset && !noSuperset) {
      const gs = gpaShape(params);
      if (gs) { gpaLocal(lab, gs).then((r) => { if (r !== undefined) { st.local[method] = (st.local[method] ?? 0) + 1; win(lab, method, "loc"); resolve({ result: r }); } else submit(lab, method, params, true).then(resolve); }, () => submit(lab, method, params, true).then(resolve)); return; }
    }
    if (method === "getBlockTime" && !noSuperset && feat.wsClock && feat.ws && wsHealthy() && params?.length === 1 && Number.isSafeInteger(params[0]) && !clockBySlot.has(params[0]) && params[0] <= wsp.confirmedSlot + 1 && params[0] > wsp.confirmedSlot - 3) {
      // the newest slot: its Clock notification trails the slot event by a few ms; wait for it instead of an upstream call
      const slot = params[0];
      new Promise((res) => { const l = clockWaiters.get(slot) ?? []; l.push(res); clockWaiters.set(slot, l); setTimeout(() => { const cur = clockWaiters.get(slot); if (cur) { const i = cur.indexOf(res); if (i >= 0) cur.splice(i, 1); if (!cur.length) clockWaiters.delete(slot); } res(undefined); }, cfg.clockWaitMs); })
        .then((ts) => { if (ts !== undefined) { st.local[method] = (st.local[method] ?? 0) + 1; win(lab, method, "loc"); resolve({ result: ts }); } else submit(lab, method, params, true).then(resolve); });
      return;
    }
    let acctKeys = null;
    if (feat.wsAccounts && feat.ws && wsHealthy() && (method === "getMultipleAccounts" || method === "getAccountInfo")) {
      acctKeys = acctShape(params, method === "getAccountInfo");
      if (acctKeys) {
        const r = acctLocal(acctKeys);
        if (r) { st.local[method] = (st.local[method] ?? 0) + 1; win(lab, method, "loc"); resolve({ result: method === "getAccountInfo" ? { context: r.context, value: r.value[0] } : r }); return; }
        for (const k of acctKeys) acctSubscribe(k);
        // a long list of which some accounts are served (600 keys of 200 markets): ask upstream only for the others and merge
        if (method === "getMultipleAccounts" && acctKeys.length > 1) {
          const part = acctPartial(acctKeys);
          if (part && part.rest.length > 0 && part.rest.length < acctKeys.length) {
            acctStat.partial++;
            submit(lab, method, [part.rest, params[1]]).then((u) => {
              if (u.error) { resolve(u); return; }
              const byKey = new Map(part.rest.map((k, i) => [k, u.result.value[i]]));
              resolve({ result: { context: { slot: Math.min(u.result.context.slot, part.slot) }, value: acctKeys.map((k) => (part.have.has(k) ? part.have.get(k) : byKey.get(k))) } });
            });
            return;
          }
        }
      }
    }
    const t = cfg.now(), ttl = cfg.ttl[method], grp = ups.slice(1).some((u) => u.labels?.has(lab)) ? "S" : "P", key = READ_ONLY(method) ? grp + method + JSON.stringify(params ?? []) : null;
    if (key && ttl) { const c = cache.get(key); if (c && t - c.at < ttl) { st.cacheHits++; win(lab, method, "hit"); resolve(c.v); return; } }
    if (key) { const f = inflightKeys.get(key); if (f) { st.coalesced++; win(lab, method, "co"); f.push(resolve); return; } inflightKeys.set(key, []); }
    const reqAt = cfg.now();
    const done = (v) => {
      if (acctKeys && method === "getMultipleAccounts" && v.result !== undefined) acctSeed(acctKeys, reqAt, v.result);
      if (key) { if (ttl && v.result !== undefined) cache.set(key, { at: cfg.now(), v }); const w = inflightKeys.get(key) ?? []; inflightKeys.delete(key); for (const r of w) r(v); }
      if (method === "sendTransaction" && (v.result !== undefined || /already been processed/.test(v.error?.message))) { /* also what the next node says of one that the silent first node did pass on */ if (v.result !== undefined) { st.sent++; watchSig(v.result); } for (const k of [...cache.keys()]) if (/^[SP](getAccountInfo|getMultipleAccounts|getProgramAccounts|getBalance|getTokenAccountBalance)/.test(k)) cache.delete(k); }
      resolve(v);
    };
    // getAccountInfo calls that arrive within batchMs with the same options are ONE getMultipleAccounts upstream (the keepers read the accounts of a market one by one)
    if (method === "getAccountInfo" && typeof params?.[0] === "string" && cfg.batchMs > 0) {
      const bk = grp + JSON.stringify(params[1] ?? null); let b = abatch.get(bk);
      if (!b) { b = { items: [], label: lab, opts: params[1] ?? null }; abatch.set(bk, b); setTimeout(() => flushBatch(bk), cfg.batchMs); }
      b.items.push({ pk: params[0], label: lab, done }); if (labScore(lab) < labScore(b.label)) b.label = lab;
      if (b.items.length >= 100) flushBatch(bk);
      return;
    }
    if (method === "getProgramAccounts" && feat.gpaComplete && ups.some(shortLists) && ups.some((u) => !shortLists(u))) {
      const s = gpaC.shape(params);
      if (s) { gpaC.answer(lab, s, cfg.deadlineMs).then(done, (e) => done({ error: { code: -32603, message: `rpc-gateway: list: ${String(e.message).slice(0, 80)}` } })); return; }
    }
    queue.push({ label: lab, method, params: params ?? [], at: t, deadline: t + cfg.deadlineMs, done }); pump();
  });
  const abatch = new Map();
  const labScore = (l) => cfg.labelPrio[l] ?? 5;
  const flushBatch = (bk) => {
    const b = abatch.get(bk); if (!b) return; abatch.delete(bk);
    const pks = [...new Set(b.items.map((i) => i.pk))], t = cfg.now(); st.batched += b.items.length;
    const shaped = acctShape(b.opts ? [pks, b.opts] : [pks], false);
    queue.push({ label: b.label, method: "getMultipleAccounts", params: b.opts ? [pks, b.opts] : [pks], at: t, deadline: t + cfg.deadlineMs, done: (v) => {
      if (v.error && v.error.code === -32602 && pks.length > 1) { // one wrong key must not cost the others theirs: each is asked alone
        for (const pk of pks) queue.push({ label: b.items.find((i) => i.pk === pk).label, method: "getMultipleAccounts", params: b.opts ? [[pk], b.opts] : [[pk]], at: t, deadline: t + cfg.deadlineMs, done: (x) => { for (const i of b.items) if (i.pk === pk) i.done(x.error || !Array.isArray(x.result?.value) ? { error: x.error ?? { code: -32603, message: "rpc-gateway: accounts without a list" } } : { result: { context: x.result.context, value: x.result.value[0] ?? null } }); } });
        pump(); return;
      }
      if (shaped && v.result !== undefined) acctSeed(pks, t, v.result);
      for (const i of b.items) i.done(v.error ? v : { result: { context: v.result.context, value: v.result.value[pks.indexOf(i.pk)] ?? null } });
    } }); pump();
  };
  const handle = async (label, body) => {
    const one = async (r) => { if (typeof r?.method !== "string") return { jsonrpc: "2.0", id: r?.id ?? null, error: { code: -32600, message: "rpc-gateway: not a request" } }; const v = await submit(label, r.method, r.params); return v.error ? { jsonrpc: "2.0", id: r.id ?? null, error: v.error } : { jsonrpc: "2.0", id: r.id ?? null, result: v.result }; };
    return Array.isArray(body) ? Promise.all(body.map(one)) : one(body);
  };
  const stats = () => {
    const t = cfg.now(); st.win = st.win.filter((w) => t - w[0] < 60_000);
    const per = names(), up = st.win.filter((w) => w[3] === "up").length;
    for (const w of st.win) { const k = w[2]; per[k] ??= { in: 0, up: 0, hit: 0, co: 0, loc: 0 }; per[k][w[3]]++; }
    return { at: new Date(t).toISOString(), ...st, win: undefined, queue: queue.length, inflight, upstreamPerSec60: +(up / 60).toFixed(2), clientPerSec60: +(st.win.filter((w) => w[3] === "in").length / 60).toFixed(2),
      gpaComplete: gpaC.stats(), perMethod60: per, labelBudget: Object.fromEntries([...lbk].map(([l, b]) => [l, { rate: b.rate, throttled: b.throttled }])), ws: { wanted: wsWanted(), up: wsp.up, healthy: wsHealthy(), confirmedSlot: wsp.confirmedSlot, confirmedAgeMs: wsp.confirmedAt ? t - wsp.confirmedAt : null, reconnects: wsp.reconnects, sigWatched: sigs.size, clockSlots: clockBySlot.size, clockNotes: wsp.clockNotes ?? 0, clockAgeMs: wsp.clockAt ? t - wsp.clockAt : null, clockSub: wsp.clockSub ?? null, gpa: { ...gpaStat, keys: gpaSup.size }, acct: { live: [...accts.values()].filter((e) => e.seeded).length, subscribed: accts.size, ...acctStat }, sigNotifs: wsp.notifs, sigAudit: { ...sigAudit }, lastErr: wsp.lastErr }, features: { ...feat }, upstreams: ups.map((u) => ({ host: hostOf(u.url), keyed: !!u.keyed, rate: u.rate, calls: u.calls, n429: u.n429, nErr: u.nErr, away: [...u.away].filter(([, a]) => a.ms && a.n).map(([m, a]) => ({ method: m, s: Math.max(0, Math.round((a.until - t) / 1000)) })), down: t < u.downUntil, paused: t < u.pauseUntil, why: u.why, labels: u.labels ? [...u.labels] : "all" })), cfg: { rate: cfg.rate, methodRate: cfg.methodRate, inflight: cfg.maxInflight, sockets: cfg.maxSockets } };
  };
  const server = http.createServer((req, res) => {
    if (req.method === "GET" && req.url === "/stats") { res.setHeader("content-type", "application/json"); res.end(JSON.stringify(stats())); return; }
    if (req.method === "GET" && req.url === "/health") { res.end("ok\n"); return; }
    if (req.method !== "POST") { res.statusCode = 405; res.end(); return; }
    const label = (req.url ?? "/").split("?")[0].replace(/^\/+/, "") || "other";
    const ch = []; req.on("data", (c) => ch.push(c)); req.on("end", async () => {
      let body; try { body = JSON.parse(Buffer.concat(ch).toString("utf8")); } catch { res.statusCode = 400; res.end('{"error":"bad json"}'); return; }
      try { const out = await handle(label, body); res.setHeader("content-type", "application/json"); res.end(JSON.stringify(out)); } catch (e) { res.statusCode = 500; res.end(JSON.stringify({ error: String(e.message) })); }
    });
  });
  let featTimer = null, wdTimer = null;
  const listen = () => new Promise((r) => server.listen(cfg.port, "127.0.0.1", () => {
    loadFeatures(); wsApply();
    featTimer = setInterval(loadFeatures, 5000); wdTimer = setInterval(wsWatchdog, 2000); featTimer.unref?.(); wdTimer.unref?.();
    r();
  }));
  const close = () => { clearInterval(featTimer); clearInterval(wdTimer); clearTimeout(wsp.retryTimer); feat.ws = false; try { wsp.ws?.close(); } catch { /* */ } wsp.ws = null; server.close(); agent.destroy(); };
  return { cfg, server, stats, submit, handle, listen, close, feat, wsp, sigs, loadFeatures };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const g = makeGateway();
  await g.listen();
  g.cfg.log(`rpc-gateway on 127.0.0.1:${g.cfg.port}; upstreams ${g.stats().upstreams.map((u) => u.host + (u.keyed ? "(keyed)" : "")).join(", ")}; budget ${g.cfg.rate} req/s total, ${g.cfg.methodRate}/s per method, ${g.cfg.maxInflight} in flight, ${g.cfg.maxSockets} sockets`);
  const sf = env.GW_STATS_FILE;
  setInterval(() => { const s = g.stats(); g.cfg.log(`stats: clients ${s.clientPerSec60}/s, upstream ${s.upstreamPerSec60}/s, cache hits ${s.cacheHits}, coalesced ${s.coalesced}, local ${Object.values(s.local).reduce((a, b) => a + b, 0)}, ws ${s.ws.healthy ? "up" : "down"}, acct served ${s.ws.acct.served} missed ${s.ws.acct.missed}, queue ${s.queue}, 429 ${s.upstream429}, sockets opened ${s.socketsOpened}, expired ${s.expired}`); if (sf) { try { fs.writeFileSync(sf + ".tmp", JSON.stringify(s)); fs.renameSync(sf + ".tmp", sf); } catch {} } }, 60_000);
  for (const sg of ["SIGINT", "SIGTERM"]) process.on(sg, () => { g.cfg.log(`${sg}: stopping`); process.exit(0); });
}
