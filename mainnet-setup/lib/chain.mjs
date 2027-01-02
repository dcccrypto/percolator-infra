/** Two nodes, one sender, one journal. What counts is always what the chain says; the journal is for people. */
import { appendFileSync, closeSync, fsyncSync, openSync } from "node:fs";
import { ComputeBudgetProgram, Connection, PublicKey, SystemProgram, TransactionMessage, VersionedTransaction } from "@solana/web3.js";
import bs58 from "bs58";
import { Refused, hostOf, need, refuse, sleep } from "./words.mjs";

/** the rehearsal hangs a kill switch on this (rehearse/kill-hook.mjs); nothing else does */
export const point = (name) => globalThis.__setupPoint?.(name);

export class Nodes {
  constructor(urls) {
    need(urls.length === 2, "two-nodes", "two nodes are needed: --node URL --node URL");
    this.urls = urls; this.conns = urls.map((u) => new Connection(u, { commitment: "confirmed", confirmTransactionInitialTimeout: 90_000 })); this.a = this.conns[0]; this.b = this.conns[1]; this.since = 0;
  }
  name(i) { return `node ${i + 1} (${hostOf(this.urls[i])})`; }
  async ask(i, what, f) {
    for (let n = 0; ; n++) try { return await f(this.conns[i]); } catch (e) { if (n >= 4) refuse("node-silent", `${this.name(i)} does not answer (${what}): ${String(e.message).split("\n")[0].replaceAll(this.urls[i], "...").slice(0, 160)}`); await sleep(400 * (n + 1)); }
  }
  async genesis(practiceOk) {
    const [x, y] = await Promise.all([0, 1].map((i) => this.ask(i, "which chain", (c) => c.getGenesisHash())));
    need(x === y, "nodes-differ", `the two nodes are on different chains: ${x} and ${y}`);
    if (!practiceOk(x)) need(new URL(this.urls[0]).hostname !== new URL(this.urls[1]).hostname, "two-nodes", "the two nodes are the same host; they must be two providers");
    const [s, t] = await Promise.all([0, 1].map((i) => this.ask(i, "slot", (c) => c.getSlot("confirmed")))); need(Math.abs(s - t) <= 150, "node-behind", `one node is ${Math.abs(s - t)} slots behind the other`);
    return x;
  }
  /** accounts as both nodes show them, final, and not older than the set-up key's last transaction (`since`; final is some seconds behind). Differs: wait for the slower one, then refuse. */
  async both(keys, what, seconds = 90) {
    const until = Date.now() + seconds * 1000, { since } = this;
    for (;;) {
      const [x, y] = await Promise.all([0, 1].map((i) => this.ask(i, what, (c) => c.getMultipleAccountsInfoAndContext(keys, "finalized")))), late = [x, y].findIndex((r) => r.context.slot < since);
      const bad = keys.findIndex((_, i) => !same(x.value[i], y.value[i])); if (bad < 0 && late < 0) return x.value;
      if (Date.now() > until) { if (bad >= 0) refuse("nodes-differ", `the two nodes do not show the same ${what} (${keys[bad].toBase58()}). Stop and find out which one is wrong.`); refuse("node-behind", `${this.name(late)} is still behind slot ${since}`); }
      await sleep(1000);
    }
  }
  /** accounts as each node shows them, final and not older than `since`. For what changes all the time (a price does, every second): two providers are never at the same slot, so each answer has to be right by itself. */
  async each(keys, what, seconds = 90) {
    const until = Date.now() + seconds * 1000, { since } = this;
    for (;;) {
      const two = await Promise.all([0, 1].map((i) => this.ask(i, what, (c) => c.getMultipleAccountsInfoAndContext(keys, "finalized")))), late = two.findIndex((r) => r.context.slot < since); if (late < 0) return two.map((r) => r.value);
      if (Date.now() > until) refuse("node-behind", `${this.name(late)} is still behind slot ${since}`); await sleep(1000);
    }
  }
  /** the accounts of `program` that begin with these bytes, as either node knows them. Both have to answer: "there is none" from one node alone is worth nothing when that one lies. */
  async owned(program, start, what) {
    const filters = [{ memcmp: { offset: 0, bytes: bs58.encode(start) } }], two = await Promise.allSettled([0, 1].map((i) => this.ask(i, what, (c) => c.getProgramAccounts(program, { commitment: "finalized", dataSlice: { offset: 0, length: 0 }, filters })))), no = two.findIndex((r) => r.status === "rejected");
    need(no < 0, "node-cannot", () => `${this.name(no)} does not answer getProgramAccounts (${what}). Both nodes have to: take another provider. ${two[no].reason.message}`);
    return [...new Set(two.flatMap((r) => r.value.map((a) => a.pubkey.toBase58())))];
  }
  /** the slot of the last transaction of `key` */
  async startAt(key) { const [l] = await this.ask(0, "its transactions", (c) => c.getSignaturesForAddress(key, { limit: 1 }, "confirmed")); this.since = Math.max(this.since, l?.slot ?? 0); return l?.signature ?? null; }
  get(k) { return this.ask(0, "an account", (c) => c.getAccountInfo(k, "confirmed")); }
  many(ks) { return this.ask(0, "accounts", (c) => c.getMultipleAccountsInfo(ks, "confirmed")); }
  balance(k) { return this.ask(0, "a balance", async (c) => BigInt(await c.getBalance(k, "confirmed"))); }
}
/** balances may differ by a block; owner, bytes and the executable mark may not */
const same = (x, y) => (x === null || y === null ? x === y : x.owner.equals(y.owner) && x.executable === y.executable && Buffer.compare(x.data, y.data) === 0);

