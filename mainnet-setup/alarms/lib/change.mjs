/**
 * Alarm 2: a program changed, an upgrade is proposed or approved, a buffer was left, a role changed.
 *
 * `record.mjs` writes down, once, what stands on the chain: code, upgrade keys, the multisigs, and in every account that names a
 * role who has it. Every pass reads the same again. Whatever differs rings, and goes on ringing until somebody records the new
 * state on purpose. Anything that waits in a multisig rings by itself, so does a buffer and a spending limit.
 */
import { createHash } from "node:crypto";
import { PublicKey } from "@solana/web3.js";
import bs58 from "bs58";
import * as C from "../../clients/lean-clients.mjs";
import { SQUADS } from "../../lib/plan.mjs";
import { LOADER, DATA_HEAD, parseProgram, parseProgramData } from "../../lib/loader.mjs";
import { squads as S, readMultisig } from "../../lib/squads.mjs";

const sha = (b) => createHash("sha256").update(b).digest("hex");
const acc = (a) => a && { ...a, owner: new PublicKey(a.owner) };
export const text = (v) => (v === null || v === undefined ? "nothing" : typeof v?.toBase58 === "function" ? v.toBase58() : Array.isArray(v) ? `[${v.map(text).join(" ")}]` : v instanceof Uint8Array ? Buffer.from(v).toString("hex")
  : typeof v === "object" ? `{${Object.entries(v).map(([k, x]) => `${k}=${text(x)}`).join(" ")}}` : String(v));
const pick = (o, names) => Object.fromEntries(names.map((n) => { if (o[n] === undefined) throw new Error(`no field "${n}"`); return [n, o[n]]; }));

/** which fields of an account say who may do what, or a number that only a person changes. Prices, counters and money are not here. */
export const KINDS = {
  relayRoot: (b) => pick(C.relay.parseRelayRoot(b), ["registrar", "pushProg", "pushSet", "control", "count", "pythPushProg", "ownerPyth"]),
  pushRoot: (b) => pick(C.pushfeed.parseRoot(b), ["admin", "guardian", "pauser0", "pauser1", "armed0", "armed1", "addDelaySlots", "setCount", "feedCount"]),
  pushSet: (b) => { const s = C.pushfeed.parseSet(b); return { keys: s.keys.filter((k) => k.live).map((k) => k.key), params: s.params, changeWaiting: s.pending.kind, changeOfKey: s.pending.idx, changeTo: s.pending.payload }; },
  pushFeed: (b) => { const f = C.pushfeed.parseFeed(b); return { set: f.set, policy: f.policyHash, unit: f.unitExp, capUsd: f.capUsd, paused: f.paused, changeWaiting: f.pending.kind, changeCapUsd: f.pending.capUsd, changePolicy: f.pending.policy }; },
  launcherCfg: (b) => pick(C.launcher.parseLauncherCfg(b), ["protocolOwner", "percolator", "dex", "quoteMint", "insuranceModule", "oracleAdapter", "feedRelay", "riskController", "feedRegistry", "protocolBps", "bufferBps", "liquidityBps", "minTradeFeeBps", "bufCooldown", "bufDelay", "pythPushProg", "feedOwners", "betaGate"]),
  relayCfg: (b) => pick(C.relay.parseRelayCfg(b), ["halt", "guardian", "percolator", "feed", "sourceAccount", "sourceOwner", "sourceType", "mode", "market", "maxSourceAge", "maxConfBps", "ewmaAlphaBps", "ewmaMaxDevBps", "multBps", "minFundDt"]),
  riskCfg: (b) => pick(C.risk.parseRiskCfg(b), ["lpAuth", "riskAuth", "riskKey", "percolator", "dex", "market", "lpPortfolio", "venueMode", "attMaxTier", "lambdaBps", "kinkBps", "utilMaxBps", "spreadBps", "lLaunch", "thr", "lev", "epochSlots", "minAgeSlots", "reportTtl", "padBps", "nFloorAtoms"]),
  market: (b) => pick(C.core.parseMarket(b), ["statusName", "dex", "oracleAuth", "rewardRecipient", "insuranceAuth", "bufferAuth", "rentTo", "imBps", "mmBps", "liqFeeBps", "tradeFeeBps", "maxMoveBps", "maxOi", "minMm", "maxStaleness", "fundingCfg", "maxFrontBps"]),
  insPool: (b) => pick(C.core.parseInsPool(b), ["poolKind", "cooldownSlots", "withdrawDelaySlots", "percolator", "dex", "market", "quoteMint"]),
};
const programDataOf = (id) => PublicKey.findProgramAddressSync([new PublicKey(id).toBuffer()], LOADER)[0].toBase58();

