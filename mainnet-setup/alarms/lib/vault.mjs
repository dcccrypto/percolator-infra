/**
 * Alarm 1: a vault holds less than the books say.
 *
 * The books of the launch Core are not one number. They are what its accounts record (percolator-lean rw/closed-dex,
 * Percolator/Core/Audit/Accounts.lean, `owedBy` and `VaultCovers`): every market of a DEX records pool + insurance + trading fees + buffer,
 * every portfolio free + locked money, and the sum is at most the tokens in the DEX's vault. Unpaid gains are not money and do not count.
 *
 * An exchange with up to 99 accounts is read together with its vault in one question, so books and vault are of one moment.
 * A larger one is two reads, and money moves between them: the vault is read before and after and the higher of the two counts.
 * Either way a shortfall counts only when it stands three times in a row.
 */
import * as C from "../../clients/lean-clients.mjs";

export const TOKEN = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
const KINDS = [["dex", C.core.DEX_SIZE, C.core.MAGIC.DEX, C.core.parseDex], ["market", C.core.MARKET_SIZE, C.core.MAGIC.MARKET, C.core.parseMarket], ["portfolio", C.core.PORTFOLIO_SIZE, C.core.MAGIC.PORTFOLIO, C.core.parsePortfolio]];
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

const count = (d, pubkey, r) => { d.books += owedBy(r); if (r.kind === "market") d.markets.set(pubkey, owedBy(r)); else d.portfolios++; };

/** one look: every DEX of `core`, what it owes and what its vault holds. `seen`: accounts that any node has ever listed, shared between the nodes. */
async function look(node, cfg, seen) {
  const vaults = () => [...new Set([...seen.values()].filter((s) => s.vault).map((s) => s.vault))];
  const tokensAt = async (keys, minContextSlot) => new Map((await node.accounts(keys, { minContextSlot })).list.map((a, i) => [keys[i], a]));
  const known = vaults(), before = known.length ? await tokensAt(known) : new Map(), asked = [...seen.keys()];
  const snap = await node.owned(cfg.core);
  const accounts = new Map(snap.list.map((a) => [a.pubkey, a]));
  // a node that leaves accounts out of its list makes the books look small: what any node had listed before this one was asked is read by name.
  // Only one that was there at an older slot than this list counts as left out: the other node may simply be a few slots ahead.
  const missing = asked.filter((k) => !accounts.has(k)), leftOut = [];
  if (missing.length) {
    const got = await node.accounts(missing, { minContextSlot: snap.slot });
    got.list.forEach((a, i) => { if (a && a.owner === cfg.core && read(a.data)) { accounts.set(missing[i], a); if (seen.get(missing[i])?.slot < snap.slot) leftOut.push(missing[i]); } else seen.delete(missing[i]); });
  }
  const dexes = new Map(), rest = [], listed = new Set(snap.list.map((a) => a.pubkey));
  const since = (k) => Math.min(seen.get(k)?.slot ?? Infinity, listed.has(k) ? snap.slot : Infinity);
  const unread = [];
  for (const [pubkey, a] of accounts) {
    const r = read(a.data);
    if (!r) { if (odd(a.data)) unread.push(pubkey); continue; }
    if (r.kind === "dex") { dexes.set(pubkey, { key: pubkey, vault: r.v.vault.toBase58(), authority: r.v.vault.toBuffer().toString("hex"), mint: r.v.quoteMint.toBuffer().toString("hex"), decimals: r.v.decimals, books: 0n, markets: new Map(), portfolios: 0, keys: [] }); seen.set(pubkey, { vault: r.v.vault.toBase58(), slot: since(pubkey) }); } else { rest.push([pubkey, r]); seen.set(pubkey, { slot: since(pubkey) }); }
  }
  for (const [pubkey, r] of rest) {
    const d = dexes.get(r.v.dex.toBase58());
    if (!d) continue;
    d.keys.push(pubkey); count(d, pubkey, r);
  }
  const after = dexes.size ? await tokensAt([...dexes.values()].map((d) => d.vault), snap.slot) : new Map();
  for (const d of dexes.values()) {
    const a = after.get(d.vault), t = a && a.owner === TOKEN ? token(a.data) : null, b = before.get(d.vault), t0 = b && b.owner === TOKEN ? token(b.data) : null;
    d.account = t; d.holds = t ? (t0 && t0.amount > t.amount ? t0.amount : t.amount) : 0n;
  }
  for (const d of dexes.values()) {
    if (d.keys.length > 99) continue; // one question takes 100
    const { list: [v, ...held] } = await node.accounts([d.vault, ...d.keys], { minContextSlot: snap.slot });
    Object.assign(d, { books: 0n, markets: new Map(), portfolios: 0 });
    held.forEach((a, i) => { const r = a && a.owner === cfg.core ? read(a.data) : null; if (r && r.kind !== "dex" && r.v.dex.toBase58() === d.key) count(d, d.keys[i], r); });
    d.account = v && v.owner === TOKEN ? token(v.data) : null; d.holds = d.account?.amount ?? 0n;
  }
  return { dexes, slot: snap.slot, leftOut, unread };
}

