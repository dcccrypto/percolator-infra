// Answers just enough JSON-RPC for the stack to boot with nothing on chain. Devnet genesis, empty results. A websocket is refused, and its path printed:
// that shows which url a client was given. An optional second argument names a JSON file of accounts that do exist: { address: { owner, data (base64) } }.
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
const port = Number(process.argv[2] ?? 18899); let slot = 1000;
const accounts = process.argv[3] ? JSON.parse(readFileSync(process.argv[3], "utf8")) : {};
const account = (k) => (accounts[k] ? { owner: accounts[k].owner, data: [accounts[k].data, "base64"], lamports: 1_000_000, executable: false, rentEpoch: 0, space: Buffer.from(accounts[k].data, "base64").length } : null);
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
  const one = (x) => ({ jsonrpc: "2.0", id: x.id, result: answer(x.method, x.params) });
  r.setHeader("content-type", "application/json"); r.end(JSON.stringify(Array.isArray(j) ? j.map(one) : one(j)));
}); });
server.on("upgrade", (q, socket) => { console.log(`upgrade ${q.url}`); socket.destroy(); });
server.listen(port, "127.0.0.1");