/** programs: upgrade key and the slot of the last change from the head of each; the code itself when the slot moved, and again every `rehash` passes */
async function programFacts(node, cfg, memory, facts, rehash) {
  const names = Object.keys(cfg.programs ?? {});
  if (!names.length) return;
  const heads = await node.accounts(names.map((n) => programDataOf(cfg.programs[n])), { dataSlice: { offset: 0, length: DATA_HEAD } });
  const own = await node.accounts(names.map((n) => cfg.programs[n]));
  const cache = ((memory.code ??= {})[node.host] ??= {}), due = [];
  names.forEach((n, i) => {
    const pd = parseProgramData(acc(heads.list[i])), p = parseProgram(acc(own.list[i]));
    facts[`program ${n}: runs from`] = p ? text(p.programData) : "not a program";
    facts[`program ${n}: upgrade key`] = pd ? text(pd.authority) : "no program data";
    facts[`program ${n}: last changed in slot`] = pd ? String(pd.slot) : "no program data";
    const c = cache[n];
    if (!pd) facts[`program ${n}: code sha256`] = "no program data";
    else if (!c || c.slot !== String(pd.slot) || --c.left <= 0) due.push([n, String(pd.slot)]);
    else facts[`program ${n}: code sha256`] = c.sha;
  });
  // one program at a time: six files in one answer are over a megabyte, which some nodes refuse
  for (const [n, slot] of due) {
    const [a] = (await node.accounts([programDataOf(cfg.programs[n])])).list, pd = parseProgramData(acc(a));
    if (!pd) throw new Error(`${node.host}: the program data of ${n} went away while it was read`);
    const h = sha(pd.bytes); cache[n] = { slot, sha: h, left: rehash }; facts[`program ${n}: code sha256`] = h;
  }
}

async function roleFacts(node, cfg, facts) {
  const list = cfg.accounts ?? [];
  if (!list.length) return;
  const got = (await node.accounts(list.map((a) => a.address))).list;
  list.forEach((w, i) => {
    const a = got[i];
    if (!a) { facts[`${w.name}: there`] = "no"; return; }
    facts[`${w.name}: program`] = a.owner;
    const read = KINDS[w.kind];
    if (!read) throw new Error(`watch.json: unknown kind "${w.kind}" of ${w.name}`);
    try { for (const [k, v] of Object.entries(read(a.data))) facts[`${w.name}: ${k}`] = text(v); } catch (e) { facts[`${w.name}: there`] = `cannot be read (${String(e.message).slice(0, 80)})`; }
  });
}

/** what a proposal would do, in a few words. It is told as it stands on the chain; nothing is taken from its memo. */
function describe(data, cfg) {
  const disc = data.subarray(0, 8).toString("hex"), is = (d) => Buffer.from(d).toString("hex") === disc;
  const nameOf = (k) => Object.entries(cfg.programs ?? {}).find(([, id]) => id === k || programDataOf(id) === k)?.[0];
  if (is(S.generated.configTransactionDiscriminator)) return `changes the multisig itself: ${S.accounts.ConfigTransaction.fromAccountInfo({ data })[0].actions.map((a) => a.__kind).join(", ")}`;
  if (is(S.generated.vaultTransactionDiscriminator)) {
    const msg = S.accounts.VaultTransaction.fromAccountInfo({ data })[0].message, keys = msg.accountKeys.map((k) => k.toBase58());
    return msg.instructions.map((ix) => {
      const program = keys[ix.programIdIndex], d = Buffer.from(ix.data), at = [...ix.accountIndexes].map((j) => keys[j]);
      if (program !== LOADER.toBase58()) return `calls ${nameOf(program) ?? program}`;
      const what = { 3: "UPGRADES", 4: "moves the upgrade key of", 5: "closes a buffer of", 7: "moves the upgrade key of" }[d.length >= 4 ? d.readUInt32LE(0) : -1] ?? "does something with the loader to";
      return `${what} ${at.map(nameOf).find(Boolean) ?? at[0]}`;
    }).join("; ");
  }
  return "is of a kind that this watcher does not know";
}

