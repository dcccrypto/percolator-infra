#!/usr/bin/env node
// line-guard: one local websocket for one order server, fed by two nodes at once (28 Dec 2026: the paid node's line was open and refused every
// subscription; the servers call an open line good, never tried the other one, and traded nothing for 14 minutes). The servers' program stays as it is: `wssPaid` and `wss` name such ports.
//   * no line is chosen. Both are open and subscribed all the time, and what is news goes through at once, whichever line says it first, word for word. A line that is cut, silent, behind, full or refuses adds nothing; nothing waits for it.
//   * what is news? A slot: higher than the other line's, as long as that one moves. An account: a later slot than what was told, another state of the same slot, or that a line takes its own word back. The logs of a transaction: not told yet.
//   * a line that runs ahead (it jumps while the other one goes on step by step) is not believed until the other one is there too or stands still; what it says from there waits as long. No clock decides that, only the slots.
//   * the paid line subscribes to just what the server asks for. One with `programs: true` (the free node takes 250 subscriptions on a line, a server wants about 550) listens to our programs
//     instead and picks out the same accounts. Such a line does not tell when an account is closed, nor when the chain takes a change back.
//   * nothing is changed or made up. What nobody heard because both lines were away stays unheard, as without this program.
//   * one guard for each server. A server's second address is the next server's guard, without `l=`: whoever comes that way is a guest, and is let go when its own guard is well again (`home`, `turn`).
// GUARD_CFG: a JSON file { port, home?: the page of the guests' own guard, turn?: [mine, of how many], lines: [{ name, url, keyFile?, programs? }], accounts: [{ program, size }], logs: program }. `keyFile`: the key, put behind `url`; no address is ever logged or shown.
// GET / on the same port: health. Loopback only; it writes nothing, signs nothing and asks nothing over http. It needs `ws` and node.
import fs from "node:fs"; import http from "node:http"; import { Worker } from "node:worker_threads"; import * as ws from "ws"; const WebSocket = ws.default;
const Server = ws.WebSocketServer ?? WebSocket.Server, cfg = JSON.parse(fs.readFileSync(process.env.GUARD_CFG, "utf8")), now = Date.now, log = (...a) => console.log(new Date().toISOString(), ...a);
const /** a line that brought nothing new for so long is made anew */ DEAD_MS = cfg.deadMs ?? 10_000, /** one that was opened and answers nothing at all, not even a no: it has not heard the questions */ FIRST_MS = cfg.firstMs ?? 3000, OPEN_MS = 5000, /** refused: asked again after */ AGAIN_MS = cfg.againMs ?? 5000, /** slots that two good nodes may be apart */ NEAR = 8, /** new slots of one line in which the other had none: then that one stands still */ STILL = 10,
  /** a guest: its own guard is well for so long; the guards take turns; no news of a fill and no new account of his in this time; but after so long in any case */ HOME_MS = cfg.homeMs ?? 5000, TURN_MS = cfg.turnMs ?? 10_000, CALM_MS = cfg.calmMs ?? 5000, ANYWAY_MS = cfg.anywayMs ?? 120_000;

