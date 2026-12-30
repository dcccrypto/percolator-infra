/** One node provider, asked by plain JSON-RPC, only to read. A provider's address may carry its key: errors name the host and nothing else. */
import { hostOf } from "../../lib/words.mjs";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const account = (a) => a && { owner: a.owner, data: Buffer.from(a.data[0], "base64"), executable: a.executable, lamports: a.lamports };

export class Node {
  constructor(url, { timeoutMs = 20_000 } = {}) { this.url = url; this.host = hostOf(url); this.timeoutMs = timeoutMs; }

  async call(method, params, tries = 3) {
    for (let n = 1; ; n++) {
      try {
        const r = await fetch(this.url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }), signal: AbortSignal.timeout(this.timeoutMs) });
        if (!r.ok) throw new Error(`status ${r.status}`);
        const j = await r.json();
        if (j.error) throw new Error(`${j.error.code} ${j.error.message}`);
        if (j.result === undefined) throw new Error("no result");
        return j.result;
      } catch (e) {
        if (n >= tries) throw new Error(`${this.host} does not answer ${method}: ${String(e.cause?.code ?? e.message).replaceAll(this.url, "...").slice(0, 160)}`);
        await sleep(400 * n);
      }
    }
  }

  genesis() { return this.call("getGenesisHash", []); }
  slot() { return this.call("getSlot", [{ commitment: "confirmed" }]); }

  /** accounts in the order of `keys` (null where there is none), and the oldest and newest slot that an answer was read at */
  async accounts(keys, { dataSlice, minContextSlot } = {}) {
    const out = []; let slot = Infinity, latest = 0;
    for (let i = 0; i < keys.length; i += 100) {
      const r = await this.call("getMultipleAccounts", [keys.slice(i, i + 100), { commitment: "confirmed", encoding: "base64", ...(dataSlice ? { dataSlice } : {}), ...(minContextSlot ? { minContextSlot } : {}) }], 6);
      if (!Array.isArray(r.value)) throw new Error(`${this.host}: no list of accounts`);
      slot = Math.min(slot, r.context.slot); latest = Math.max(latest, r.context.slot); out.push(...r.value.map(account));
    }
    return { slot: keys.length ? slot : 0, latest, list: out };
  }

  /** every account of `program` that passes the filters, and the slot of the answer */
  async owned(program, { filters, dataSlice } = {}) {
    const r = await this.call("getProgramAccounts", [program, { commitment: "confirmed", encoding: "base64", withContext: true, ...(filters ? { filters } : {}), ...(dataSlice ? { dataSlice } : {}) }]);
    if (!Array.isArray(r.value)) throw new Error(`${this.host}: no list of the program's accounts`);
    return { slot: r.context.slot, list: r.value.map((x) => ({ pubkey: x.pubkey, ...account(x.account) })) };
  }
}
