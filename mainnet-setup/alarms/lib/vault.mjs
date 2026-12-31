/**
 * Alarm 1: a vault holds less than the books say.
 *
 * The books of the launch Core are not one number. They are what its accounts record (percolator-lean rw/closed-dex,
 * Percolator/Core/Audit/Accounts.lean, `owedBy` and `VaultCovers`): every market of a DEX records pool + insurance + trading fees + buffer,
 * every portfolio free + locked money, and the sum is at most the tokens in the DEX's vault. Unpaid gains are not money and do not count.
 *
 * The books and the vault must be of one moment, or a shortfall can be hidden, and one can be shown that is not there. An exchange
 * with up to 99 accounts is read together with its vault in one question. A larger one is in the program's list, which carries its
 * slot; the vault is asked at the same time, and again until both answers are of one slot. When that does not happen the check
 * says it cannot tell. A shortfall counts when it stands three times in a row.
 */
import * as C from "../../clients/lean-clients.mjs";

export const TOKEN = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
const KINDS = [["dex", C.core.DEX_SIZE, C.core.MAGIC.DEX, C.core.parseDex], ["market", C.core.MARKET_SIZE, C.core.MAGIC.MARKET, C.core.parseMarket], ["portfolio", C.core.PORTFOLIO_SIZE, C.core.MAGIC.PORTFOLIO, C.core.parsePortfolio]];
const STEP = {
  short: "any guardian sets the price cap of every feed to 0 (price program, lowerCap 0: nothing new opens, closing goes on, withdrawals are NOT stopped). Then look at the vault on an explorer.",
  account: "look at the vault on an explorer. Frozen, or open to somebody else: set every price cap to 0 and tell Khubair.",
  sight: "no money step yet: the watcher may not see everything. Look at its node provider, and whether the program's layout changed.",
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** what an account of Core is, or null: an account with another size or marker records no money (that is also how the proof counts) */
export function read(data) {
  for (const [kind, size, magic, parse] of KINDS) {
    if (data.length !== size || data.readUInt32LE(0) !== magic) continue;
    return { kind, v: parse(data) }; // one that cannot be read must stop the check, not be left out of the sum
  }
  return null;
}
/** it carries one of our markers but has another size: this reader is out of date, and the books may be larger than it can see */
export const odd = (data) => data.length >= 4 && KINDS.some(([, size, magic]) => data.readUInt32LE(0) === magic && data.length !== size);
export function token(data) {
  if (data.length !== 165) return null;
  const key = (at) => data.subarray(at, at + 32).toString("hex");
  return { mint: key(0), owner: key(32), amount: data.readBigUInt64LE(64), delegate: data.readUInt32LE(72) !== 0, state: data[108], native: data.readUInt32LE(109) !== 0, closer: data.readUInt32LE(129) !== 0 };
}
export const owedBy = ({ kind, v }) => (kind === "market" ? v.realizedPool + v.insurance + v.rewardAccrued + v.buffer : kind === "portfolio" ? v.capital + v.totalLockedMm : 0n);
const money = (atoms, decimals) => { const s = atoms.toString().padStart(decimals + 1, "0"); return decimals ? `${s.slice(0, -decimals)}.${s.slice(-decimals)}` : s; };

const count = (d, pubkey, r) => { d.books += owedBy(r); if (r.kind === "market") d.markets.set(pubkey, { owed: owedBy(r), by: r.v.rentTo?.toBase58() }); else d.portfolios++; };

/** one look: every DEX of `core`, what it owes and what its vault holds. `seen`: accounts that any node has ever listed, shared between the nodes. */
async function look(node, cfg, seen, { oneCall = 99, tries = 8, gapMs = 50 } = {}) {
  for (let n = 0; ; n++) {
    const asked = [...seen.keys()], wide = [...new Set([...seen.values()].filter((s) => s.vault && s.wide).map((s) => s.vault))];
    // the vaults of the large exchanges, asked beside the list; a little later from try to try, since a list takes a node longer to begin
    const gap = [0, 1, 2, 4, 8, 0, 3, 6][n % 8] * gapMs, beside = () => (wide.length ? node.accounts(wide) : null);
    const [snap, paired] = await Promise.all([node.owned(cfg.core), gap ? sleep(gap).then(beside) : beside()]);
    const accounts = new Map(snap.list.map((a) => [a.pubkey, a])), listed = new Set(accounts.keys());
    // a node that leaves accounts out of its list makes the books look small: what any node had listed before this one was asked is read by name.
    // Only one that was there at an older slot than this list counts as left out: the other node may simply be a few slots ahead.
    const missing = asked.filter((k) => !listed.has(k)), leftOut = [];
    if (missing.length) {
      const got = await node.accounts(missing, { minContextSlot: snap.slot });
      got.list.forEach((a, i) => { if (a && a.owner === cfg.core && read(a.data)) { accounts.set(missing[i], a); if (seen.get(missing[i])?.slot < snap.slot) leftOut.push(missing[i]); } else seen.delete(missing[i]); });
    }
    const dexes = new Map(), rest = [], unread = [];
    const since = (k) => Math.min(seen.get(k)?.slot ?? Infinity, listed.has(k) ? snap.slot : Infinity);
    for (const [pubkey, a] of accounts) {
      const r = read(a.data);
      if (!r) { if (odd(a.data)) unread.push(pubkey); continue; }
      if (r.kind === "dex") { dexes.set(pubkey, { key: pubkey, vault: r.v.vault.toBase58(), authority: r.v.vault.toBuffer().toString("hex"), mint: r.v.quoteMint.toBuffer().toString("hex"), decimals: r.v.decimals, books: 0n, holds: 0n, markets: new Map(), portfolios: 0, members: [] }); seen.set(pubkey, { vault: r.v.vault.toBase58(), slot: since(pubkey) }); } else { rest.push([pubkey, r]); seen.set(pubkey, { slot: since(pubkey) }); }
    }
    for (const [pubkey, r] of rest) dexes.get(r.v.dex.toBase58())?.members.push([pubkey, r]);
    for (const d of dexes.values()) seen.get(d.key).wide = d.members.length > oneCall;
    // the vault of a large exchange as it was at the slot of the list, or undefined
    const atList = (d) => { const i = wide.indexOf(d.vault); return i >= 0 && paired.slot === snap.slot && (paired.latest ?? paired.slot) === snap.slot ? paired.list[i] : undefined; };
    if (n + 1 < tries && [...dexes.values()].some((d) => d.members.length > oneCall && atList(d) === undefined)) continue;

    const vault = (d, v) => { d.account = v && v.owner === TOKEN ? token(v.data) : null; d.holds = d.account?.amount ?? 0n; };
    // each small exchange whole within one question, as many to a question as fit, ours first: anybody can make exchanges by the hundred
    const questions = [];
    for (const d of [...dexes.values()].sort((a, b) => (cfg.dexes ?? []).includes(b.key) - (cfg.dexes ?? []).includes(a.key))) {
      if (d.members.length > oneCall) {
        // books of the list's slot: what was made after it and read by name is not part of them
        for (const [k, r] of d.members) if (listed.has(k) || leftOut.includes(k)) count(d, k, r);
        const v = atList(d);
        d.unsure = v === undefined;
        if (!d.unsure) vault(d, v);
        continue;
      }
      if (!questions.length || questions.at(-1).keys.length + 1 + d.members.length > 100) questions.push({ keys: [], held: [] });
      const q = questions.at(-1);
      q.held.push([d, q.keys.length]);
      q.keys.push(d.vault, ...d.members.map(([k]) => k));
    }
    for (const q of questions) {
      const { list } = await node.accounts(q.keys, { minContextSlot: snap.slot });
      for (const [d, at] of q.held) {
        d.members.forEach(([k], i) => { const a = list[at + 1 + i], r = a && a.owner === cfg.core ? read(a.data) : null; if (r && r.kind !== "dex" && r.v.dex.toBase58() === d.key) count(d, k, r); });
        vault(d, list[at]);
      }
    }
    return { dexes, slot: snap.slot, leftOut, unread };
  }
}

/** findings of one node. `memory.seen` lives across passes and is shared by the nodes. `unsure`: exchanges that could not be told this time. */
export async function checkVault(node, cfg, memory, { again = 2, waitMs = 2000, ...how } = {}) {
  memory.seen ??= new Map((cfg.known ?? []).map((k) => [k, {}]));
  let now = await look(node, cfg, memory.seen, how);
  const short = (d) => !d.unsure && d.books > d.holds, standing = new Map();
  for (const d of now.dexes.values()) if (short(d)) standing.set(d.key, { ...d, slot: now.slot });
  for (let n = 0; n < again && standing.size; n++) {
    await sleep(waitMs);
    now = await look(node, cfg, memory.seen, how);
    // only a look that can tell takes a suspicion away
    for (const key of standing.keys()) { const d = now.dexes.get(key); if (d && !d.unsure) { if (short(d)) standing.set(key, { ...d, slot: now.slot }); else standing.delete(key); } }
  }
  const unsure = [...now.dexes.values()].filter((d) => d.unsure).map((d) => d.key);
  const findings = [];
  const sight = { group: "vault-sight", step: STEP.sight };
  for (const key of cfg.dexes ?? []) if (!now.dexes.has(key)) findings.push({ key: `vault:gone:${key}`, ...sight, ours: true, what: `OUR exchange ${key.slice(0, 8)} is not there`, title: "An exchange is not there", text: `${node.host} does not show the exchange ${key}: its vault is not being checked.` });
  // anybody can make an exchange with money of their own and freeze its vault: what is wrong with a vault's account is told for ours, and for our money
  const ours = new Set((cfg.dexes ?? []).map((k) => now.dexes.get(k)?.mint).filter(Boolean));
  const mine = new Set(cfg.dexes ?? []), named = new Map((cfg.accounts ?? []).filter((a) => a.kind === "market").map((a) => [a.address, a.name]));
  const whose = (d) => (mine.has(d.key) ? "OUR exchange" : ours.has(d.mint) ? "an exchange that somebody else made, in our money" : "an exchange that somebody else made, in money of its own");
  const market = (k, m) => (named.has(k) || cfg.known?.includes(k) ? `OUR ${named.get(k) ?? "market"} ${k.slice(0, 6)}` : `${k.slice(0, 6)} made by ${m.by?.slice(0, 6) ?? "?"}`);
  const about = (d, wrong) => ({ ours: mine.has(d.key), what: `${mine.has(d.key) ? "OUR " : ""}exchange ${d.key.slice(0, 8)} ${wrong}` });
  for (const found of now.dexes.values()) {
    const d = standing.get(found.key) ?? found, sum = (x) => `${money(x, d.decimals)}`;
    if (standing.has(d.key)) {
      const top = [...d.markets].sort((a, b) => (b[1].owed > a[1].owed ? 1 : -1)).slice(0, 3).map(([k, m]) => `${market(k, m)}: ${sum(m.owed)}`).join(", ");
      findings.push({ key: `vault:short:${d.key}`, ...about(d, `short ${sum(d.books - d.holds)}`), group: "vault-short", step: STEP.short, level: d.books - d.holds, title: "THE VAULT HOLDS LESS THAN THE BOOKS SAY", text: `${whose(d)}: books ${sum(d.books)}, vault ${sum(d.holds)}, missing ${sum(d.books - d.holds)}. Exchange ${d.key}, vault ${d.vault}. ${d.markets.size} markets (${top || "none"}), ${d.portfolios} portfolios. Slot ${d.slot}, node ${node.host}.` });
    }
    if (found.account === undefined || (!mine.has(d.key) && !ours.has(d.mint))) continue;
    const t = found.account, wrong = !t ? ["is not a token account"] : [
      t.mint !== d.mint && "holds another token", t.owner !== d.authority && "belongs to another address",
      t.delegate && "somebody else may take from it", t.closer && "somebody else may close it", t.state === 2 && "IS FROZEN: nothing can be paid out", t.native && "is a wrapped SOL account"].filter(Boolean);
    for (const w of wrong) findings.push({ key: `vault:account:${d.key}:${w}`, ...about(d, w), group: "vault-account", step: STEP.account, title: "The vault's account is not as it must be", text: `${whose(d)} ${d.key}: the vault ${d.vault} ${w}. Node ${node.host}.` });
  }
  if (now.unread.length) findings.push({ key: `vault:unread:${cfg.core}`, ...sight, title: "Accounts that alarm 1 cannot read", text: `${now.unread.length} account(s) of the program have our marker and another size (first ${now.unread[0]}): the books are not counted whole. Has the program's layout changed? Node ${node.host}.` });
  if (now.leftOut.length) findings.push({ key: `vault:list:${node.host}`, ...sight, title: "A node's list leaves accounts out", text: `${node.host} left ${now.leftOut.length} account(s) out of the program's list (first ${now.leftOut[0]}). They were read by name. The check needs a node whose list is whole.` });
  return { findings, dexes: now.dexes, unsure };
}
