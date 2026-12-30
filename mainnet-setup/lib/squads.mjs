/** Squads v4: is a multisig what the settings say, can it really sign, and the proposals of the set-up. */
import { createRequire } from "node:module";
import { PublicKey, TransactionMessage } from "@solana/web3.js";
import { SQUADS, sha256, vaultOf } from "./plan.mjs";
import { Refused, Waiting, need, refuse, sleep } from "./words.mjs";
const S = createRequire(import.meta.url)("@sqds/multisig");
export { S as squads };

export const MAY = { initiate: 1, vote: 2, execute: 4 };
const Z = PublicKey.default, num = (x) => Number(x.toString());
/** Squads' own reader believes the number of members that the account names, and fills the memory when it is wrong: that number is looked at first */
function parsed(a) { const at = 94 + (a.data[94] ? 33 : 1) + 1; if (a.data.length < at + 4 || at + 4 + a.data.readUInt32LE(at) * 33 > a.data.length) throw new Error("more members than fit"); return S.accounts.Multisig.fromAccountInfo(a); }
export function readMultisig(a, at, what) {
  // the usual mistake: the vault's address, or a wallet, in the place of the multisig's
  need(a && a.owner.equals(SQUADS), "not-a-multisig", `${what}: ${at.toBase58()} is not a Squads multisig. (A vault's address does not do either: give the multisig, the vault is worked out from it.)`);
  try { return parsed(a)[0]; } catch { return refuse("not-a-multisig", `${what}: ${at.toBase58()} belongs to Squads and is no multisig`); }
}
/** the bytes in use: a key that was taken out stays in the unused rest of the account */
export const usedBytes = (a) => a.data.subarray(0, parsed(a)[1]);
/** `helper`: the set-up key, which may stand in the admin multisig to propose and execute, never to vote */
export function checkMultisig(ms, want, what, helper) {
  need(ms.configAuthority.equals(Z), "wrong-multisig", `${what}: one key (${ms.configAuthority.toBase58()}) can change this multisig alone`);
  need(ms.threshold === want.threshold, "wrong-multisig", `${what}: ${ms.threshold} signatures on chain, ${want.threshold} in the settings`);
  need(ms.timeLock === want.timeLockSeconds, "wrong-multisig", `${what}: waits ${ms.timeLock} s on chain, ${want.timeLockSeconds} s in the settings`);
  const voters = ms.members.filter((m) => m.permissions.mask & MAY.vote).map((m) => m.key.toBase58()).sort(), wanted = [...want.voters].sort();
  need(JSON.stringify(voters) === JSON.stringify(wanted), "wrong-multisig", `${what}: may vote on chain: ${voters.join(", ")}; in the settings: ${wanted.join(", ")}`);
  const weak = ms.members.filter((m) => wanted.includes(m.key.toBase58()) && m.permissions.mask !== 7).map((m) => m.key.toBase58()); need(weak.length === 0, "wrong-multisig", `${what}: ${weak.join(", ")} may vote, but not also propose and execute. If the others are lost, the role is dead: every signer needs all three rights.`);
  const others = ms.members.filter((m) => !(m.permissions.mask & MAY.vote)).map((m) => m.key.toBase58()), allowed = helper ? [helper.toBase58()] : [];
  need(others.every((k) => allowed.includes(k)), "wrong-multisig", `${what}: ${others.join(", ")} may propose or execute and is not in the settings`);
}
const txAt = (ms, i) => S.getTransactionPda({ multisigPda: ms, index: BigInt(i) })[0], proposalAt = (ms, i) => S.getProposalPda({ multisigPda: ms, transactionIndex: BigInt(i) })[0];

