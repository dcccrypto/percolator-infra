/** Changes every byte of every account of a finished set-up, one at a time, and notes which rows of the read-back turn red. `node test/sweep.mjs` writes ROWS.md; rows.test.mjs asks that no row stays right whatever happens. */
import { writeFileSync } from "node:fs";
import { PublicKey } from "@solana/web3.js";
import { DATA_HEAD } from "../lib/loader.mjs";
import { accountsOf, rowsOf } from "../lib/verify.mjs";
import { PROGRAMS, account, bytes, d, names, plan } from "./finished.mjs";

const id = (r) => `${r.group} | ${r.what}`, other = new PublicKey(Buffer.alloc(32, 7)), small = names.filter((n) => !/ (tx|proposal) /.test(n) && !n.startsWith("d:"));
/** rows: row -> account -> what makes it red (Set of byte numbers, "gone", "owner"), for the first day and later; blind: account -> bytes that no row reads */
export function sweep() {
  const list = accountsOf(d), quiet = { upgrade: [], admin: [], guardian: [] }, look = (edit, first, more = {}) => rowsOf({ plan, d, list, all: list.map(([n]) => (n in edit ? edit[n] : account(n))), limits: quiet, waits: quiet, first, ...more });
  const reds = (edit, more) => { const b = look(edit, false, more), a = b.some((r) => r.moved) ? look(edit, true, more) : b; /* the first day differs only where something may have moved */ return { first: a.filter((r) => !r.ok).map(id), later: b.filter((r) => !r.ok).map(id), told: b.filter((r) => r.moved).map(id) }; };
  const rows = new Map(look({}, true).map((r) => [id(r), { first: {}, later: {}, told: {} }])), blind = {}, noCode = Object.fromEntries(PROGRAMS.map((n) => [`d:${n}`, null])); // hashing six programs for every byte would take an hour
  const skip = new Set(reds(noCode).later), note = (r, n, what, all) => { for (const day of ["first", "later", "told"]) for (const k of r[day]) if (all || !skip.has(k)) (rows.get(k)[day][n] ??= new Set()).add(what); }, seen = (r) => r.told.length > 0 || [...r.first, ...r.later].some((k) => !skip.has(k));
  for (const n of small) {
    const a = account(n), flip = (from, to, f) => reds({ ...noCode, [n]: bytes(n, from, a.data.subarray(from, to).map((v) => v ^ f)) }); blind[n] = [];
    for (const [what, e] of Object.entries({ gone: null, owner: { ...a, owner: other }, empty: { ...a, data: Buffer.alloc(0) } })) note(reds({ ...noCode, [n]: e }), n, what);
    if (n !== "registry" && n !== "relayRoot") for (let i = 0; i + 8 <= a.data.length; i += 8) if (a.data.readBigUInt64LE(i) !== 0n) note(reds({ ...noCode, [n]: bytes(n, i, Buffer.alloc(8)) }), n, `0 in ${i}-${i + 7}`);
    if (a.data.length >= 72) note(reds({ [n]: bytes(n, 40, d.setupKey.toBuffer()) }), n, "the set-up key in it", true); // with the programs there: that row asks for all accounts
    const byte = (i) => { const r = flip(i, i + 1, 0xff); note(r, n, i); if (!seen(r)) { const q = flip(i, i + 1, 1); note(q, n, i); if (!seen(q)) blind[n].push(i); } };
    // free places in the two long lists: 64 bytes at a time, and one by one where that shows anything
    for (let i = 0; i < a.data.length; i += 64) { const to = Math.min(i + 64, a.data.length), free = a.data.length > 2000 && a.data.subarray(i, to).every((v) => v === 0) && !seen(flip(i, to, 0xff)) && !seen(flip(i, to, 1)); for (let j = i; j < to; j++) if (free) blind[n].push(j); else byte(j); }
  }
  for (const p of PROGRAMS) { const n = `d:${p}`, a = account(n), at = DATA_HEAD + 5000, cases = { gone: null, "upgrade key": bytes(n, 13, other.toBuffer()), "one byte of the code": bytes(n, at, [a.data[at] ^ 1]), "one byte longer": { ...a, data: Buffer.concat([a.data, Buffer.alloc(1)]) }, "last byte gone": { ...a, data: a.data.subarray(0, -1) } };
    for (const [what, e] of Object.entries(cases)) note(reds({ [n]: e }), n, what, true); }
  for (const n of ["upgrade", "admin", "guardian"]) { note(reds(noCode, { limits: { ...quiet, [n]: ["a limit"] } }), n, "a spending limit"); note(reds(noCode, { waits: { ...quiet, [n]: null } }), n, "proposals unreadable"); note(reds(noCode, { waits: { ...quiet, [n]: ["9 (Approved)"] } }), n, "a signed proposal"); }
  for (const v of rows.values()) for (const day of Object.values(v)) for (const s of Object.values(day)) for (const w of [...s]) if (/^0 in /.test(w) && s.has(Number(w.match(/in (\d+)/)[1]))) s.delete(w); // said by its bytes
  return { rows, blind };
}
export const ranges = (set) => { const nums = [...set].filter((v) => typeof v === "number").sort((a, b) => a - b), out = []; for (const v of nums) { const l = out.at(-1); if (l && l[1] === v - 1) l[1] = v; else out.push([v, v]); } return [...[...set].filter((v) => typeof v === "string"), ...(out.length ? [`bytes ${out.map(([a, b]) => (a === b ? a : `${a}-${b}`)).join(", ")}`] : [])].join("; "); };
const say = (m) => Object.entries(m).map(([n, s]) => `${n}: ${ranges(s)}`).join(" / ") || "NOTHING", table = (head, body) => `| ${head.join(" | ")} |\n|${head.map(() => "---").join("|")}|\n${body.map((r) => `| ${r.join(" | ")} |`).join("\n")}\n`;
export function text({ rows, blind }) {
  return `# What makes each check of the read-back red\n\nMade by \`node test/sweep.mjs\`; \`npm test\` makes it again and compares. On the accounts of a finished set-up every byte of every account was changed, one at a time; every number was set to 0; the set-up key was written into every account; every account was taken away, emptied and given to another program.\nA row is red on the first day and later at the changes named here. "Told": the row stays right and says that its number moved.\n\n${table(["part", "check", "red on the first day", "red later", "only told later"], [...rows].map(([k, v]) => [k, say(v.first), say(v.later) === say(v.first) ? "the same" : say(v.later), say(v.told) === "NOTHING" ? "" : say(v.told)]))}
## Bytes that no check reads\n\n${table(["account", "bytes in all", "not read", "what they are"], Object.entries(blind).filter(([, l]) => l.length).map(([n, l]) => [n, account(n).data.length, ranges(new Set(l)), UNREAD[n] ?? "?"]))}`;
}
/** what the bytes are that no row reads, looked up in the programs */
const UNREAD = {
  relayRoot: "version and bump, free bytes, 55 free places for feeds (none is used while the count is 0)", pushRoot: "version and bump, free bytes", dex: "bump; that the money may be frozen by its maker (USDC can)", dexVault: "address behind a 'nobody' (the 'nobody' is read), rent mark, amount for a delegate that is not there", money: "as in dexVault",
  set: "version, free bytes; the parameters before the last change; the change that waits (that there is none is read); since when each key counts (all three post before the market is made); free places (that none is live is read)",
  feed: "price, time and posts of the keys, new every second (the run checks them before the market); the change that waits (that there is none is read); version, free bytes", launcherCfg: "version, free bytes", registry: "version, free places (none is used while the count is 0)", record: "bump of the fee account; the launcher's mark 'verified' and the relay's bump, both 0 until somebody asks for that mark (`Activate`, no part of the set-up); sums paid out, slot of the launch, free bytes",
  market: "free byte; the lowest bytes of cap and price (too small to leave their limits); what trading moves: funding, open interest, positions, profits, rewards; the numbers of an ended market (that it runs is read)", receipt: "version, slots of the last deposit and of a payout under way (the amount under way is read)", relayCfg: "version, slots, counters and average that the relay writes at each price, free bytes",
  pool: "version, free bytes; margin and positions, which trading moves", seatPortfolio: "as in pool", bufPool: "bump, free bytes", riskCfg: "bump; the pool's own memory: step of its limit, reports, last target", seat: "bump; a waiting order and its time; the end of each trading key (that there is no key is read)", seatRecord: "bump, version, side and size, which trading moves",
  upgrade: "its birth key, numbers of the proposals (they are read one by one), bump, unused end", admin: "as in upgrade; after the end stands what is left of the set-up key", guardian: "as in upgrade" };
if (process.argv[1]?.endsWith("sweep.mjs")) { const t = Date.now(); writeFileSync(process.argv[2] ?? new URL("ROWS.md", import.meta.url), text(sweep())); console.log((Date.now() - t) / 1000, "s"); }
