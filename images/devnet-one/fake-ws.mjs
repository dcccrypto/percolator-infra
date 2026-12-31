// The websocket of a stand-in node: subscriptions to slots and to the chain's own accounts (Sysvar..) are told of a new slot twice a second (a price seat's
// shim and price server need one that moves). Of any other account nothing is said, as by a node when it does not change. `slot` is a function.
import { createHash } from "node:crypto";
/** the clock account: the slot at 0, the time in seconds at 32. A price server does not start on a wrong one */
const clock = (slot) => { const d = Buffer.alloc(40); d.writeBigUInt64LE(BigInt(slot), 0); d.writeBigInt64LE(BigInt(Math.floor(Date.now() / 1000)), 32); return d; };
export function takeWs(q, socket, slot) {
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
      if (m.method === "slotSubscribe") timers.push(setInterval(() => { say({ method: "slotNotification", params: { subscription: id, result: { slot: slot(), parent: slot() - 1, root: slot() - 32 } } }); }, 500));
      if (m.method === "accountSubscribe" && String(m.params?.[0]).startsWith("Sysvar")) timers.push(setInterval(() => say({ method: "accountNotification", params: { subscription: id, result: { context: { slot: slot() }, value: { data: [(m.params[0].startsWith("SysvarC1ock") ? clock(slot()) : Buffer.alloc(48, 1)).toString("base64"), "base64"], owner: "Sysvar1111111111111111111111111111111111111", lamports: 1, executable: false, rentEpoch: 0 } } } }), 500));
    }
  });
}