/** every proposal the multisig ever had, newest first, as `read` shows them */
async function history(read, multisig, ms) {
  const last = num(ms.transactionIndex), old = num(ms.staleTransactionIndex ?? 0), out = [];
  for (let top = last; top > 0; top -= 45) {
    const idx = []; for (let i = top; i > 0 && i > top - 45; i--) idx.push(i); const all = await read([...idx.map((i) => txAt(multisig, i)), ...idx.map((i) => proposalAt(multisig, i))]);
    idx.forEach((index, n) => { const account = all[n], raw = all[idx.length + n]; let p = null; try { p = raw && S.accounts.Proposal.fromAccountInfo(raw)[0]; } catch { /* below */ } const state = p?.status.__kind ?? (raw ? "unreadable" : "None"); // None: not made yet, or closed after it was done
      // After a change of the multisig's members Squads still executes an older transaction of a vault that was signed before; an older change of the multisig itself it does not (StaleProposal).
      out.push({ index, account, state, yes: p?.approved.length ?? 0, no: p?.rejected.length ?? 0, since: p?.status.timestamp ? num(p.status.timestamp) : 0, stale: index <= old && !(state === "Executed" || (!["Draft", "Active", "None"].includes(state) && !Desk.configActions(account))) }); });
  }
  return out;
}
/** What somebody has signed and nobody has executed: signed by enough, by some, half executed (a batch), or in a state that this code does not know. Not: what nobody has signed, what is over, what can never run any more. */
const begun = (all, ours = () => false) => all.filter((p) => !p.stale && !ours(p.account) && !["None", "Draft", "Executed", "Rejected", "Cancelled"].includes(p.state) && !(p.state === "Active" && p.yes === 0)).map((p) => `${p.index} (${p.state}, ${p.yes} signed)`);
export async function waiting(nodes, multisig, what) { const ms = readMultisig((await nodes.both([multisig], "multisigs"))[0], multisig, what); return begun(await history((ks) => nodes.both(ks, "old proposals"), multisig, ms)); }
const signedOnce = (all) => all.some((p) => p.state === "Executed" && inOurVault(p.account));
/** Has this vault ever signed? A role that can never be changed is not given to one that nobody has tried. */
export const hasSigned = async (nodes, multisig, ms) => signedOnce(await history((ks) => nodes.both(ks, "old proposals"), multisig, ms));
/** What a multisig has done and left lying, on both nodes. `ours`: is this signed proposal one of the plan's? */
export async function checkPast(nodes, multisig, ms, what, ours) {
  const all = await history((ks) => nodes.both(ks, "old proposals"), multisig, ms);
  need(signedOnce(all), "never-signed", `the ${what} multisig has never signed anything from its first vault. Roles that can never be changed are not given to a multisig that nobody has tried: let its signers send one small transaction from that vault first.`);
  const open = begun(all, ours); need(open.length === 0, "signed-waiting", `${what}: proposal ${open.join(", ")}. What is signed any one member can execute at any time, also after the set-up; what is half signed needs only one more. Execute, reject or cancel it first.`);
  const limits = await spendingLimits(nodes, multisig); need(limits.length === 0, "spending-limit", `${what}: spending limit ${limits.join(", ")} lets somebody take money out of this multisig without the other signatures. Remove it first.`);
}
/** Squads' spending limits: a list of people who may each take an amount out alone. They stand in accounts of their own, the multisig does not mention them. */
export const spendingLimits = (nodes, multisig) => nodes.owned(SQUADS, Buffer.concat([Buffer.from(S.generated.spendingLimitDiscriminator), multisig.toBuffer()]), "spending limits");
const inOurVault = (account) => { try { const t = S.accounts.VaultTransaction.fromAccountInfo(account)[0]; return t.vaultIndex === 0 && t.ephemeralSignerBumps.length === 0; } catch { return false; } };

/** the message of a proposal as Squads keeps it, in one string that can be compared */
const plain = (m) => JSON.stringify([m.numSigners, m.numWritableSigners, m.numWritableNonSigners, m.accountKeys.map((k) => k.toBase58()), m.instructions.map((i) => [i.programIdIndex, [...i.accountIndexes], Buffer.from(i.data).toString("hex")]), m.addressTableLookups.length]);
function stored(vault, ixs) {
  const c = new TransactionMessage({ payerKey: vault, recentBlockhash: Z.toBase58(), instructions: ixs }).compileToV0Message(), h = c.header, n = c.staticAccountKeys.length;
  return { numSigners: h.numRequiredSignatures, numWritableSigners: h.numRequiredSignatures - h.numReadonlySignedAccounts, numWritableNonSigners: n - h.numRequiredSignatures - h.numReadonlyUnsignedAccounts, accountKeys: c.staticAccountKeys,
    instructions: c.compiledInstructions.map((i) => ({ programIdIndex: i.programIdIndex, accountIndexes: i.accountKeyIndexes, data: i.data })), addressTableLookups: [] };
}
export const messageOf = (vault, ixs) => plain(stored(vault, ixs));

