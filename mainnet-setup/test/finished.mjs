/** The accounts of a finished practice set-up, as the chain had them (finished.json: public data of a chain that is gone). The programs' bytes come from programs/. */
import { readFileSync } from "node:fs";
import { PublicKey } from "@solana/web3.js";
import { PROGRAMS, derive } from "../lib/plan.mjs";
import { DATA_HEAD } from "../lib/loader.mjs";

const J = JSON.parse(readFileSync(new URL("finished.json", import.meta.url)));
export const plan = J.plan, d = derive(plan), names = Object.keys(J.accounts);
export const address = (n) => J.accounts[n].address;
const first = Object.fromEntries(names.map((n) => { const a = J.accounts[n]; let data = Buffer.from(a.data, "base64"); if (n.startsWith("d:")) data = Buffer.concat([data.subarray(0, DATA_HEAD), readFileSync(new URL(`../programs/${n.slice(2)}.so`, import.meta.url))]); return [n, { owner: new PublicKey(a.owner), lamports: a.lamports, executable: a.executable, data }]; }));
export const account = (n) => first[n];
/** the same account with other bytes at `at` */
export const bytes = (n, at, put) => { const data = Buffer.from(first[n].data); Buffer.from(put).copy(data, at); return { ...first[n], data }; };
export const u64 = (v) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(v)); return b; };
/** two nodes that show this set-up; `edit`, `edit2`: { name: account or null } instead, on both or on the second one. `limits`: spending limits by multisig */
export function show(edit = {}, edit2 = {}, limits = {}) {
  const map = (...more) => { const m = new Map(names.map((n) => [address(n), first[n]])); for (const e of more) for (const [n, a] of Object.entries(e)) m.set(address(n), a); return (ks) => ks.map((k) => m.get(k.toBase58()) ?? null); }, a = map(edit), b = map(edit, edit2);
  return { plan, d, nodes: { each: async (ks) => [a(ks), b(ks)], both: async (ks) => a(ks), owned: async (_, start) => Object.entries(limits).filter(([n]) => start.subarray(8).equals(d.multisig[n].toBuffer())).flatMap(([, l]) => l) } };
}
export { PROGRAMS };
