// Answers just enough JSON-RPC for the stack to boot with nothing on chain. Devnet genesis, empty results. A websocket is refused, and its path printed:
// that shows which url a client was given. An optional second argument names a JSON file of accounts that do exist: { address: { owner, data (base64) } }.
// NOLISTS=1: every getProgramAccounts is refused with 429, as the free nodes do to AWS.
// With a third argument "ws" the websocket is taken instead: slot and account subscriptions are told of a new slot twice a second (a price seat's
// shim and price server need one that moves).
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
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
  const accept = createHash("sha1").update(`${q.headers["sec-websocket-key"]}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest("base64");
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
  const frame = (op, data) => { const n = data.length, head = n < 126 ? Buffer.from([0x80 | op, n]) : Buffer.from([0x80 | op, 126, n >> 8, n & 255]); socket.write(Buffer.concat([head, data])); };
  const say = (o) => frame(1, Buffer.from(JSON.stringify({ jsonrpc: "2.0", ...o })));
  let subs = 0, got = Buffer.alloc(0); const timers = [];
  socket.on("error", () => {}).on("close", () => timers.forEach(clearInterval));
  socket.on("data", (d) => {
    for (got = Buffer.concat([got, d]); got.length >= 6;) {
      let n = got[1] & 127, at = 2;
      if (n === 126) { if (got.length < 8) return; n = got.readUInt16BE(2); at = 4; }
      if (got.length < at + 4 + n) return;
      const op = got[0] & 15, mask = got.subarray(at, at + 4), data = Buffer.from(got.subarray(at + 4, at + 4 + n).map((x, i) => x ^ mask[i % 4]));
      got = got.subarray(at + 4 + n);
      if (op === 8) return void socket.end();
      if (op === 9) { frame(10, data); continue; }
      if (op !== 1) continue;
      const m = JSON.parse(data.toString());
      if (m.id === undefined) continue;
      const id = ++subs;
      say({ id: m.id, result: id });
      if (m.method === "slotSubscribe") timers.push(setInterval(() => { say({ method: "slotNotification", params: { subscription: id, result: { slot, parent: slot - 1, root: slot - 32 } } }); }, 500));
      if (m.method === "accountSubscribe") timers.push(setInterval(() => say({ method: "accountNotification", params: { subscription: id, result: ctx({ data: [Buffer.alloc(48, 1).toString("base64"), "base64"], owner: "Sysvar1111111111111111111111111111111111111", lamports: 1, executable: false, rentEpoch: 0 }) } }), 500));
    }
  });
});
server.listen(port, "127.0.0.1");