export class Rents {
  constructor(nodes) { this.nodes = nodes; this.known = null; }
  async load() { const [z, k] = await Promise.all([0, 1000].map((n) => this.nodes.ask(0, "rent", (c) => c.getMinimumBalanceForRentExemption(n)))); this.byte = (k - z) / 1000; this.known = (n) => Math.ceil(z + n * this.byte); return this; }
  of(n) { return this.known(n); }
}

export class Sender {
  constructor({ nodes, key, journal, microLamports }) { Object.assign(this, { nodes, key, journal, micro: microLamports }); }
  note(e) { const f = openSync(this.journal, "a", 0o600); try { appendFileSync(f, `${JSON.stringify({ at: new Date().toISOString(), ...e })}\n`); fsyncSync(f); } finally { closeSync(f); } }
  build(ixs, signers, blockhash, cu) {
    if (this.until && Date.now() >= this.until) refuse("approval-other-day", "the day of the approval is over. Nothing more is sent without a new one.");
    const budget = [ComputeBudgetProgram.setComputeUnitLimit({ units: cu }), ...(this.micro > 0 ? [ComputeBudgetProgram.setComputeUnitPrice({ microLamports: this.micro })] : [])];
    const tx = new VersionedTransaction(new TransactionMessage({ payerKey: this.key.publicKey, recentBlockhash: blockhash, instructions: [...budget, ...ixs] }).compileToV0Message());
    const all = new Map([this.key, ...signers].map((k) => [k.publicKey.toBase58(), k])); tx.sign([...all.values()]); return tx;
  }
  /** what left the key since `cursor`, from the chain's own record of every transaction it paid for. Money that others send to it does not hide anything.
   * A node may keep only the last days: the list has to reach back to the cursor, on the first node or on the second, or nothing is counted. */
  async spentSince(cursor) {
    const from = async (i) => {
      const key = this.key.publicKey, sigs = []; let before, end = false, spent = 0n;
      while (!end) { const l = (await this.nodes.ask(i, "its transactions", (c) => c.getSignaturesForAddress(key, { before, limit: 1000 }, "confirmed"))).map((x) => x.signature), at = cursor ? l.indexOf(cursor) : -1; sigs.push(...(at < 0 ? l : l.slice(0, at))); end = at >= 0 || l.length < 1000;
        if (end && cursor && at < 0) refuse("no-history", `${this.nodes.name(i)} does not know the set-up key's transactions back to ${cursor} any more, so what was spent cannot be counted. Take a node that keeps old transactions for one of the two, and run again.`); before = l.at(-1); }
      // one by one, ten at a time: not every provider takes many questions in one
      for (let n = 0; n < sigs.length; n += 10) await this.nodes.ask(i, "its transactions", async (c) => {
        const part = await Promise.all(sigs.slice(n, n + 10).map((s) => c.getTransaction(s, { maxSupportedTransactionVersion: 0, commitment: "confirmed" }))); if (part.some((t) => !t?.meta)) throw new Error("a transaction is not there yet"); let sum = 0n;
        for (const t of part) if (t.transaction.message.staticAccountKeys[0].equals(key)) sum += BigInt(t.meta.preBalances[0]) - BigInt(t.meta.postBalances[0]); spent += sum; });
      return { spent, cursor: sigs[0] ?? cursor ?? null };
    };
    try { return await from(0); } catch (e) { if (!(e instanceof Refused)) throw e; return await from(1); }
  }
  size(ixs, signers) { try { return this.build(ixs, signers, PublicKey.default.toBase58(), 1_400_000).serialize().length; } catch (e) { if (/overrun|too large/i.test(e.message)) return Infinity; throw e; } }
  /** Tries it on the node first (a refusal costs nothing), then sends it until it is in or can no longer land. Every step can be run twice: what it makes can be made only once. */
  async send(label, ixs, signers = []) {
    const conn = this.nodes.a, { blockhash, lastValidBlockHeight } = await this.nodes.ask(0, "a blockhash", (c) => c.getLatestBlockhash("confirmed"));
    const size = this.size(ixs, signers); need(size <= 1232, "too-large", `${label}: ${size} bytes, 1232 fit in a transaction`);
    const sim = await this.nodes.ask(0, "a trial", (c) => c.simulateTransaction(this.build(ixs, signers, blockhash, 1_400_000), { commitment: "confirmed" }));
    if (sim.value.err) throw new TrialFailed(label, sim.value.err, sim.value.logs ?? []);
    const cu = Math.min(1_400_000, Math.ceil((sim.value.unitsConsumed ?? 200_000) * 1.25) + 2_000), tx = this.build(ixs, signers, blockhash, cu), sig = bs58.encode(tx.signatures[0]), raw = tx.serialize();
    point(`before ${label}`); this.note({ step: label, sig, state: "sending" });
    await this.nodes.ask(0, "sending", (c) => c.sendRawTransaction(raw, { skipPreflight: true, maxRetries: 0 })); point(`sent ${label}`);
    for (let n = 0; ; n++) {
      const st = (await this.nodes.ask(0, "a signature", (c) => c.getSignatureStatuses([sig]))).value[0];
      if (st?.err) { this.note({ step: label, sig, state: "failed", err: st.err }); throw new TrialFailed(label, st.err, []); }
      if (st && (st.confirmationStatus === "confirmed" || st.confirmationStatus === "finalized")) { this.nodes.since = Math.max(this.nodes.since, st.slot); break; }
      if (n % 4 === 3) { if ((await this.nodes.ask(0, "the height", (c) => c.getBlockHeight("confirmed"))) > lastValidBlockHeight) { this.note({ step: label, sig, state: "expired" }); throw new TrialFailed(label, "it did not land in time", []); }
        conn.sendRawTransaction(raw, { skipPreflight: true, maxRetries: 0 }).catch(() => {}); }
      await sleep(350);
    }
    this.note({ step: label, sig, state: "in" }); point(`in ${label}`); return sig;
  }
}
/** A transaction that the chain refused, or that did not land. The step is looked at again and tried again. */
export class TrialFailed extends Error { constructor(label, err, logs) { super(`${label}: refused by the chain: ${JSON.stringify(err)}${logs.length ? `\n    ${logs.filter((l) => /error|failed|insufficient|Program log/i.test(l)).slice(-4).join("\n    ")}` : ""}`); this.name = "TrialFailed"; this.err = err; this.logs = logs; } }
export const isRefusal = (e) => e instanceof Refused;

/** Makes an empty account at a key of ours. Not CreateAccount: that one fails for ever once somebody has sent a lamport to the address. */
export const allocateAt = ({ payer, at, space, owner, need: lamports, has = 0 }) => [
  ...(lamports > has ? [SystemProgram.transfer({ fromPubkey: payer, toPubkey: at, lamports: lamports - has })] : []),
  SystemProgram.allocate({ accountPubkey: at, space }), SystemProgram.assign({ accountPubkey: at, programId: owner })];
