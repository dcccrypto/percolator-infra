#!/usr/bin/env node
// line-guard: one local websocket for one order server, fed by two nodes at once (28 Dec 2026: the paid node's line was open and refused every
// subscription; the servers call an open line good, never tried the other one, and traded nothing for 14 minutes). The servers' program stays as it is: `wssPaid` and `wss` name such ports.
//   * no line is chosen. Both are open and subscribed all the time, and what is news goes through at once, whichever line says it first, word for word. A line that is cut, silent, behind, full or refuses adds nothing; nothing waits for it.
//   * what is news? A slot: the highest that an open line says now, so it goes down when that line goes or falls back. An account: a later slot than what was told, another state of the same slot, or that the line that told it takes it back.
//     The logs of a transaction: not told yet. No clock and no line's past decides any of it: a node that says slots of the future is believed for as long as it says them.
//   * the last word on an account has the line that asked for it: when its own slot is well past what was told and it still says something else, that is told. So nothing stays wrong for good that only the other line said (a branch of the chain that was left).
//   * the paid line subscribes to just what the server asks for. One with `programs: true` (the free node takes 250 subscriptions on a line, a server wants about 550) listens to our programs
//     instead and picks out the same accounts. Such a line does not tell when an account is closed, nor when the chain takes a change back.
//   * nothing is changed or made up. What nobody heard because both lines were away stays unheard, as without this program.
//   * one guard for each server. A server's second address is the next server's guard, without `l=`: whoever comes that way is a guest, and is let go when its own guard is well again (`home`, `turn`).
// GUARD_CFG: a JSON file { port, home?: the page of the guests' own guard, turn?: [mine, of how many], lines: [{ name, url, keyFile?, programs? }], accounts: [{ program, size }], logs: program }. `keyFile`: the key, put behind `url`; no address is ever logged or shown.
// GET / on the same port: health. Loopback only; it writes nothing, signs nothing and asks nothing over http. It needs `ws` and node.
import fs from "node:fs"; import http from "node:http"; import { Worker } from "node:worker_threads"; import * as ws from "ws"; const WebSocket = ws.default;
const Server = ws.WebSocketServer ?? WebSocket.Server, cfg = JSON.parse(fs.readFileSync(process.env.GUARD_CFG, "utf8")), now = Date.now, log = (...a) => console.log(new Date().toISOString(), ...a);
const /** a line that brought nothing new for so long is made anew */ DEAD_MS = cfg.deadMs ?? 10_000, /** one that was opened and answers nothing at all, not even a no: it has not heard the questions */ FIRST_MS = cfg.firstMs ?? 3000, OPEN_MS = 5000, /** refused: asked again after */ AGAIN_MS = cfg.againMs ?? 5000, /** slots within which a line has told what happened, and a server has read an account that it asked for */ NEAR = 8,
  /** a guest: its own guard is well for so long; the guards take turns; no news of a fill and no new account of his in this time; but after so long in any case */ HOME_MS = cfg.homeMs ?? 5000, TURN_MS = cfg.turnMs ?? 10_000, CALM_MS = cfg.calmMs ?? 5000, ANYWAY_MS = cfg.anywayMs ?? 120_000;

