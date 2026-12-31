// Answers just enough JSON-RPC for the stack to boot with nothing on chain. Devnet genesis, empty results. A websocket is refused, and its path printed:
// that shows which url a client was given. An optional second argument names a JSON file of accounts that do exist: { address: { owner, data (base64) } }.
// NOLISTS=1: every getProgramAccounts is refused with 429, as the free nodes do to AWS.
// With a third argument "ws" the websocket is taken instead: slot and account subscriptions are told of a new slot twice a second (a price seat's
// shim and price server need one that moves).
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { takeWs } from "./fake-ws.mjs";
const port = Number(process.argv[2] ?? 18899); let slot = 1000; setInterval(() => (slot += 1), 400); // a chain moves whether or not it is asked
const accounts = process.argv[3] ? JSON.parse(readFileSync(process.argv[3], "utf8")) : {};
// the chain's clock, at this host's time: slot @0, unix time @32
const clock = () => { const d = Buffer.alloc(40); d.writeBigUInt64LE(BigInt(slot), 0); d.writeBigInt64LE(BigInt(Math.floor(Date.now() / 1000)), 32); return { owner: "Sysvar1111111111111111111111111111111111111", data: d.toString("base64") }; };
const account = (k) => { const from = k === "SysvarC1ock11111111111111111111111111111111" ? { [k]: clock() } : accounts; return from[k] ? { owner: from[k].owner, data: [from[k].data, "base64"], lamports: 1_000_000, executable: false, rentEpoch: 0, space: Buffer.from(from[k].data, "base64").length } : null; };
const ctx = (value) => ({ context: { slot }, value });
const answer = (m, p) => {
  if (m === "getGenesisHash") return "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG";
  if (m === "getSlot" || m === "getBlockHeight") return ++slot;
  if (m === "getBlockTime") return Math.floor(Date.now() / 1000);
  if (m === "getVersion") return { "solana-core": "3.0.0", "feature-set": 1 };
  if (m === "getMultipleAccounts") return ctx((p?.[0] ?? []).map(account));
  if (m === "getAccountInfo") return ctx(account(p?.[0]));
  if (m === "getBalance") return ctx(2_000_000_000);
  if (m === "getProgramAccounts") return p?.[1]?.withContext ? ctx([]) : [];
  if (m === "getSignaturesForAddress") return [];
  if (m === "getLatestBlockhash") return ctx({ blockhash: "11111111111111111111111111111111", lastValidBlockHeight: slot + 150 });
  if (m === "getSignatureStatuses") return ctx((p?.[0] ?? []).map(() => null));
  return null;
};
const server = createServer((q, r) => { let b = ""; q.on("data", (d) => (b += d)).on("end", () => {
  let j; try { j = JSON.parse(b); } catch { r.end("ok"); return; }
  if (process.env.NOLISTS && [j].flat().some((x) => x.method === "getProgramAccounts")) { r.statusCode = 429; r.end(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: 429, message: "Too many requests for a specific RPC call" } })); return; }
  const one = (x) => ({ jsonrpc: "2.0", id: x.id, result: answer(x.method, x.params) });
  r.setHeader("content-type", "application/json"); r.end(JSON.stringify(Array.isArray(j) ? j.map(one) : one(j)));
}); });
server.on("upgrade", (q, socket) => {
  console.log(`upgrade ${q.url}`);
  if (process.argv[4] !== "ws") return void socket.destroy();
  takeWs(q, socket, () => slot);
});
server.listen(port, "127.0.0.1");
