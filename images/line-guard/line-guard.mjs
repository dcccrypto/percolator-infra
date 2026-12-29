#!/usr/bin/env node
// line-guard: one local websocket for the order servers, fed by whichever node's line is well (28 Dec 2026: the paid node's line was open and refused every
// subscription; the servers call an open line good, never tried the other one, and traded nothing for 14 minutes). The servers' program stays as it is: `wssPaid` and `wss` name this port.
//   * the first line that is well is passed on, news by news, as the node said it. All lines stay open and subscribed, so going to the next one needs no new connection.
//   * a line is well when it is open, has taken every subscription, and its slot goes forward. Whether a slot is RIGHT is not judged: a line that is behind or ahead is passed on, as before.
//   * a line of the first kind subscribes to just what the servers ask for. One with `programs: true` (the free node takes 250 subscriptions on a line, a server wants about 550) listens to our programs
//     instead and picks out the same accounts. Such a line does not tell when an account is closed.
//   * the lines are never compared and nothing is changed, made up or held back: the servers get the words of the line in use, also when the other one says something else. At a change they also get
//     what the new line has said already and they were not told. What nobody heard while the line in use broke off for a moment stays unheard, as without this program.
// GUARD_CFG: a JSON file { port, lines: [{ name, url, keyFile?, programs? }], accounts: [{ program, size }], logs: program }. `keyFile`: the key, put behind `url`; no address is ever logged or shown.
// GET / on the same port: health. Loopback only; it writes nothing, signs nothing and asks nothing over http. It needs `ws` and node.
import fs from "node:fs"; import http from "node:http"; import * as ws from "ws"; const WebSocket = ws.default;
const Server = ws.WebSocketServer ?? WebSocket.Server, cfg = JSON.parse(fs.readFileSync(process.env.GUARD_CFG, "utf8")), now = Date.now, log = (...a) => console.log(new Date().toISOString(), ...a);
const STALE_MS = cfg.staleMs ?? 3000, /** a line that was good and broke off may come back in this time before the next one is taken: the paid line is the faster one */ GRACE_MS = cfg.graceMs ?? 1500,
  /** the better line is taken again after so long without a fault */ BACK_MS = cfg.backMs ?? 20_000, TAKE_MS = 6000, OPEN_MS = 5000, DEAD_MS = 10_000, MOST_KEPT = 50_000;

// ---- what the servers want ----
/** key -> the subscriptions of all clients to it. Accounts by their address, logs by the address they mention */
const accounts = new Map(), logs = new Map(), slots = new Set(), clients = new Set(); let nextId = 1;
/** key -> the last news that the servers were told; signatures whose logs they were told */ const told = new Map(), toldLogs = new Map();
const put = (s, method, result) => { const w = s.c.w; if (w.readyState !== 1) return; if (w.bufferedAmount > 32e6) { log("a client does not read: its line is closed"); w.terminate(); return; } w.send(JSON.stringify({ jsonrpc: "2.0", method, params: { result, subscription: s.id } })); };
const tellAccount = (key, r) => { const v = accounts.get(key); if (!v) return; told.set(key, r); for (const s of v) put(s, "accountNotification", r); };
/** `mention` unknown (a line that listens to the program): each client once, for a server looks at the signature only */
const tellLogs = (mention, r) => { toldLogs.set(r.value.signature, now()); if (mention) { for (const s of logs.get(mention) ?? []) put(s, "logsNotification", r); return; } for (const c of clients) { const s = [...c.subs.values()].find((x) => x.kind === "logs"); if (s) put(s, "logsNotification", r); } };
setInterval(() => { for (const [k, t] of toldLogs) if (now() - t > 60_000) toldLogs.delete(k); }, 10_000);

