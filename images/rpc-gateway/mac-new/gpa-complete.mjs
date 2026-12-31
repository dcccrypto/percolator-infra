// gpa-complete: complete getProgramAccounts answers from a node whose lists can miss accounts (data-app-1224, 25 Dec 2026).
// Fact: Helius devnet left 4 of 95 accounts out of ~40 % of its lists, same slot, no error; reads by address (getMultipleAccounts) were right 24 of 24. The free node's lists are the reference, but it
// takes only ~0.4 lists/s. So: the list comes from the paid node, is compared with the accounts REMEMBERED for the same question (program + filters + dataSlice + encoding + commitment), and what is missing
// is read by address. An account is forgotten only when such a read, at the list's slot or later, says it is gone or no longer matches. The free node's list refreshes the memory every refreshMs.
//
// An answer is one moment of the chain (the monitor adds up money over it), so a repaired list is given out only if it is one:
//   a) every missing account reads, at a slot >= the list's, exactly as it was last seen at a slot <= the list's: it was the same at the list's slot -> list + those rows, at the list's slot
//   b) else, up to 100 accounts in all: all of them are read in ONE getMultipleAccounts -> that read's slot
//   c) else the list is asked for once more, then the free node is asked.
// Cost of one request beyond the list: at most maxExtraCalls reads by address (100 accounts each) per list, two lists; more missing than that = the free node answers. Nothing known to be incomplete is given out.
//
// The three ways to ask (paid, ref, single) are given by the gateway and answer { result } | { error }.
import crypto from "node:crypto";

const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
export const b58dec = (str) => { let n = 0n; for (const ch of str) { const v = B58.indexOf(ch); if (v < 0) return null; n = n * 58n + BigInt(v); } let hex = n.toString(16); if (hex.length % 2) hex = "0" + hex; const b = n === 0n ? Buffer.alloc(0) : Buffer.from(hex, "hex"); let z = 0; while (z < str.length && str[z] === "1") z++; return Buffer.concat([Buffer.alloc(z), b]); };
const only = (o, keys) => o && typeof o === "object" && !Array.isArray(o) && Object.keys(o).every((k) => keys.includes(k));
const nat = (n) => Number.isSafeInteger(n) && n >= 0;
const PER_CALL = 100;