// ---- what the servers want ----
/** key -> the subscriptions of all clients to it. Accounts by their address, logs by the address they mention */
const accounts = new Map(), logs = new Map(), slots = new Set(), clients = new Set(); let nextId = 1;
/** the slot told last, and the highest one told since the two lines last agreed */ let top = 0, most = 0, from = null;
const put = (s, method, result) => { const w = s.c.w; if (w.readyState !== 1) return; if (w.bufferedAmount > 32e6) { log("a client does not read: its line is closed"); w.terminate(); return; } if (method === "logsNotification") s.c.busyAt = now(); w.send(JSON.stringify({ jsonrpc: "2.0", method, params: { result, subscription: s.id } })); };
/** account -> what was told of it: the slot, which line said it, all states told of that slot, the last 16 at all (`was`); `high`: up to this slot it was told by a line that was ahead */ const told = new Map(), WAS = 16;
function tellAccount(l, key, r, waited = false) {
  const v = accounts.get(key); if (!v) return; const t = told.get(key), slot = r.context.slot, own = l.last.get(key), x = r.value, is = `${x.lamports} ${x.owner} ${x.data[0]}`; l.last.set(key, slot);
  if (!t) { /* the server has read the account itself just after it asked for it: a line that is behind says older things */ if (slot < v.since - NEAR) return; } else { /* a line that is behind says what is known. One that goes back behind its own last word takes that back: the chain went on in another branch */ if (slot < t.slot && !(own > slot)) return;
    /* the same slot: a state told before is not told again, unless this very line has just said an earlier one after it. And a line that does not tell of a closed account knows nothing better */ if (slot === t.slot && ((t.all.has(is) && t.from !== l) || (t.closed && l.programs))) return; }
  /* what waited, or comes from a line that runs ahead, or in slots that such a line had taken: a state that is known already is an old one */ if (t && (waited || slot <= t.high) && t.was.has(is) && !(own > slot)) return;
  const was = t?.was ?? new Set(); was.delete(is); was.add(is); if (was.size > WAS) was.delete(was.values().next().value);
  told.set(key, { slot, from: l, closed: !x.lamports, was, high: t?.high ?? 0, all: t?.slot === slot ? t.all.add(is) : new Set([is]) }); for (const s of v) put(s, "accountNotification", r);
}
/** transaction (and slot and outcome: another branch of the chain can run it again) -> the clients that were told its logs */ const toldLogs = new Map();
/** `mention` unknown (a line that listens to the program): each client once, for a server looks at the signature only */
function tellLogs(mention, r) {
  const id = `${r.value.signature} ${r.context.slot} ${JSON.stringify(r.value.err)}`; let had = toldLogs.get(id); if (!had) toldLogs.set(id, (had = { at: now(), to: new Set() }));
  for (const s of mention ? (logs.get(mention) ?? []) : [...clients].flatMap((c) => [...c.subs.values()].find((x) => x.kind === "logs") ?? [])) if (!had.to.has(s.c)) { had.to.add(s.c); put(s, "logsNotification", r); }
}
setInterval(() => { for (const [k, x] of toldLogs) if (now() - x.at > 120_000) toldLogs.delete(k); }, 10_000);