// ---- the lines to the nodes ----
const lines = cfg.lines.map((x) => ({ ...x, url: x.url + (x.keyFile ? fs.readFileSync(x.keyFile, "utf8").trim() : ""), w: null, up: false, /** it has taken all that was asked when it opened */ whole: false, first: 0, openedAt: 0, asked: new Map(), subs: new Map(), ids: new Map(), slot: 0, slotAt: 0, wellSince: 0, kept: new Map(), said: [], wait: 200, drops: 0, refused: 0, why: "" }));
let at = 0, /** since when the line in use is not well */ illAt = 0, changes = 0;
const well = (l) => l.up && l.whole && now() - l.slotAt < STALE_MS;
const ask = (l, method, params, name) => { const id = nextId++; l.asked.set(id, { name, method, params, at: now() }); l.w.send(JSON.stringify({ jsonrpc: "2.0", id, method, params })); };
const askAccount = (l, key) => ask(l, "accountSubscribe", [key, { encoding: "base64", commitment: "processed" }], `a:${key}`), askLogs = (l, key) => ask(l, "logsSubscribe", [{ mentions: [key] }, { commitment: "processed" }], `l:${key}`);
const drop = (l, name) => { const sub = l.subs.get(name); if (sub === undefined) return; l.subs.delete(name); l.ids.delete(sub); if (l.up) l.w.send(JSON.stringify({ jsonrpc: "2.0", id: nextId++, method: name[0] === "a" ? "accountUnsubscribe" : "logsUnsubscribe", params: [sub] })); };
function open(l) {
  const w = new WebSocket(l.url, { handshakeTimeout: OPEN_MS }); l.w = w; let over = false;
  const shut = (why) => { if (over) return; over = true; const good = l.up && now() - l.openedAt > 10_000; l.why = why; l.up = l.whole = false; l.drops++; l.asked.clear(); l.subs.clear(); l.ids.clear(); l.slotAt = 0; w.terminate(); l.wait = good ? 200 : Math.min(l.wait * 2, l.programs ? 15_000 : 5_000); log(`line ${l.name}: ${why}; again in ${l.wait} ms`); setTimeout(() => open(l), l.wait); choose(); };
  l.shut = shut; w.on("error", (e) => shut(`error ${/\d{3}$/.exec(e.message)?.[0] ?? e.code ?? ""}`)); w.on("close", (c) => shut(`closed (${c})`));
  w.on("open", () => { if (over) return; l.up = true; l.openedAt = now(); l.kept.clear(); l.said = []; ask(l, "slotSubscribe", [], "slot");
    if (l.programs) { for (const x of cfg.accounts) ask(l, "programSubscribe", [x.program, { encoding: "base64", commitment: "processed", filters: [{ dataSize: x.size }] }], `p:${x.program}:${x.size}`); askLogs(l, cfg.logs); } else { for (const k of accounts.keys()) askAccount(l, k); for (const k of logs.keys()) askLogs(l, k); } l.first = l.asked.size; for (const q of l.asked.values()) q.first = true; });
  w.on("message", (d) => { let j; try { j = JSON.parse(String(d)); } catch { return; } if (over) return;
    if (j.id !== undefined) { const q = l.asked.get(j.id); if (!q) return; const mine = q.first;
      // no such address (anybody can name one): that says nothing about the line. A line that refuses anything else, at its opening or later (it is full, its allowance is used up), is ended when another one is well: whoever was refused would hear nothing. Else it is asked again, the rest goes on
      if (j.error || j.result === undefined) { l.asked.delete(j.id); if (mine && !--l.first) l.whole = true; if (j.error?.code === -32602) return; l.refused++;
        if (lines.some((x) => x !== l && x.wellSince)) { shut(`refused a subscription (${j.error?.code})`); return; }
        const [kind, key] = [q.name[0], q.name.slice(2)]; setTimeout(() => { if (!over && (l.programs || q.name === "slot" || (kind === "a" ? accounts : logs).has(key))) ask(l, q.method, q.params, q.name); }, 1000); return; }
      l.asked.delete(j.id); if (mine && !--l.first) l.whole = true;
      const [kind, key] = [q.name[0], q.name.slice(2)]; l.subs.set(q.name, j.result); l.ids.set(j.result, q.name); if (!l.programs && ((kind === "a" && !accounts.has(key)) || (kind === "l" && !logs.has(key)))) drop(l, q.name); /* (nobody wants it any more) */ choose(); return; }
    const name = l.ids.get(j.params?.subscription), r = j.params?.result; if (!name || !r) return; const used = lines[at] === l;
    if (name === "slot") { if (r.slot > l.slot || now() - l.slotAt > DEAD_MS) { l.slot = r.slot; l.slotAt = now(); l.wait = 200; } if (used) for (const s of slots) put(s, "slotNotification", r); return; }
    if (name[0] === "l") { const m = l.programs ? "" : name.slice(2); l.said.push({ m, r, at: now() }); if (l.said.length > 500) l.said.shift(); if (used) tellLogs(m, r); return; }
    const key = name[0] === "a" ? name.slice(2) : r.value.pubkey, x = name[0] === "a" ? r : { context: r.context, value: r.value.account }; l.kept.delete(key); l.kept.set(key, x); if (l.kept.size > MOST_KEPT) l.kept.delete(l.kept.keys().next().value);
    if (used) tellAccount(key, x); });
}
/** the line in use stays while it is well. Else, after a moment, the first one that is; a better one is taken again when it has been well for a while */
function choose() {
  for (const l of lines) l.wellSince = well(l) ? l.wellSince || now() : 0; const l = lines[at], good = !!l.wellSince; if (good) illAt = 0; if (!good && !illAt) illAt = now();
  let to = lines.findIndex((x, i) => x.wellSince && (i === at || (i < at && good ? now() - x.wellSince > BACK_MS : !good))); if (to < 0 || to === at) return;
  if (!good && to > at && l.slotAt === 0 && now() - illAt < GRACE_MS && !/refused/.test(l.why)) return;
  log(`line ${lines[to].name} is used now, not ${l.name} (${good ? "well again" : l.why || "no new slot"})`); at = to; illAt = 0; changes++; caughtUp();
}
/** what the line that is used from now on has said already and the servers were not told: the one before was away. Of the same slot only when it is another state: an account can change twice in a slot, and
 *  should this line's be the first of the two, it says the second one itself */