/** what is asked, or null = a question this module does not repair (other encodings, unknown options or filters): the gateway then asks the free node, as before */
export function shapeOf(params) {
  if (!Array.isArray(params) || params.length !== 2 || typeof params[0] !== "string") return null;
  const [prog, o] = params;
  if (!only(o, ["commitment", "encoding", "filters", "dataSlice", "withContext", "minContextSlot"]) || o.encoding !== "base64") return null;
  if (o.commitment !== undefined && !["processed", "confirmed", "finalized"].includes(o.commitment)) return null;
  if (o.minContextSlot !== undefined && o.minContextSlot !== null && !nat(o.minContextSlot)) return null;
  if (o.filters !== undefined && o.filters !== null && !Array.isArray(o.filters)) return null;
  const slice = o.dataSlice ?? null;
  if (slice && !(only(slice, ["offset", "length"]) && nat(slice.offset) && nat(slice.length))) return null;
  const tests = [];
  for (const f of o.filters ?? []) {
    if (!f || typeof f !== "object" || Object.keys(f).length !== 1) return null;
    if (nat(f.dataSize)) { tests.push({ size: f.dataSize }); continue; }
    const m = f.memcmp; if (!only(m, ["offset", "bytes", "encoding"]) || !nat(m.offset)) return null;
    const enc = m.encoding ?? "base58"; let want = null;
    if (Array.isArray(m.bytes)) want = Buffer.from(m.bytes); else if (typeof m.bytes === "string" && enc === "base58") want = b58dec(m.bytes); else if (typeof m.bytes === "string" && enc === "base64") want = Buffer.from(m.bytes, "base64");
    if (!want) return null; tests.push({ offset: m.offset, want });
  }
  // the order of filters and the spelling of a memcmp do not change the question
  const canon = tests.map((t) => (t.want ? `m${t.offset}:${t.want.toString("hex")}` : `s${t.size}`)).sort();
  const commitment = o.commitment ?? "finalized";
  const opts = { encoding: "base64", commitment, ...(o.filters ? { filters: o.filters } : {}), ...(slice ? { dataSlice: slice } : {}), withContext: true };
  return { key: JSON.stringify([prog, canon, slice ? [slice.offset, slice.length] : null, "base64", commitment]), prog, tests, slice, commitment, opts, withContext: o.withContext === true, min: o.minContextSlot ?? 0 };
}
export const matches = (buf, tests) => tests.every((t) => (t.want ? buf.length >= t.offset + t.want.length && buf.subarray(t.offset, t.offset + t.want.length).equals(t.want) : buf.length === t.size));
/** an account read by address (whole data) as the list would show it, or null = it is not in the list */
export function rowOf(s, pubkey, acc) {
  if (!acc || acc.owner !== s.prog || !Array.isArray(acc.data)) return null;
  const buf = Buffer.from(acc.data[0], "base64"); if (!matches(buf, s.tests)) return null;
  const data = s.slice ? buf.subarray(s.slice.offset, s.slice.offset + s.slice.length).toString("base64") : acc.data[0];
  return { pubkey, account: { ...acc, data: [data, "base64"] } };
}
const sigOf = (row) => { const a = row.account; return crypto.hash("sha1", JSON.stringify([a.data?.[0], a.lamports, a.owner, a.executable]), "base64"); };
const byKey = (a, b) => (a.pubkey < b.pubkey ? -1 : a.pubkey > b.pubkey ? 1 : 0);
const retryable = (err) => err?.code === -32603 || err?.code === -32005; // no answer (the gateway's own codes: time, connection, 429, 5xx), not the node's verdict on the question
const behind = (err) => err?.code === -32016 || /minimum context slot/i.test(String(err?.message));