// ---- what the servers want ----
/** key -> the subscriptions of all clients to it. Accounts by their address, logs by the address they mention */
const accounts = new Map(), logs = new Map(), slots = new Set(), clients = new Set(); let nextId = 1;
/** the slot told last */ let said = 0, from = null;
const put = (s, method, result) => { const w = s.c.w; if (w.readyState !== 1) return; if (w.bufferedAmount > 32e6) { log("a client does not read: its line is closed"); w.terminate(); return; } if (method === "logsNotification") s.c.busyAt = now(); w.send(JSON.stringify({ jsonrpc: "2.0", method, params: { result, subscription: s.id } })); };
/** account -> what was told of it last: slot, state, the connection it came `from` (or that said the same and would take it back), and the last 16 states told with their slots (`was`) */ const told = new Map(), WAS = 16;
function tellAccount(l, key, r) {
  const v = accounts.get(key); if (!v) return; const t = told.get(key), slot = r.context.slot, x = r.value, is = `${x.lamports} ${x.owner} ${x.data[0]}`; if (!l.programs) l.words.set(key, { is, r });
  if (!t) { /* the server has read the account itself just after it asked for it: a line that is behind says older things */ if (slot < v.since - NEAR) return; }
  else if (slot === t.slot && is === t.is) { if (!l.programs) t.from = l.w; return; }
  /* who told it may take it back (a lower slot: the chain went on in another branch) or say a state of that slot again. The other one: not what is older, not what was told already, and the line that does not tell of closed accounts not of the slot of the end */
  else if (t.from !== l.w && (slot < t.slot || t.was.get(is) === slot || (slot === t.slot && t.closed && l.programs))) return;
  tell(l, key, r, is);
}
function tell(l, key, r, is) {
  const slot = r.context.slot, was = told.get(key)?.was ?? new Map(); was.delete(is); was.set(is, slot); if (was.size > WAS) was.delete(was.keys().next().value);
  told.set(key, { slot, is, from: l.w, closed: !r.value.lamports, was }); for (const s of accounts.get(key)) put(s, "accountNotification", r);
}
/** transaction (and slot and outcome: another branch of the chain can run it again) -> the clients that were told its logs */ const toldLogs = new Map();
/** `mention` unknown (a line that listens to the program): each client once, for a server looks at the signature only */
function tellLogs(mention, r) {
  const id = `${r.value.signature} ${r.context.slot} ${JSON.stringify(r.value.err)}`; let had = toldLogs.get(id); if (!had) toldLogs.set(id, (had = { at: now(), to: new Set() }));
  for (const s of mention ? (logs.get(mention) ?? []) : [...clients].flatMap((c) => [...c.subs.values()].find((x) => x.kind === "logs") ?? [])) if (!had.to.has(s.c)) { had.to.add(s.c); put(s, "logsNotification", r); }
}
setInterval(() => { for (const [k, x] of toldLogs) if (now() - x.at > 120_000) toldLogs.delete(k); }, 10_000);