/** findings of one node. `memory.seen` lives across passes and is shared by the nodes. */
export async function checkVault(node, cfg, memory, { again = 2, waitMs = 2000 } = {}) {
  memory.seen ??= new Map((cfg.known ?? []).map((k) => [k, {}]));
  let now = await look(node, cfg, memory.seen);
  const short = (r) => [...r.dexes.values()].filter((d) => d.books > d.holds).map((d) => d.key);
  let standing = short(now);
  for (let n = 0; n < again && standing.length; n++) {
    await sleep(waitMs);
    now = await look(node, cfg, memory.seen);
    const next = new Set(short(now)); standing = standing.filter((k) => next.has(k));
  }
  const findings = [];
  for (const key of cfg.dexes ?? []) if (!now.dexes.has(key)) findings.push({ key: `vault:gone:${key}`, title: "An exchange is not there", text: `${node.host} does not show the exchange ${key}: its vault is not being checked.` });
  // anybody can make an exchange with money of their own and freeze its vault: what is wrong with a vault's account is told for ours, and for our money
  const ours = new Set((cfg.dexes ?? []).map((k) => now.dexes.get(k)?.mint).filter(Boolean));
  for (const d of now.dexes.values()) {
    const sum = (x) => `${money(x, d.decimals)}`;
    if (standing.includes(d.key)) {
      const top = [...d.markets].sort((a, b) => (b[1] > a[1] ? 1 : -1)).slice(0, 5).map(([k, v]) => `${k.slice(0, 6)} ${sum(v)}`).join(", ");
      findings.push({ key: `vault:short:${d.key}`, level: d.books - d.holds, title: "THE VAULT HOLDS LESS THAN THE BOOKS SAY", text: `Exchange ${d.key}: books ${sum(d.books)}, vault ${sum(d.holds)}, missing ${sum(d.books - d.holds)}. ${d.markets.size} markets (${top || "none"}), ${d.portfolios} portfolios. Vault ${d.vault}, slot ${now.slot}, node ${node.host}.` });
    }
    if (!(cfg.dexes ?? []).includes(d.key) && !ours.has(d.mint)) continue;
    const t = d.account, wrong = !t ? ["is not a token account"] : [
      t.mint !== d.mint && "holds another token", t.owner !== d.authority && "belongs to another address",
      t.delegate && "somebody else may take from it", t.closer && "somebody else may close it", t.state === 2 && "IS FROZEN: nothing can be paid out", t.native && "is a wrapped SOL account"].filter(Boolean);
    for (const w of wrong) findings.push({ key: `vault:account:${d.key}:${w}`, title: "The vault's account is not as it must be", text: `Exchange ${d.key}: the vault ${d.vault} ${w}. Node ${node.host}.` });
  }
  if (now.unread.length) findings.push({ key: `vault:unread:${cfg.core}`, title: "Accounts that alarm 1 cannot read", text: `${now.unread.length} account(s) of the program have our marker and another size (first ${now.unread[0]}): the books are not counted whole. Has the program's layout changed? Node ${node.host}.` });
  if (now.leftOut.length) findings.push({ key: `vault:list:${node.host}`, title: "A node's list leaves accounts out", text: `${node.host} left ${now.leftOut.length} account(s) out of the program's list (first ${now.leftOut[0]}). They were read by name. The check needs a node whose list is whole.` });
  return { findings, dexes: now.dexes };
}
