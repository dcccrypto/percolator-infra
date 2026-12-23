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

const env = process.env, num = (n, d) => (env[n] !== undefined && env[n] !== "" ? Number(env[n]) : d);
// u64 values above 2^53 (rentEpoch 18446744073709551615, lamports, slots) must reach the client digit for digit: a plain JSON.parse + stringify turns them into 1.8446744073709552e19 (solana CLI fails on it; 22 Dec 10:14Z).
// The reviver sees the source text of every number: any number whose shortest JS rendering differs from its source is kept as raw JSON text.
const keepBigNumbers = (_k, v, ctx) => (typeof v === "number" && ctx?.source !== undefined && String(v) !== ctx.source ? JSON.rawJSON(ctx.source) : v);
export function makeGateway(opts = {}) {
  const cfg = {
    port: opts.port ?? num("GW_PORT", 8798),
    // "url" or "url;rate=1.6;labels=a,b;methods=x,y" per upstream, '|'-separated. First = primary (keepers, pushers, sends). rate = sustained req/s of that upstream's OWN limiter
    // (api.devnet.solana.com and devnet.rpcpool.com are ONE backend: list only one of them). labels / methods restrict what may be sent there (a lagging node must never serve a keeper).
    upstreams: opts.upstreams ?? (env.GW_UPSTREAMS ?? "https://api.devnet.solana.com").split("|").map((s) => s.trim()).filter(Boolean),
    upstreamFile: opts.upstreamFile ?? env.GW_UPSTREAM_FILE, // optional file with more (keyed) upstreams, comma separated, appended LAST; never logged
    rate: opts.rate ?? num("GW_RATE", 1.6),                       // sustained upstream requests / s, all methods
    burst: opts.burst ?? num("GW_BURST", 3),
    methodRate: opts.methodRate ?? num("GW_METHOD_RATE", 1.2),  // sustained / s for one method
    maxInflight: opts.maxInflight ?? num("GW_INFLIGHT", 4),
    maxSockets: opts.maxSockets ?? num("GW_SOCKETS", 3),
    deadlineMs: opts.deadlineMs ?? num("GW_DEADLINE_MS", 40_000),
    upstreamTimeoutMs: opts.upstreamTimeoutMs ?? num("GW_UPSTREAM_TIMEOUT_MS", 12_000),
    ttl: { getLatestBlockhash: 1500, getSlot: 1000, getSignatureStatuses: 1200, getBlockHeight: 800, getGenesisHash: 3_600_000, getVersion: 3_600_000, getBlockTime: 600_000, getMinimumBalanceForRentExemption: 600_000, getEpochInfo: 5000,
      getAccountInfo: 600, getMultipleAccounts: 600, getBalance: 600, getTokenAccountBalance: 1000, getProgramAccounts: 20_000, getRecentPrioritizationFees: 5000, getRecentPerformanceSamples: 30_000, getFeeForMessage: 5000,
      ...(opts.ttl ?? {}) },
    labelPrio: { keeper: 1, rc: 1, relay: 1, pusher: 0, pusherb: 2, monitor: 2, indexer: 1, sampler: 3, bot: 4, ...(opts.labelPrio ?? {}) },
    methodRateOverride: { getProgramAccounts: 0.3, ...(opts.methodRateOverride ?? {}) },
    now: opts.now ?? Date.now, log: opts.log ?? ((l) => console.log(`${new Date().toISOString()} ${l}`)),
    batchMs: opts.batchMs ?? num("GW_BATCH_MS", 40),
    request: opts.request, // test seam: async (upstreamUrl, bodyString) => { status, text }
  };
  const mkUp = (spec, keyed = false) => {
    const [url, ...kv] = spec.split(";").map((x) => x.trim()), o = Object.fromEntries(kv.map((x) => x.split("=")).filter((x) => x.length === 2));
    const rate = Number(o.rate ?? cfg.rate);
    return { url, keyed, rate, burst: Math.max(1, Math.min(3, rate * 2)), n: Math.max(1, Math.min(3, rate)), last: cfg.now(), perM: new Map(), pauseUntil: 0, backoffMs: 0, downUntil: 0, why: "",
      labels: o.labels ? new Set(o.labels.split(",")) : null, methods: o.methods ? new Set(o.methods.split(",")) : null, calls: 0, n429: 0 };
  };
  let ups = cfg.upstreams.map((u) => mkUp(u));
  if (cfg.upstreamFile && fs.existsSync(cfg.upstreamFile)) for (const u of fs.readFileSync(cfg.upstreamFile, "utf8").trim().split(/[\s,]+/).filter(Boolean)) ups.push(mkUp(u + ";rate=1", true));
  const agent = new https.Agent({ keepAlive: true, maxSockets: cfg.maxSockets, maxFreeSockets: cfg.maxSockets, keepAliveMsecs: 30_000 });
  const st = { startedAt: new Date(cfg.now()).toISOString(), upstreamCalls: 0, upstream429: 0, upstreamErr: 0, socketsOpened: 0, cacheHits: 0, coalesced: 0, sent: 0, expired: 0, pausedMs: 0, batched: 0, byLabel: {}, win: [] };
  const win = (label, method, kind) => { st.win.push([cfg.now(), label, method, kind]); };
  const cache = new Map(), inflightKeys = new Map(), queue = [];
  let inflight = 0, timer = null;
  const defaultRequest = (url, body) => new Promise((resolve, reject) => {
    const u = new URL(url), mod = u.protocol === "https:" ? https : http;
    const req = mod.request({ hostname: u.hostname, port: u.port || (u.protocol === "https:" ? 443 : 80), path: u.pathname + u.search, method: "POST", agent: u.protocol === "https:" ? agent : undefined,
      headers: { "content-type": "application/json", "content-length": Buffer.byteLength(body) }, timeout: cfg.upstreamTimeoutMs }, (res) => {
      const ch = []; res.on("data", (c) => ch.push(c)); res.on("end", () => resolve({ status: res.statusCode, text: Buffer.concat(ch).toString("utf8") }));
    });
    req.on("socket", (s) => { if (!s.__gw) { s.__gw = 1; st.socketsOpened++; } });
    req.on("timeout", () => req.destroy(new Error("upstream timeout"))); req.on("error", reject); req.end(body);
  });
  const request = cfg.request ?? defaultRequest;

  const refill = (u) => {
    const t = cfg.now(), dt = Math.max(0, (t - u.last) / 1000); u.last = t;
    u.n = Math.min(u.burst, u.n + dt * u.rate);
    for (const b of u.perM.values()) b.n = Math.min(b.cap, b.n + dt * b.rate);
  };
  const bucket = (u, m) => { let b = u.perM.get(m); if (!b) { const rate = Math.min(u.rate, cfg.methodRateOverride[m] ?? cfg.methodRate); b = { n: Math.max(1, Math.min(rate, 3)), cap: Math.max(1, Math.min(rate * 2, 5)), rate }; u.perM.set(m, b); } return b; };
  const allowed = (u, q) => cfg.now() >= u.downUntil && cfg.now() >= u.pauseUntil && (!u.labels || u.labels.has(q.label)) && (!u.methods || u.methods.has(q.method)) && !(q.method === "sendTransaction" && u !== ups[0] && !u.methods?.has("sendTransaction")) && !q.tried?.has(u) && !(u.noGpaCtx && q.method === "getProgramAccounts" && q.params?.[1]?.withContext);
  const mprio = (m) => (m === "getSlot" || m === "getGenesisHash" || m === "getBlockHeight" || m === "getVersion" ? -20 : m === "sendTransaction" ? 0 : m === "simulateTransaction" || m === "getSignatureStatuses" || m === "getLatestBlockhash" ? 1 : m === "getProgramAccounts" ? 4 : 2);
  const score = (q) => (mprio(q.method) < -10 ? mprio(q.method) : (cfg.labelPrio[q.label] ?? 5) * 10 + mprio(q.method)) - (cfg.now() - q.at) / 2000;

  const pump = () => { if (timer) return; timer = setTimeout(() => { timer = null; run(); }, 40); };
  const run = () => {
    const t = cfg.now();
    for (let i = queue.length - 1; i >= 0; i--) if (t > queue[i].deadline) { const q = queue.splice(i, 1)[0]; st.expired++; q.done({ error: { code: -32005, message: `rpc-gateway: waited ${t - q.at} ms for the shared request budget (queue ${queue.length})` } }); }
    for (const u of ups) refill(u);
    queue.sort((a, b) => score(a) - score(b));
    for (let i = 0; i < queue.length && inflight < cfg.maxInflight; ) {
      const q = queue[i]; let hit = null;
      for (const u of ups.filter((x) => x.labels?.has(q.label)).concat(ups.filter((x) => !x.labels?.has(q.label)))) { if (!allowed(u, q)) continue; const b = bucket(u, q.method); if (u.n >= 1 && b.n >= 1) { hit = [u, b]; break; } }
      if (hit) { hit[0].n -= 1; hit[1].n -= 1; queue.splice(i, 1); dispatch(q, hit[0]); } else i++;
    }
    if (queue.length) pump();
  };
  const backoff = (u, why) => {
    st.upstream429++; u.n429++; u.backoffMs = Math.min(30_000, u.backoffMs ? u.backoffMs * 2 : 1500);
    const j = Math.round(u.backoffMs * (0.75 + Math.random() * 0.5)); u.pauseUntil = Math.max(u.pauseUntil, cfg.now() + j); st.pausedMs += j; u.n = 0;
    cfg.log(`upstream rate limited (${why}): everything for ${hostOf(u.url)} paused ${j} ms`);
  };
  const dispatch = async (q, u) => {
    inflight++;
    try {
      st.upstreamCalls++; u.calls++; win(q.label, q.method, "up");
      let res;
      try { res = await request(u.url, JSON.stringify({ jsonrpc: "2.0", id: 1, method: q.method, params: q.params })); } catch (e) { st.upstreamErr++; u.downUntil = cfg.now() + 5000; u.why = String(e.message).slice(0, 80); cfg.log(`upstream error ${hostOf(u.url)}: ${u.why}; down 5 s`); requeue(q, u); return; }
      if (res.status === 429 || (/max usage reached|rate limit/i.test(res.text.slice(0, 400)) && res.status >= 400)) {
        if (/max usage reached/i.test(res.text.slice(0, 400))) { u.downUntil = cfg.now() + 300_000; u.why = "max usage reached"; cfg.log(`upstream ${hostOf(u.url)} out of quota: down 300 s`); st.upstream429++; u.n429++; }
        else backoff(u, `${hostOf(u.url)} HTTP ${res.status}`);
        requeue(q); return;
      }
      if (res.status >= 500) { st.upstreamErr++; u.downUntil = cfg.now() + 3000; u.why = `HTTP ${res.status}`; requeue(q, u); return; }
      u.backoffMs = u.backoffMs > 400 ? u.backoffMs / 2 : 0;
      let j; try { j = JSON.parse(res.text, keepBigNumbers); } catch { st.upstreamErr++; q.done({ error: { code: -32603, message: "rpc-gateway: upstream sent invalid JSON" } }); return; }
      // an answer with neither result nor error (a proxy's own error body, an empty 200) must never reach a client as a success: it would crash `r.value.map` in the monitor (22 Dec 11:05Z). Treat it as an upstream failure and retry elsewhere.
      if (j === null || typeof j !== "object" || (j.result === undefined && !j.error)) { st.upstreamErr++; u.downUntil = cfg.now() + 3000; u.why = "answer without result or error"; cfg.log(`upstream ${hostOf(u.url)} sent an answer without result or error (${res.text.slice(0, 80).replace(/[\r\n]+/g, " ")}); down 3 s`); requeue(q, u); return; }
      // a proxy that drops `withContext` answers getProgramAccounts with a bare array: clients that asked for {context,value} would crash on it (monitor 22 Dec). Never use that upstream for such calls again; retry on another.
      if (q.method === "getProgramAccounts" && q.params?.[1]?.withContext && Array.isArray(j.result)) { u.noGpaCtx = true; cfg.log(`upstream ${hostOf(u.url)} ignores withContext on getProgramAccounts: not used for those calls`); requeue(q, u); return; }
      q.done(j.error ? { error: j.error } : { result: j.result });
    } finally { inflight--; pump(); }
  };
  const requeue = (q, u) => { if (u) (q.tried ??= new Set()).add(u); if (cfg.now() < q.deadline) { queue.push(q); pump(); } else { st.expired++; q.done({ error: { code: -32005, message: "rpc-gateway: deadline while retrying upstream" } }); } };
  const hostOf = (u) => { try { return new URL(u).host; } catch { return "?"; } };

  const READ_ONLY = (m) => /^get[A-Z]/.test(m) || m === "isBlockhashValid";
  const submit = (label, method, params) => new Promise((resolve) => {
    const lab = String(label || "other").slice(0, 24), st0 = (st.byLabel[lab] ??= {}); st0[method] = (st0[method] ?? 0) + 1; win(lab, method, "in");
    const t = cfg.now(), ttl = cfg.ttl[method], grp = ups.slice(1).some((u) => u.labels?.has(lab)) ? "S" : "P", key = READ_ONLY(method) ? grp + method + JSON.stringify(params ?? []) : null;
    if (key && ttl) { const c = cache.get(key); if (c && t - c.at < ttl) { st.cacheHits++; win(lab, method, "hit"); resolve(c.v); return; } }
    if (key) { const f = inflightKeys.get(key); if (f) { st.coalesced++; win(lab, method, "co"); f.push(resolve); return; } inflightKeys.set(key, []); }
    const done = (v) => {
      if (key) { if (ttl && v.result !== undefined) cache.set(key, { at: cfg.now(), v }); const w = inflightKeys.get(key) ?? []; inflightKeys.delete(key); for (const r of w) r(v); }
      if (method === "sendTransaction" && v.result !== undefined) { st.sent++; for (const k of [...cache.keys()]) if (/^[SP](getAccountInfo|getMultipleAccounts|getProgramAccounts|getBalance|getTokenAccountBalance)/.test(k)) cache.delete(k); }
      resolve(v);
    };
    // getAccountInfo calls that arrive within batchMs with the same options are ONE getMultipleAccounts upstream (the keepers read the accounts of a market one by one)
    if (method === "getAccountInfo" && typeof params?.[0] === "string" && cfg.batchMs > 0) {
      const bk = grp + JSON.stringify(params[1] ?? null); let b = abatch.get(bk);
      if (!b) { b = { items: [], label: lab, opts: params[1] ?? null }; abatch.set(bk, b); setTimeout(() => flushBatch(bk), cfg.batchMs); }
      b.items.push({ pk: params[0], done }); if (labScore(lab) < labScore(b.label)) b.label = lab;
      if (b.items.length >= 100) flushBatch(bk);
      return;
    }
    queue.push({ label: lab, method, params: params ?? [], at: t, deadline: t + cfg.deadlineMs, done }); pump();
  });
  const abatch = new Map();
  const labScore = (l) => cfg.labelPrio[l] ?? 5;
  const flushBatch = (bk) => {
    const b = abatch.get(bk); if (!b) return; abatch.delete(bk);
    const pks = [...new Set(b.items.map((i) => i.pk))], t = cfg.now(); st.batched += b.items.length;
    queue.push({ label: b.label, method: "getMultipleAccounts", params: b.opts ? [pks, b.opts] : [pks], at: t, deadline: t + cfg.deadlineMs, done: (v) => {
      for (const i of b.items) i.done(v.error ? v : { result: { context: v.result.context, value: v.result.value[pks.indexOf(i.pk)] ?? null } });
    } }); pump();
  };
  const handle = async (label, body) => {
    const one = async (r) => { const v = await submit(label, r.method, r.params); return v.error ? { jsonrpc: "2.0", id: r.id ?? null, error: v.error } : { jsonrpc: "2.0", id: r.id ?? null, result: v.result }; };
    return Array.isArray(body) ? Promise.all(body.map(one)) : one(body);
  };
  const stats = () => {
    const t = cfg.now(); st.win = st.win.filter((w) => t - w[0] < 60_000);
    const per = {}, up = st.win.filter((w) => w[3] === "up").length;
    for (const w of st.win) { const k = w[2]; per[k] ??= { in: 0, up: 0, hit: 0, co: 0 }; per[k][w[3]]++; }
    return { at: new Date(t).toISOString(), ...st, win: undefined, queue: queue.length, inflight, upstreamPerSec60: +(up / 60).toFixed(2), clientPerSec60: +(st.win.filter((w) => w[3] === "in").length / 60).toFixed(2),
      perMethod60: per, upstreams: ups.map((u) => ({ host: hostOf(u.url), keyed: !!u.keyed, rate: u.rate, calls: u.calls, n429: u.n429, down: t < u.downUntil, paused: t < u.pauseUntil, why: u.why, labels: u.labels ? [...u.labels] : "all" })), cfg: { rate: cfg.rate, methodRate: cfg.methodRate, inflight: cfg.maxInflight, sockets: cfg.maxSockets } };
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
  return { cfg, server, stats, submit, handle, listen: () => new Promise((r) => server.listen(cfg.port, "127.0.0.1", r)), close: () => { server.close(); agent.destroy(); } };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const g = makeGateway();
  await g.listen();
  g.cfg.log(`rpc-gateway on 127.0.0.1:${g.cfg.port}; upstreams ${g.stats().upstreams.map((u) => u.host + (u.keyed ? "(keyed)" : "")).join(", ")}; budget ${g.cfg.rate} req/s total, ${g.cfg.methodRate}/s per method, ${g.cfg.maxInflight} in flight, ${g.cfg.maxSockets} sockets`);
  const sf = env.GW_STATS_FILE;
  setInterval(() => { const s = g.stats(); g.cfg.log(`stats: clients ${s.clientPerSec60}/s, upstream ${s.upstreamPerSec60}/s, cache hits ${s.cacheHits}, coalesced ${s.coalesced}, queue ${s.queue}, 429 ${s.upstream429}, sockets opened ${s.socketsOpened}, expired ${s.expired}`); if (sf) { try { fs.writeFileSync(sf + ".tmp", JSON.stringify(s)); fs.renameSync(sf + ".tmp", sf); } catch {} } }, 60_000);
  for (const sg of ["SIGINT", "SIGTERM"]) process.on(sg, () => { g.cfg.log(`${sg}: stopping`); process.exit(0); });
}