// ---- the lines to the nodes ----
const lines = cfg.lines.map((x) => ({ ...x, url: x.url + (x.keyFile ? fs.readFileSync(x.keyFile, "utf8").trim() : ""), w: null, up: false, openedAt: 0, asked: new Map(), subs: new Map(), ids: new Map(), /** what it refused and is asked for again */ out: new Set(), /** its slot now, as it said it; 0: no line */ slot: 0, r: null, /** account -> its last word on it, if it asked for just that account */ words: new Map(), /** the last one of the connection before: said again it is no sign of life */ past: 0, slotAt: 0, heardAt: 0, /** since it was opened: it has said anything */ spoke: false, wait: 200, drops: 0, refused: 0, why: "" }));
/** once: what is asked for or there already is not asked for again */
const ask = (l, method, params, name) => { if (l.subs.has(name) || [...l.asked.values()].some((q) => q.name === name)) return; const id = nextId++; l.asked.set(id, { name, method, params }); l.w.send(JSON.stringify({ jsonrpc: "2.0", id, method, params })); };
const askAccount = (l, key) => ask(l, "accountSubscribe", [key, { encoding: "base64", commitment: "processed" }], `a:${key}`), askLogs = (l, key) => ask(l, "logsSubscribe", [{ mentions: [key] }, { commitment: "processed" }], `l:${key}`);
const drop = (l, name) => { l.out.delete(name); const sub = l.subs.get(name); if (sub === undefined) return; l.subs.delete(name); l.ids.delete(sub); if (l.up) l.w.send(JSON.stringify({ jsonrpc: "2.0", id: nextId++, method: name[0] === "a" ? "accountUnsubscribe" : "logsUnsubscribe", params: [sub] })); };
const wanted = (l, name) => l.programs || name === "slot" || (name[0] === "a" ? accounts : logs).has(name.slice(2));
function onSlot(l, r) {
  if (r.slot === l.slot) return; /* it was silent or stood still: what it said before may not be its last word */ if (l.slot && r.slot > l.slot + NEAR) l.words.clear(); l.slot = r.slot; l.r = r; if (r.slot !== l.past) { l.slotAt = l.heardAt = now(); l.wait = 200; }
  const best = lines.reduce((x, y) => (y.slot > x.slot ? y : x)); if (best.slot !== said) { said = best.slot; from = best; for (const s of slots) put(s, "slotNotification", best.r); }
  for (const [key, x] of l.words) { const t = told.get(key); if (t?.is !== x.is && r.slot > (t?.slot ?? accounts.get(key).since) + NEAR) tell(l, key, x.r, x.is); }
}
function open(l) {
  const w = new WebSocket(l.url, { handshakeTimeout: OPEN_MS }); l.w = w; let over = false;
  const shut = (why) => { if (over) return; over = true; const good = l.up && now() - l.openedAt > 10_000; l.why = why; l.up = false; l.drops++; l.asked.clear(); l.subs.clear(); l.ids.clear(); l.out.clear(); l.past = l.slot || l.past; l.slot = l.slotAt = 0; l.words.clear(); w.terminate(); l.wait = good ? 200 : Math.min(l.wait * 2, l.programs ? 15_000 : 5_000); log(`line ${l.name}: ${why}; again in ${l.wait} ms`); setTimeout(() => open(l), l.wait); };
  l.shut = shut; w.on("error", (e) => shut(`error ${/\d{3}$/.exec(e.message)?.[0] ?? e.code ?? ""}`)); w.on("close", (c) => shut(`closed (${c})`));
  w.on("open", () => { if (over) return; l.up = true; l.spoke = false; l.openedAt = now(); ask(l, "slotSubscribe", [], "slot");
    if (l.programs) { for (const x of cfg.accounts) ask(l, "programSubscribe", [x.program, { encoding: "base64", commitment: "processed", filters: [{ dataSize: x.size }] }], `p:${x.program}:${x.size}`); askLogs(l, cfg.logs); } else { for (const k of accounts.keys()) askAccount(l, k); for (const k of logs.keys()) askLogs(l, k); } });
  w.on("message", (d) => { let j; try { j = JSON.parse(String(d)); } catch { return; } if (over) return; l.spoke = true;
    if (j.id !== undefined) { const q = l.asked.get(j.id); if (!q) return; l.asked.delete(j.id);
      // refused. No such address (anybody can name one): never again. Anything else (the line is full, its allowance is used up): asked again; what the other line says of it goes through meanwhile
      if (j.error || j.result === undefined) { if (j.error?.code === -32602) return; l.refused++; l.out.add(q.name); setTimeout(() => { if (over) return; if (wanted(l, q.name)) ask(l, q.method, q.params, q.name); }, AGAIN_MS); return; }
      l.out.delete(q.name); l.subs.set(q.name, j.result); l.ids.set(j.result, q.name); if (!wanted(l, q.name)) drop(l, q.name); return; }
    const name = l.ids.get(j.params?.subscription), r = j.params?.result; if (!name || !r) return; if (name === "slot") { onSlot(l, r); return; }
    l.heardAt = now(); if (name[0] === "l") tellLogs(l.programs ? "" : name.slice(2), r); else if (name[0] === "a") tellAccount(l, name.slice(2), r); else tellAccount(l, r.value.pubkey, { context: r.context, value: r.value.account }); });
}
setInterval(() => { for (const l of lines) if (l.up && (now() - Math.max(l.heardAt, l.openedAt) > DEAD_MS || (!l.spoke && now() - l.openedAt > FIRST_MS))) l.shut("no news"); }, 250);
setInterval(() => { for (const l of lines) if (l.w?.readyState === 1) l.w.ping(); }, 15_000);
lines.forEach(open);