export class Desk {
  constructor({ nodes, sender, multisig, log, minutes, again = [] }) { Object.assign(this, { nodes, sender, multisig, log, minutes, again: new Set(again) }); this.vault = vaultOf(multisig); this.me = sender.key.publicKey; }
  /** `both`: for signers, who trust neither computer nor node: read from two nodes, final */
  many(keys) { return this.both ? this.nodes.both(keys, "proposals") : this.nodes.many(keys); }
  async read() { return readMultisig((await this.many([this.multisig]))[0], this.multisig, "admin"); }
  /** all proposals that are exactly `match`, newest first */
  async find(match) {
    return (await history((ks) => this.many(ks), this.multisig, await this.read())).filter((p) => p.account && match(p.account));
  }
  static vaultMessage(account) { if (!inOurVault(account)) return null; try { return plain(S.accounts.VaultTransaction.fromAccountInfo(account)[0].message); } catch { return null; } }
  static configActions(account) { try { return S.accounts.ConfigTransaction.fromAccountInfo(account)[0].actions; } catch { return null; } }
  /** makes the proposal if it is not there. Killed between: the number of a proposal can be used once, so there is never a second one of the same. */
  async propose(name, match, make) {
    const there = (await this.find(match)).filter((p) => !p.stale), no = there.find((p) => ["Rejected", "Cancelled"].includes(p.state)), live = there.find((p) => !["Rejected", "Cancelled", "Executed"].includes(p.state));
    if (!live && no && !this.again.has(name)) refuse("signers-said-no", `The signers refused "${name}" (proposal ${no.index}). Find out why. If it is right after all: run again with --again ${name}`);
    let index = live?.index; if (index === undefined) { const ms = await this.read(); index = num(ms.transactionIndex) + 1; await this.sender.send(`propose ${name}`, [make(BigInt(index)), this.open(index)]); this.again.delete(name); }
    else if (live.state === "None") await this.sender.send(`propose ${name}`, [this.open(index)]);
    this.log(`proposal ${index}: ${name}`); return index;
  }
  open(index) { return S.instructions.proposalCreate({ multisigPda: this.multisig, creator: this.me, rentPayer: this.me, transactionIndex: BigInt(index) }); }
  vaultTx(ixs) { return (transactionIndex) => S.instructions.vaultTransactionCreate({ multisigPda: this.multisig, transactionIndex, creator: this.me, rentPayer: this.me, vaultIndex: 0, ephemeralSigners: 0,
    transactionMessage: new TransactionMessage({ payerKey: this.vault, recentBlockhash: Z.toBase58(), instructions: ixs }) }); }
  removeMember(oldMember) { return (transactionIndex) => S.instructions.configTransactionCreate({ multisigPda: this.multisig, transactionIndex, creator: this.me, rentPayer: this.me, actions: [{ __kind: "RemoveMember", oldMember }] }); }
  /** waits until the signers have approved it and its waiting time is over */
  async approved(name, match) {
    const until = Date.now() + this.minutes * 60_000; let said = "";
    for (;;) {
      const p = (await this.find(match)).find((x) => !x.stale && x.state !== "Executed"), ms = await this.read(); if (!p) refuse("proposal-gone", `the proposal "${name}" is not there any more`);
      if (["Rejected", "Cancelled"].includes(p.state)) refuse("signers-said-no", `The signers refused "${name}" (proposal ${p.index}). Nothing of it was done.`);
      const wait = p.since + ms.timeLock - Math.floor(Date.now() / 1000); if (p.state === "Approved" && wait <= 0) return p;
      const now = p.state === "Approved" ? `"${name}" is approved and waits ${wait} s more` : `"${name}" (proposal ${p.index} of ${this.multisig.toBase58()}) has ${p.yes} of ${ms.threshold} signatures`; if (now.split(" waits")[0] !== said) { this.log(now); said = now.split(" waits")[0]; }
      if (Date.now() > until) throw new Waiting("signatures", `${now}. Run the same command again when the signers are done.`); await this.idle?.(); await sleep(1500);
    }
  }
  async executeIx(index) { return (await S.instructions.vaultTransactionExecute({ connection: this.nodes.a, multisigPda: this.multisig, transactionIndex: BigInt(index), member: this.me })).instruction; }
  executeConfigIx(index) { return S.instructions.configTransactionExecute({ multisigPda: this.multisig, transactionIndex: BigInt(index), member: this.me, rentPayer: this.me }); }
}
export const messageHash = (s) => sha256(Buffer.from(s)).slice(0, 16);
export { Refused };