// ---- the lines to the nodes ----
const lines = cfg.lines.map((x) => ({ ...x, url: x.url + (x.keyFile ? fs.readFileSync(x.keyFile, "utf8").trim() : ""), w: null, up: false, openedAt: 0, asked: new Map(), subs: new Map(), ids: new Map(), /** what it refused and is asked for again */ out: new Set(), slot: 0, slotAt: 0, heardAt: 0, /** its new slots since the other line had one */ run: 0, /** the other line's slot when this one said its last */ then: 0, /** it ran ahead */ odd: false, /** since it was opened: it has said anything; it has said a slot */ spoke: false, said: false, /** what it said from far ahead, until its slot is judged */ held: [], /** account -> the slot of its last word */ last: new Map(), wait: 200, drops: 0, refused: 0, why: "" })), other = (l) => lines.find((x) => x !== l);
/** once: what is asked for or there already is not asked for again */
const ask = (l, method, params, name) => { if (l.subs.has(name) || [...l.asked.values()].some((q) => q.name === name)) return; const id = nextId++; l.asked.set(id, { name, method, params }); l.w.send(JSON.stringify({ jsonrpc: "2.0", id, method, params })); };
const askAccount = (l, key) => ask(l, "accountSubscribe", [key, { encoding: "base64", commitment: "processed" }], `a:${key}`), askLogs = (l, key) => ask(l, "logsSubscribe", [{ mentions: [key] }, { commitment: "processed" }], `l:${key}`);
const drop = (l, name) => { l.out.delete(name); const sub = l.subs.get(name); if (sub === undefined) return; l.subs.delete(name); l.ids.delete(sub); if (l.up) l.w.send(JSON.stringify({ jsonrpc: "2.0", id: nextId++, method: name[0] === "a" ? "accountUnsubscribe" : "logsUnsubscribe", params: [sub] })); };
const wanted = (l, name) => l.programs || name === "slot" || (name[0] === "a" ? accounts : logs).has(name.slice(2));
function onSlot(l, r) {
  if (r.slot === l.slot) return; const y = other(l), jump = l.slot ? r.slot - l.slot : 0, step = y ? y.slot - l.then : 0, was = l.odd, back = l.said && jump < 0; l.slot = r.slot; l.slotAt = l.heardAt = now(); l.wait = 200; l.run++; l.then = y?.slot ?? 0; if (y) y.run = 0;
  const goes = !!y && y.up && y.slot > 0 && l.run < STILL; l.odd = goes && r.slot > Math.max(y.slot, most) + NEAR && (l.odd || jump > step + NEAR);
  // ahead is only what is ahead of all that was believed so far: a line that comes back on time is not, though the other one has just fallen behind. A leap is never believed on its own word, also not when the other one has just not said its next slot yet: only when it is there too or stands still
  // What waited is told when this line was the right one: the other one is gone or stands still. Did it come back, or did the two only meet again, then this one was wrong, and the other one has told all of it
  l.said = true; if (!l.odd) { const all = l.held.splice(0); if (!was || (!goes && !back)) for (const x of all) if (x.slot <= r.slot + NEAR) x.go(true); }
  if (l.odd || (goes && !y.odd && r.slot <= y.slot)) return;
  // the slot falls: a line that was ahead had been believed. What it told keeps its state, but not its slot: else the true news would look old until the chain is there
  if (r.slot < top - NEAR) for (const t of told.values()) if (t.slot > r.slot) { t.high = Math.max(t.high, t.slot); t.slot = r.slot; }
  top = r.slot; most = goes && Math.abs(top - y.slot) <= NEAR ? top : Math.max(most, top); from = l; for (const s of slots) put(s, "slotNotification", r);
}
function open(l) {
  const w = new WebSocket(l.url, { handshakeTimeout: OPEN_MS }); l.w = w; let over = false;
  const shut = (why) => { if (over) return; over = true; const good = l.up && now() - l.openedAt > 10_000; l.why = why; l.up = false; l.drops++; l.asked.clear(); l.subs.clear(); l.ids.clear(); l.out.clear(); l.last.clear(); l.said = false; l.held = []; w.terminate(); l.wait = good ? 200 : Math.min(l.wait * 2, l.programs ? 15_000 : 5_000); log(`line ${l.name}: ${why}; again in ${l.wait} ms`); setTimeout(() => open(l), l.wait); };
  l.shut = shut; w.on("error", (e) => shut(`error ${/\d{3}$/.exec(e.message)?.[0] ?? e.code ?? ""}`)); w.on("close", (c) => shut(`closed (${c})`));
  w.on("open", () => { if (over) return; l.up = true; l.spoke = false; l.openedAt = now(); ask(l, "slotSubscribe", [], "slot");
    if (l.programs) { for (const x of cfg.accounts) ask(l, "programSubscribe", [x.program, { encoding: "base64", commitment: "processed", filters: [{ dataSize: x.size }] }], `p:${x.program}:${x.size}`); askLogs(l, cfg.logs); } else { for (const k of accounts.keys()) askAccount(l, k); for (const k of logs.keys()) askLogs(l, k); } });
  w.on("message", (d) => { let j; try { j = JSON.parse(String(d)); } catch { return; } if (over) return; l.spoke = true;
    if (j.id !== undefined) { const q = l.asked.get(j.id); if (!q) return; l.asked.delete(j.id);
      // refused. No such address (anybody can name one): never again. Anything else (the line is full, its allowance is used up): asked again; what the other line says of it goes through meanwhile
      if (j.error || j.result === undefined) { if (j.error?.code === -32602) return; l.refused++; l.out.add(q.name); setTimeout(() => { if (over) return; if (wanted(l, q.name)) ask(l, q.method, q.params, q.name); }, AGAIN_MS); return; }
      l.out.delete(q.name); l.subs.set(q.name, j.result); l.ids.set(j.result, q.name); if (!wanted(l, q.name)) drop(l, q.name); return; }
    const name = l.ids.get(j.params?.subscription), r = j.params?.result; if (!name || !r) return; if (name === "slot") { onSlot(l, r); return; }
    l.heardAt = now(); const slot = r.context.slot, go = (waited) => { if (name[0] === "l") tellLogs(l.programs ? "" : name.slice(2), r); else if (name[0] === "a") tellAccount(l, name.slice(2), r, waited); else tellAccount(l, r.value.pubkey, { context: r.context, value: r.value.account }, waited); };
    // far beyond all that is believed: it waits until this line's slot is judged. Told, it would make the other line's true news look old; thrown away, it would be missing should this line be the right one
    if (slot > most + NEAR) { l.held.push({ slot, go }); if (l.held.length > 5000) l.held.shift(); return; } go(l.odd); });
}
setInterval(() => { for (const l of lines) if (l.up && (now() - Math.max(l.heardAt, l.openedAt) > DEAD_MS || (!l.spoke && now() - l.openedAt > FIRST_MS))) l.shut("no news"); }, 250);
setInterval(() => { for (const l of lines) if (l.w?.readyState === 1) l.w.ping(); }, 15_000);
lines.forEach(open);