// ---- the servers ----
/** well: its slot moves and it takes everybody. `ok`: there is such a line */
const moves = (l) => l.up && now() - l.slotAt < 3000, well = (l) => moves(l) && !l.out.size, health = () => ({ ok: lines.some(well), slot: said, used: from?.name ?? null, clients: clients.size, guests: [...clients].filter((c) => c.guest).length, accounts: accounts.size, lines: lines.map((l) => ({ name: l.name, open: l.up, well: well(l), slot: l.slot, ageMs: l.slotAt ? now() - l.slotAt : null, subs: l.subs.size, missing: l.out.size, drops: l.drops, refused: l.refused, why: l.why })) });
const web = http.createServer((q, r) => { r.setHeader("content-type", "application/json"); r.end(JSON.stringify(health())); });
new Server({ server: web }).on("connection", (w, q) => {
  const c = { w, subs: new Map(), guest: !/[?&]l=/.test(q.url), busyAt: now() }; clients.add(c); const none = (s) => { const [all, k] = s.kind === "account" ? [accounts, "a"] : [logs, "l"]; if (s.kind === "slot") { slots.delete(s); return; } const v = all.get(s.key); v?.delete(s); if (v?.size) return; all.delete(s.key); if (k === "a") { told.delete(s.key); for (const l of lines) l.words.delete(s.key); } for (const l of lines) if (!l.programs) drop(l, `${k}:${s.key}`); };
  w.on("error", () => {}); w.on("close", () => { clients.delete(c); c.subs.forEach(none); });
  w.on("message", (d) => { let x; try { x = JSON.parse(String(d)); } catch { return; } if (x.id === undefined || x.id === null) return; const say = (y) => w.send(JSON.stringify({ jsonrpc: "2.0", id: x.id, ...y })), kind = /^(account|logs|slot)(Sub|Unsub)scribe$/.exec(x.method ?? "");
    if (!kind) { say({ error: { code: -32601, message: "line-guard: only slot, account and logs" } }); return; } if (kind[2] === "Unsub") { const s = c.subs.get(x.params?.[0]); if (s) { c.subs.delete(s.id); none(s); } say({ result: !!s }); return; }
    const key = kind[1] === "account" ? x.params?.[0] : kind[1] === "logs" ? x.params?.[0]?.mentions?.[0] : ""; if (typeof key !== "string" || (kind[1] === "account" && x.params[1]?.encoding !== "base64")) { say({ error: { code: -32602, message: "line-guard: not such a subscription" } }); return; }
    c.busyAt = now(); const s = { c, id: nextId++, kind: kind[1], key }; c.subs.set(s.id, s); say({ result: s.id }); if (s.kind === "slot") { slots.add(s); return; }
    const all = s.kind === "account" ? accounts : logs, v = all.get(key); if (v) { v.add(s); return; } all.set(key, Object.assign(new Set([s]), { since: said })); for (const l of lines) if (!l.programs && l.up) (s.kind === "account" ? askAccount : askLogs)(l, key); });
});
/** the way home: the servers go to their first address again when a good line is closed, and only then. One at a time over all guards (each has its turn, and the second half of a turn is a pause), so that never two servers are between two lines */
let homeAt = 0; if (cfg.home) setInterval(async () => {
  const guests = [...clients].filter((c) => c.guest); if (!guests.length) { homeAt = 0; return; }
  const h = await fetch(cfg.home, { signal: AbortSignal.timeout(1000) }).then((r) => r.json()).catch(() => null); if (!h?.ok) { homeAt = 0; return; } homeAt ||= now(); const t = now();
  if (t - homeAt < HOME_MS || Math.floor(t / TURN_MS) % cfg.turn[1] !== cfg.turn[0] || t % TURN_MS > TURN_MS / 2) return;
  for (const c of guests) if (t - c.busyAt > CALM_MS || t - homeAt > ANYWAY_MS) { log("a guest's own guard is well again: its line here is closed"); c.w.close(); }
}, 500);
/** should this program itself hang, it is ended, and launchd starts it again: a line that is open and says nothing keeps its server waiting for two minutes */
const beat = new Int32Array(new SharedArrayBuffer(4)); setInterval(() => Atomics.add(beat, 0, 1), 500);
new Worker('const b = require("node:worker_threads").workerData; let was = -1; setInterval(() => { const x = Atomics.load(b, 0); if (x === was) process.kill(process.pid, "SIGKILL"); was = x; }, 5000);', { eval: true, workerData: beat }).unref();
web.listen(cfg.port, "127.0.0.1", () => log("line-guard on", cfg.port));
process.on("uncaughtException", (e) => { log("ended:", e.message); process.exit(1); });