export function makeGpaComplete(o) {
  const cfg = { refreshMs: 60_000, softMs: 120_000, hardMs: 300_000, staleMs: 1_800_000, lateWaitMs: 10_000, staleCreditsADay: 300_000, refreshWaitMs: 120_000, refWaitMs: 3_000, paidWaitMs: 4_000, singleWaitMs: 4_000, retryMs: 400, badMs: 5_000, maxExtraCalls: 5, maxCallBytes: 8_000_000, maxKeys: 256, maxAccounts: 50_000, idleMs: 1_800_000, now: Date.now, log: () => {},
    ...Object.fromEntries(Object.entries(o.cfg ?? {}).filter(([, v]) => v !== undefined)) };
  const { now } = cfg, nap = (ms) => new Promise((r) => setTimeout(r, ms));
  /** key -> { refAt: when the free node was last asked and answered, refSlot: of what slot, floor: slot of the newest answer given (answers never go back in time while the paid node gives them), known: pubkey -> { slot, sig, space } as last seen } */
  const mem = new Map();
  let paidBad = 0; // no list is asked of the paid node before this time (it failed twice in a row)
  const st = { requests: 0, fromPaid: 0, fromRef: 0, first: 0, refreshes: 0, refreshFailed: 0, degraded: 0, errors: 0, paidLists: 0, refLists: 0, singleCalls: 0, singleKeys: 0, shortLists: 0, restored: 0, dropped: 0, wholeReads: 0, repeats: 0, refShort: 0, torn: 0, oldRef: { lists: 0, byLabel: {}, maxAgeS: 0, lastAt: null, lastLabel: null, lastAgeS: 0 }, maxExtraCallsSeen: 0, staleLists: 0, staleRefused: 0, staleCredits: 0, fallback: {} };

  const entry = (key) => {
    let e = mem.get(key);
    if (e) mem.delete(key); else e = { refAt: null, refSlot: 0, floor: 0, known: new Map(), refreshing: null, usedAt: 0 };
    mem.set(key, e); e.usedAt = now(); // newest last
    for (const [k, x] of mem) { if (mem.size <= cfg.maxKeys && now() - x.usedAt <= cfg.idleMs) break; if (k !== key) mem.delete(k); }
    return e;
  };
  const note = (e, row, slot) => { const had = e.known.get(row.pubkey); if (!had || slot >= had.slot) e.known.set(row.pubkey, { slot, sig: sigOf(row), space: Number(row.account.space ?? 0) }); };
  const listOf = (v) => {
    const r = v?.result; if (!r || !Array.isArray(r.value) || !nat(r.context?.slot)) return null;
    if (!r.value.every((x) => typeof x?.pubkey === "string" && Array.isArray(x.account?.data))) return null;
    return { slot: r.context.slot, context: r.context, rows: new Map(r.value.map((x) => [x.pubkey, x])) };
  };
  const give = (e, s, slot, context, rows) => { if (slot > e.floor) e.floor = slot; const value = [...rows].sort(byKey); return { result: s.withContext ? { context: { ...context, slot }, value } : value }; };

  const plan = (e, keys) => { // calls of at most 100 accounts and maxCallBytes
    const out = []; let part = [], bytes = 0;
    for (const k of keys) { const n = e.known.get(k)?.space ?? 0; if (part.length === PER_CALL || (part.length && bytes + n > cfg.maxCallBytes)) { out.push(part); part = []; bytes = 0; } part.push(k); bytes += n; }
    if (part.length) out.push(part); return out;
  };
  /** the accounts by address, every one at `min` or later: Map pubkey -> { acc, slot }, or null when that is not to be had */
  const readSingles = async (s, lab, parts, min, end, tally) => {
    const out = new Map();
    const one = async (keys) => {
      for (let i = 0; i < 2; i++) {
        if (i) await nap(cfg.retryMs);
        const left = Math.min(cfg.singleWaitMs, end - now()); if (left <= 0) return false;
        st.singleCalls++; st.singleKeys += keys.length; tally.n++;
        const v = await o.single(lab, [keys, { encoding: "base64", commitment: s.commitment, minContextSlot: min }], left), r = v?.result;
        if (r && Array.isArray(r.value) && r.value.length === keys.length && nat(r.context?.slot) && r.context.slot >= min) { keys.forEach((k, j) => out.set(k, { acc: r.value[j], slot: r.context.slot, context: r.context })); return true; }
        if (!r && !behind(v?.error) && !retryable(v?.error)) return false;
      }
      return false;
    };
    return (await Promise.all(parts.map(one))).every(Boolean) ? out : null;
  };

  /** -> an answer, or { why } (why "again" = ask for the list again) */
  const complete = async (e, s, lab, list, end, tally, isRef) => {
    for (const r of list.rows.values()) note(e, r, list.slot);
    const missing = [...e.known.keys()].filter((k) => !list.rows.has(k));
    if (!missing.length) return give(e, s, list.slot, list.context, list.rows.values());
    const refOnly = () => (missing.every((k) => (e.known.get(k)?.slot ?? 0) <= list.slot) ? give(e, s, list.slot, list.context, list.rows.values()) : { why: "accounts not confirmed" }); // the reference's own word, newer than all that was seen
    const parts = plan(e, missing); if (parts.length > cfg.maxExtraCalls) return isRef ? refOnly() : { why: "too many missing" };
    const got = await readSingles(s, lab, parts, list.slot, end, tally); if (!got) return isRef ? refOnly() : { why: "single reads failed" };
    const back = []; let changed = false;
    for (const [k, g] of got) {
      const row = rowOf(s, k, g.acc), had = e.known.get(k);
      if (!row) { if (had && had.slot <= g.slot) { e.known.delete(k); st.dropped++; } if (g.slot > e.floor) e.floor = g.slot; if (!isRef) changed = true; continue; } // gone: no list from before this read is taken any more
      back.push(row); if (!(had && had.slot <= list.slot && had.sig === sigOf(row))) changed = true; note(e, row, g.slot);
    }
    if (back.length) { if (isRef) st.refShort++; else st.shortLists++; }
    if (!changed) { st.restored += back.length; return give(e, s, list.slot, list.context, [...list.rows.values(), ...back]); }
    const all = [...list.rows.keys(), ...back.map((r) => r.pubkey)], whole = plan(e, all);
    if (!all.length) { const g = [...got.values()][0]; return give(e, s, g.slot, g.context, []); }
    if (whole.length === 1) {
      const w = await readSingles(s, lab, whole, list.slot, end, tally); if (!w) return isRef ? refOnly() : { why: "single reads failed" };
      const rows = []; let slot = 0, context = null;
      for (const [k, g] of w) { slot = g.slot; context = g.context; const row = rowOf(s, k, g.acc); if (row) { rows.push(row); note(e, row, slot); } else if ((e.known.get(k)?.slot ?? 0) <= slot) { if (e.known.delete(k)) st.dropped++; } }
      st.wholeReads++; st.restored += back.length; return give(e, s, slot, context, rows);
    }
    if (!isRef) return { why: "again" };
    st.torn++; st.restored += back.length; return give(e, s, list.slot, list.context, [...list.rows.values(), ...back]); // more than 100 accounts, and the free node itself left out some that changed: complete, but those rows are a little newer than the rest
  };

  const fromPaid = async (e, s, lab, end, tally = { n: 0, lists: 0 }) => {
    if (!o.paidUp() || now() < paidBad) return { why: "paid node down" };
    let why = "";
    for (let i = 0; i < 2; i++) {
      if (i) { st.repeats++; await nap(cfg.retryMs); }
      const left = Math.min(cfg.paidWaitMs, end - now()); if (left <= 0) return { why: "no time left" };
      st.paidLists++; tally.lists++; const floor = Math.max(e.floor, e.refSlot, s.min); // as it was when the list was asked for
      const v = await o.paid(lab, [s.prog, { ...s.opts, ...(s.min ? { minContextSlot: s.min } : {}) }], left), list = listOf(v);
      if (!list) { if (behind(v?.error)) { why = "behind"; continue; } why = "paid list failed"; if (!retryable(v?.error)) break; if (i) paidBad = now() + cfg.badMs; continue; }
      if (list.slot < floor) { why = "behind"; continue; }
      const r = await complete(e, s, lab, list, end, tally, false); st.maxExtraCallsSeen = Math.max(st.maxExtraCallsSeen, tally.n);
      if (r.why !== "again") return r; why = "changed under the read";
    }
    return { why };
  };
  /** the free node's list: remembers it, gives it out (with what it is itself missing) */
  const fromRef = async (e, s, lab, end, waitMs) => {
    const at = now(); st.refLists++;
    const v = await o.ref(lab, [s.prog, { ...s.opts, ...(s.min ? { minContextSlot: s.min } : {}) }], Math.min(waitMs, end - at)), list = listOf(v);
    if (!list) return { error: v?.error ?? { code: -32603, message: "rpc-gateway: the list node sent no list" } };
    if (list.rows.size > cfg.maxAccounts) { mem.delete(s.key); return give(e, s, list.slot, list.context, list.rows.values()); } // too many to remember: the free node answers every time
    const r = await complete(e, s, lab, list, end, { n: 0 }, true);
    if (r.why) return { error: { code: -32005, message: `rpc-gateway: list not complete (${r.why})` } };
    e.refAt = at; e.refSlot = list.slot; return r;
  };
  const refresh = (e, s) => {
    if (e.refreshing) return e.refreshing;
    const at = now(); st.refLists++;
    return (e.refreshing = o.ref("gpa-ref", [s.prog, s.opts], cfg.refreshWaitMs).then((v) => { const list = listOf(v); if (!list) { st.refreshFailed++; return null; } for (const r of list.rows.values()) note(e, r, list.slot); e.refAt = at; e.refSlot = list.slot; st.refreshes++; return list; }, () => { st.refreshFailed++; return null; }).finally(() => { e.refreshing = null; }));
  };

  const answer = async (lab, s, budgetMs) => {
    const end = now() + budgetMs, e = entry(s.key), age = e.refAt === null ? Infinity : now() - e.refAt; st.requests++;
    if (age <= cfg.softMs) {
      if (age >= cfg.refreshMs) refresh(e, s);
      const p = await fromPaid(e, s, lab, end); if (!p.why) { st.fromPaid++; return p; }
      st.fallback[p.why] = (st.fallback[p.why] ?? 0) + 1;
      const r = await fromRef(e, s, lab, end, budgetMs); if (r.error) st.errors++; else st.fromRef++; return r;
    }
    st.first++;
    // A reference not older than hardMs (staleMs for a label that only watches): the free node gets refWaitMs (nothing if it may not be asked within that). Its list in time is the answer, as before; else the paid list checked against what is remembered.
    // No reference, or an older one: only the free node's list is given out.
    if (age <= (o.long?.(lab) ? cfg.staleMs : cfg.hardMs) && o.paidUp()) {
      const asked = refresh(e, s); // one question per list, whoever waits; an answer after the wait still counts
      const list = (o.refWaitFor?.() ?? 0) <= cfg.refWaitMs ? await Promise.race([asked, nap(Math.min(cfg.refWaitMs, end - now()))]) : null;
      if (list && list.slot >= Math.max(s.min, e.floor)) { const r = await complete(e, s, lab, list, end, { n: 0 }, true); if (!r.why) { st.fromRef++; return r; } } // not older than what was asked for or already given
      const p = await stale(e, s, lab, end); if (!p.why) { st.fromPaid++; return p; }
      st.fallback[p.why] = (st.fallback[p.why] ?? 0) + 1;
    }
    const r = await fromRef(e, s, lab, end, age <= cfg.hardMs ? cfg.lateWaitMs : budgetMs); if (r.error) st.errors++; else st.fromRef++; return r;
  };
  // said out loud: every list answered on an old reference is counted, and a line is logged at once and then at most once a minute
  let saidAt = -Infinity, oldest = 0, since = {}, said = new Set();
  const sayOld = (lab, age) => {
    const o0 = st.oldRef, s = Math.round(age / 1000); o0.lists++; o0.byLabel[lab] = (o0.byLabel[lab] ?? 0) + 1; o0.maxAgeS = Math.max(o0.maxAgeS, s); o0.lastAt = new Date(now()).toISOString(); o0.lastLabel = lab; o0.lastAgeS = s;
    since[lab] = (since[lab] ?? 0) + 1; oldest = Math.max(oldest, s);
    const due = now() - saidAt >= 60_000;
    if (!due && said.has(lab)) return;
    cfg.log(`LIST ON AN OLD REFERENCE: ${Object.entries(since).map(([l, n]) => `${l} ${n}`).join(", ")} since the last such line, the oldest reference ${oldest} s; the free node has not renewed it`);
    if (due) { said = new Set(); saidAt = now(); }
    for (const l of Object.keys(since)) said.add(l); since = {}; oldest = 0;
  };
  /** the paid list while the reference is older than softMs. Past hardMs it is counted against a ceiling a day (credits: 10 a list, 1 a read by address) */
  let day = 0, spent = 0;
  const stale = async (e, s, lab, end) => {
    const age = now() - e.refAt, long = age > cfg.hardMs, d = Math.floor(now() / 86_400_000);
    if (d !== day) { day = d; spent = 0; }
    if (long && spent + 10 > cfg.staleCreditsADay) { st.staleRefused++; return { why: "ceiling for today" }; }
    if (long) spent += 10; // booked before the call, so many at once do not all pass
    const tally = { n: 0, lists: 0 }, p = await fromPaid(e, s, lab, end, tally);
    if (long) spent += 10 * tally.lists + tally.n - 10;
    st.staleCredits = spent;
    if (!p.why && age > cfg.softMs) { st.degraded++; if (long) st.staleLists++; sayOld(lab, age); }
    return p;
  };
  return { shape: shapeOf, answer, stats: () => ({ ...st, keys: mem.size, referenced: [...mem.values()].filter((e) => e.refAt !== null).length, accounts: [...mem.values()].reduce((n, e) => n + e.known.size, 0) }), cfg, mem };
}