// ---- the servers ----
/** well: its slot moves and it takes everybody. `ok`: every account that is wanted has a line that moves */
const moves = (l) => l.up && now() - l.slotAt < 3000 && !l.odd, health = () => ({ ok: lines.some((l) => moves(l) && !l.out.size) || (lines.length > 1 && lines.every(moves)), slot: top, used: from?.name ?? null, clients: clients.size, guests: [...clients].filter((c) => c.guest).length, accounts: accounts.size, lines: lines.map((l) => ({ name: l.name, open: l.up, well: moves(l) && !l.out.size, slot: l.slot, ahead: l.odd, ageMs: l.slotAt ? now() - l.slotAt : null, subs: l.subs.size, missing: l.out.size, drops: l.drops, refused: l.refused, why: l.why })) });
const web = http.createServer((q, r) => { r.setHeader("content-type", "application/json"); r.end(JSON.stringify(health())); });
new Server({ server: web }).on("connection", (w, q) => {
  const c = { w, subs: new Map(), guest: !/[?&]l=/.test(q.url), busyAt: now() }; clients.add(c); const none = (s) => { const [all, k] = s.kind === "account" ? [accounts, "a"] : [logs, "l"]; if (s.kind === "slot") { slots.delete(s); return; } const v = all.get(s.key); v?.delete(s); if (v?.size) return; all.delete(s.key); if (k === "a") { told.delete(s.key); lines.forEach((l) => l.last.delete(s.key)); } for (const l of lines) if (!l.programs) drop(l, `${k}:${s.key}`); };
  w.on("error", () => {}); w.on("close", () => { clients.delete(c); c.subs.forEach(none); });
  w.on("message", (d) => { let x; try { x = JSON.parse(String(d)); } catch { return; } if (x.id === undefined || x.id === null) return; const say = (y) => w.send(JSON.stringify({ jsonrpc: "2.0", id: x.id, ...y })), kind = /^(account|logs|slot)(Sub|Unsub)scribe$/.exec(x.method ?? "");
    if (!kind) { say({ error: { code: -32601, message: "line-guard: only slot, account and logs" } }); return; } if (kind[2] === "Unsub") { const s = c.subs.get(x.params?.[0]); if (s) { c.subs.delete(s.id); none(s); } say({ result: !!s }); return; }
    const key = kind[1] === "account" ? x.params?.[0] : kind[1] === "logs" ? x.params?.[0]?.mentions?.[0] : ""; if (typeof key !== "string" || (kind[1] === "account" && x.params[1]?.encoding !== "base64")) { say({ error: { code: -32602, message: "line-guard: not such a subscription" } }); return; }
    c.busyAt = now(); const s = { c, id: nextId++, kind: kind[1], key }; c.subs.set(s.id, s); say({ result: s.id }); if (s.kind === "slot") { slots.add(s); return; }
    const all = s.kind === "account" ? accounts : logs, v = all.get(key); if (v) { v.add(s); return; } all.set(key, Object.assign(new Set([s]), { since: top })); for (const l of lines) if (!l.programs && l.up) (s.kind === "account" ? askAccount : askLogs)(l, key); });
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
