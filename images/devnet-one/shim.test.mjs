// shim.mjs's websocket lines, with stand-ins for `ws` and `bs58` (the image installs them; CI's check job does not). What a stand-in line does is its host name:
// good = brings the blockhash; refuses = answers every subscription with an error; nohash = alive (program writes) but never a blockhash.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

const FAKE_WS = `
import { EventEmitter } from "node:events"; import { appendFileSync } from "node:fs";
export default class WebSocket extends EventEmitter {
  constructor(url) { super(); this.url = url; this.host = new URL(url).hostname.split(".")[0]; this.readyState = 0; this.slot = 100; appendFileSync(process.env.FAKE_LOG, url + "\\n");
    setTimeout(() => { if (this.readyState) return; this.readyState = 1; this.emit("open"); this.emit("error", new Error("said by " + url)); this.timer = setInterval(() => this.say(), 200); }, 20); }
  say() { const at = { context: { slot: ++this.slot } };
    if (this.host === "good") this.msg({ method: "accountNotification", params: { subscription: 1, result: { ...at, value: { data: [Buffer.alloc(48, 7).toString("base64"), "base64"] } } } });
    if (this.host === "nohash") this.msg({ method: "programNotification", params: { result: { ...at, value: { pubkey: "k", account: { owner: "p", data: ["", "base64"] } } } } }); }
  msg(j) { this.emit("message", JSON.stringify(j)); }
  send(t) { const q = JSON.parse(t); if (this.host === "refuses") setTimeout(() => this.msg({ id: q.id, error: { message: "no" } }), 10); }
  ping() {}
  terminate() { if (this.readyState === 3) return; this.readyState = 3; clearInterval(this.timer); setTimeout(() => this.emit("close"), 5); }
}
`;
const free = () => new Promise((ok) => { const s = createServer(); s.listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => ok(port)); }); });
const KEYS = ["paid-key-0123456789abcdef", "more-key-0123456789abcdef"];

/** runs the shim with these lines until `want(health)` or `ms`; -> the last health, the hosts it dialled, its output */
async function run(t, { paid, more, last = "good" }, want, ms) {
  const d = mkdtempSync(join(tmpdir(), "shim-"));
  for (const [name, src] of [["ws", FAKE_WS], ["bs58", "export default { encode: () => 'hash' };\n"]]) {
    mkdirSync(join(d, "node_modules", name), { recursive: true });
    writeFileSync(join(d, "node_modules", name, "package.json"), JSON.stringify({ name, type: "module", exports: "./index.js" }));
    writeFileSync(join(d, "node_modules", name, "index.js"), src);
  }
  copyFileSync(new URL("./shim.mjs", import.meta.url), join(d, "shim.mjs"));
  writeFileSync(join(d, "key"), KEYS[0]);
  if (more) writeFileSync(join(d, "more"), more.map((h) => `ws://${h}.test/v2/${KEYS[1]}\n`).join(""));
  const port = await free(), log = join(d, "dialled");
  const child = spawn(process.execPath, [join(d, "shim.mjs")], { env: { PATH: process.env.PATH, PORT: String(port), UP: "http://127.0.0.1:9", WSS: `ws://${last}.test/`, WSS_KEY: join(d, "key"), WSS_PAID: `ws://${paid}.test/?k=`, FAKE_LOG: log, ...(more && { WSS_MORE: join(d, "more") }) } });
  let out = "";
  for (const s of [child.stdout, child.stderr]) s.on("data", (x) => (out += x));
  t.after(() => { child.kill("SIGKILL"); rmSync(d, { recursive: true, force: true }); });
  let health = null;
  for (const t0 = Date.now(); Date.now() - t0 < ms; ) {
    await new Promise((r) => setTimeout(r, 200));
    try { health = await (await fetch(`http://127.0.0.1:${port}/`)).json(); } catch { continue; }
    if (want(health)) break;
  }
  const dialled = readFileSync(log, "utf8").split("\n").filter(Boolean).map((u) => new URL(u).hostname.split(".")[0]);
  for (const key of KEYS) assert.ok(!out.includes(key), `a key of a line is in the log: ${out}`);
  return { health, dialled, out };
}
const fed = (h) => h.ok && h.hashSlot > 0;

test("a line that refuses subscriptions is left for the next one", async (t) => {
  const r = await run(t, { paid: "refuses" }, fed, 6_000);
  assert.ok(fed(r.health), r.out);
  assert.deepEqual(r.dialled.slice(0, 2), ["refuses", "good"]);
  assert.equal(r.health.ws, "free");
});

test("the further lines of WSS_MORE come between the paid one and the free one", async (t) => {
  const r = await run(t, { paid: "refuses", more: ["good"], last: "refuses" }, fed, 6_000);
  assert.ok(fed(r.health), r.out);
  assert.deepEqual(r.dialled.slice(0, 2), ["refuses", "good"]);
  assert.equal(r.health.ws, "paid 2");
});

test("a line that is alive but brings no blockhash for 10 s is left", async (t) => {
  const r = await run(t, { paid: "nohash" }, fed, 16_000);
  assert.ok(fed(r.health), r.out);
  assert.deepEqual(r.dialled.slice(0, 2), ["nohash", "good"]);
});