async function multisigFacts(node, cfg, facts, findings) {
  for (const [name, address] of Object.entries(cfg.multisigs ?? {})) {
    const key = new PublicKey(address), [a] = (await node.accounts([address])).list;
    let ms;
    try { ms = readMultisig(acc(a), key, name); } catch (e) { facts[`multisig ${name}: there`] = `no (${String(e.message).slice(0, 80)})`; continue; }
    const last = Number(ms.transactionIndex.toString()), stale = Number(ms.staleTransactionIndex.toString());
    facts[`multisig ${name}: threshold`] = String(ms.threshold);
    facts[`multisig ${name}: waits, seconds`] = String(ms.timeLock);
    facts[`multisig ${name}: can be changed alone by`] = text(ms.configAuthority);
    facts[`multisig ${name}: members`] = ms.members.map((m) => `${m.key.toBase58()}:${m.permissions.mask}`).sort().join(" ");
    facts[`multisig ${name}: proposals made`] = String(last);
    // Squads' spending limits stand in accounts of their own: a list of people who may each take money out alone
    const limits = await node.owned(SQUADS.toBase58(), { filters: [{ memcmp: { offset: 0, bytes: bs58.encode(Buffer.concat([Buffer.from(S.generated.spendingLimitDiscriminator), key.toBuffer()])) } }], dataSlice: { offset: 0, length: 0 } });
    facts[`multisig ${name}: spending limits`] = limits.list.map((l) => l.pubkey).sort().join(" ") || "none";
    for (let from = 1; from <= last; from += 50) {
      const ns = Array.from({ length: Math.min(50, last - from + 1) }, (_, i) => from + i);
      const got = (await node.accounts(ns.flatMap((n) => [S.getTransactionPda({ multisigPda: key, index: BigInt(n) })[0].toBase58(), S.getProposalPda({ multisigPda: key, transactionIndex: BigInt(n) })[0].toBase58()]))).list;
      ns.forEach((n, i) => {
        const tx = got[2 * i], p = got[2 * i + 1];
        if (!p) return; // made and not put up: nothing can be signed yet, and "proposals made" has rung
        let status = "unreadable", votes = 0;
        try { const v = S.accounts.Proposal.fromAccountInfo({ data: p.data })[0]; status = v.status.__kind; votes = v.approved.length; } catch { /* told as unreadable */ }
        let what = "cannot be read", config = false;
        try { if (tx) { what = describe(tx.data, cfg); config = what.startsWith("changes the multisig"); } } catch { /* told as unreadable */ }
        // a change of the members makes older unsigned proposals dead; a signed CODE proposal stays runnable
        const open = status === "Approved" ? !(config && n <= stale) : ["Draft", "Active"].includes(status) ? n > stale : ["Executing", "unreadable"].includes(status);
        if (!open) return;
        const title = status === "Approved" ? `SIGNED and waiting to run in the ${name} multisig` : `A proposal is open in the ${name} multisig`;
        findings.push({ key: `proposal:${name}:${n}:${status}`, title, text: `Proposal ${n} (${status}, ${votes} of ${ms.threshold}): ${what}. Not expected? Stop it: two signers reject (or cancel) it. Node ${node.host}.` });
      });
    }
  }
}

/** accounts of the loader that hold a program's bytes and belong to one of our keys: an upload that nobody used, or one that waits */
export async function checkBuffers(node, cfg) {
  const findings = [];
  for (const owner of cfg.bufferAuthorities ?? []) {
    const filter = Buffer.concat([Buffer.from([1, 0, 0, 0, 1]), new PublicKey(owner).toBuffer()]);
    const got = await node.owned(LOADER.toBase58(), { filters: [{ memcmp: { offset: 0, bytes: bs58.encode(filter) } }], dataSlice: { offset: 0, length: 0 } });
    for (const b of got.list) findings.push({ key: `buffer:${b.pubkey}`, once: true, title: "A program upload (buffer) is on the chain", text: `Buffer ${b.pubkey} belongs to ${owner}. Expected only while we upgrade; otherwise close it. Node ${node.host}.` });
  }
  return { findings };
}

/** everything that alarm 2 reads, as one node tells it */
export async function snapshot(node, cfg, memory, { rehash = 10 } = {}) {
  const facts = {}, findings = [];
  await programFacts(node, cfg, memory, facts, rehash);
  await roleFacts(node, cfg, facts);
  await multisigFacts(node, cfg, facts, findings);
  return { facts, findings };
}

/** findings of one node against what was recorded */
export async function checkChange(node, cfg, memory, expected, opts) {
  const { facts, findings } = await snapshot(node, cfg, memory, opts);
  for (const name of new Set([...Object.keys(expected), ...Object.keys(facts)])) {
    if (facts[name] === expected[name]) continue;
    const was = expected[name] ?? "(not recorded)", is = facts[name] ?? "(not there)";
    findings.push({ key: `changed:${name}:${sha(Buffer.from(is)).slice(0, 16)}`, title: `Changed: ${name}`, text: `${name}\n  recorded: ${was.slice(0, 300)}\n  now:      ${is.slice(0, 300)}\n  Node ${node.host}. If this was us: record again.` });
  }
  return { findings };
}
