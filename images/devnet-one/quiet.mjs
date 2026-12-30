// Which keeper has gone quiet? Two keepers of one kind cover each other, so a dead one is noticed by nobody until the other dies too. This asks the
// chain, not the keeper: the time of the newest transaction that names its address. Used inside the AWS task (stack.mjs) and from outside
// (aws/watch). Public addresses only. A transfer TO the address counts as a sign of life too: after funding one, look again an age later.

/** a keeper is quiet after this many seconds without a transaction while another of its kind has one younger than half of it */
export const QUIET_SEC = { saver: 600, helper: 1800 };
/** ... and after this many times as long it is said also when no other one of its kind signs (on a devnet with no position a saver has nothing to do) */
export const ALONE_TIMES = 4;

/** "saver:mac=<address>,helper:mac=<address>" -> [{role, name, pubkey}]. Throws on anything else */
export function parseKeepers(text) {
  const out = String(text ?? "").split(",").map((x) => x.trim()).filter(Boolean).map((x) => {
    const m = /^(saver|helper):([a-z0-9-]{1,20})=([1-9A-HJ-NP-Za-km-z]{32,44})$/.exec(x);
    if (!m) throw new Error(`not a keeper (role:name=address, role saver or helper): ${x.slice(0, 80)}`);
    return { role: m[1], name: m[2], pubkey: m[3] };
  });
  if (new Set(out.map((k) => k.pubkey)).size !== out.length) throw new Error("one address is named twice");
  return out;
}

/** -> the time in seconds of the newest transaction that names the address, or null if the node knows none */
export async function lastSeen(rpc, pubkey, timeoutMs = 15_000) {
  const r = await fetch(rpc, { method: "POST", headers: { "content-type": "application/json" }, signal: AbortSignal.timeout(timeoutMs),
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getSignaturesForAddress", params: [pubkey, { limit: 1, commitment: "confirmed" }] }) });
  if (!r.ok) throw new Error(`status ${r.status}`);
  const j = await r.json();
  if (!Array.isArray(j.result)) throw new Error(String(j.error?.message ?? "no answer").slice(0, 120));
  return j.result[0]?.blockTime ?? null;
}

/**
 * seen: [{role, name, pubkey, at}] with `at` in seconds: the newest transaction; null = none known; undefined = could not be asked.
 * -> what is wrong, as lines. A keeper that could not be asked is not judged and vouches for nobody.
 */
export function judgeQuiet(seen, nowSec, limits = QUIET_SEC) {
  const age = (k) => (k.at === undefined ? undefined : k.at === null ? Infinity : Math.max(0, nowSec - k.at));
  const said = (s) => (s === Infinity ? "nothing that the node knows of" : `nothing for ${Math.floor(s / 60)} min`);
  const out = [];
  for (const k of seen) {
    const a = age(k), limit = limits[k.role];
    if (a === undefined || a < limit) continue;
    const other = seen.find((o) => o !== k && o.role === k.role && age(o) !== undefined && age(o) <= limit / 2);
    if (other) out.push(`${k.role} ${k.name} (${k.pubkey.slice(0, 8)}) has signed ${said(a)} while ${other.name} signs`);
    else if (a >= limit * ALONE_TIMES) out.push(`${k.role} ${k.name} (${k.pubkey.slice(0, 8)}) has signed ${said(a)}, and no other ${k.role} covers it`);
  }
  return out;
}

/**
 * The watch that runs inside the task: ask, judge, say. A key that can not be asked keeps its last answer for `blindMs` (an older answer can only
 * make it look quieter, so after that it is not judged any more and it is said that nobody can tell).
 */
export function quietWatch({ keepers, rpc, ask = lastSeen, blindMs = 1_800_000, born = Date.now() }) {
  const state = new Map(keepers.map((k) => [k.pubkey, { at: undefined, ok: born }]));
  return async (now = Date.now()) => {
    await Promise.all(keepers.map(async (k) => {
      const s = state.get(k.pubkey);
      try { s.at = await ask(rpc, k.pubkey); s.ok = now; } catch { /* kept: judged again when the node answers */ }
    }));
    const seen = keepers.map((k) => { const s = state.get(k.pubkey); return { ...k, at: s.ok === now ? s.at : undefined }; });
    const blind = keepers.filter((k) => now - state.get(k.pubkey).ok >= blindMs);
    return [...judgeQuiet(seen, now / 1000), ...blind.map((k) => `${k.role} ${k.name}: the node has not said for ${Math.floor(blindMs / 60_000)} min whether it signs`)];
  };
}