const untold = (key, r) => { const t = told.get(key); return !t || r.context.slot > t.context.slot || (r.context.slot === t.context.slot && (r.value.data[0] !== t.value.data[0] || r.value.lamports !== t.value.lamports)); };
function caughtUp() { const l = lines[at]; for (const [key, r] of l.kept) if (accounts.has(key) && untold(key, r)) tellAccount(key, r); for (const s of l.said) if (now() - s.at < 30_000 && !toldLogs.has(s.r.value.signature)) tellLogs(s.m, s.r); }
setInterval(() => { for (const l of lines) if (l.up) { const late = !l.whole && [...l.asked.values()].some((q) => now() - q.at > TAKE_MS); if (late) l.shut("takes no subscription"); else if (now() - Math.max(l.slotAt, l.openedAt) > (lines.some((x) => x !== l && x.wellSince) ? DEAD_MS : 3 * DEAD_MS)) l.shut("no new slot"); } choose(); }, 250);
setInterval(() => { for (const l of lines) if (l.w?.readyState === 1) l.w.ping(); }, 15_000);
lines.forEach(open);

// ---- the servers ----
const health = () => ({ ok: !!lines[at].wellSince, used: lines[at].name, changes, clients: clients.size, accounts: accounts.size, lines: lines.map((l) => ({ name: l.name, open: l.up, well: !!l.wellSince, slot: l.slot, ageMs: l.slotAt ? now() - l.slotAt : null, subs: l.subs.size, drops: l.drops, refused: l.refused, why: l.why })) });
const web = http.createServer((q, r) => { r.setHeader("content-type", "application/json"); r.end(JSON.stringify(health())); });
new Server({ server: web }).on("connection", (w) => {
  const c = { w, subs: new Map() }; clients.add(c); const none = (s) => { const [all, k] = s.kind === "account" ? [accounts, "a"] : [logs, "l"]; if (s.kind === "slot") { slots.delete(s); return; } const v = all.get(s.key); v?.delete(s); if (v?.size) return; all.delete(s.key); if (k === "a") told.delete(s.key); for (const l of lines) if (!l.programs) drop(l, `${k}:${s.key}`); };
  w.on("error", () => {}); w.on("close", () => { clients.delete(c); c.subs.forEach(none); });
  w.on("message", (d) => { let x; try { x = JSON.parse(String(d)); } catch { return; } if (x.id === undefined || x.id === null) return; const say = (y) => w.send(JSON.stringify({ jsonrpc: "2.0", id: x.id, ...y })), kind = /^(account|logs|slot)(Sub|Unsub)scribe$/.exec(x.method ?? "");
    if (!kind) { say({ error: { code: -32601, message: "line-guard: only slot, account and logs" } }); return; } if (kind[2] === "Unsub") { const s = c.subs.get(x.params?.[0]); if (s) { c.subs.delete(s.id); none(s); } say({ result: !!s }); return; }
    const key = kind[1] === "account" ? x.params?.[0] : kind[1] === "logs" ? x.params?.[0]?.mentions?.[0] : ""; if (typeof key !== "string" || (kind[1] === "account" && x.params[1]?.encoding !== "base64")) { say({ error: { code: -32602, message: "line-guard: not such a subscription" } }); return; }
    const s = { c, id: nextId++, kind: kind[1], key }; c.subs.set(s.id, s); say({ result: s.id }); if (s.kind === "slot") { slots.add(s); return; }
    const all = s.kind === "account" ? accounts : logs, v = all.get(key); if (v) { v.add(s); return; } all.set(key, new Set([s])); for (const l of lines) if (!l.programs && l.up) (s.kind === "account" ? askAccount : askLogs)(l, key); });
});
web.listen(cfg.port, "127.0.0.1", () => log("line-guard on", cfg.port));
process.on("uncaughtException", (e) => { log("ended:", e.message); process.exit(1); });
