// The site's shared store for its limits (faucet, quotes, requests by address), in place of Upstash. The app keeps its own client:
// same UPSTASH_REDIS_REST_URL / _TOKEN. It answers the two commands that client sends, and nothing else:
//   evalsha <the sliding window of @upstash/ratelimit 2.0.8> 3 <this window> <the one before> "" <limit> <now ms> <window ms> <cost>
//   set <key> <value> nx ex <seconds>
// No script is ever run: the window is the function below. Another version of the library sends another hash and gets an error, which the app
// treats as "store away" (the faucet closes), so a change shows at once. Keys are kept with a time to live and written to a file.
import { createHash, timingSafeEqual } from "node:crypto";
import { readFileSync, renameSync, writeFileSync } from "node:fs";
import http from "node:http";
import { pathToFileURL } from "node:url";

export const SCRIPT = "977fb636fb5ceb7e98a96d1b3a1272ba018efdae"; // slidingWindow.limit, one region
const MAX_KEYS = 100_000, // written in one go: more would hold up the calls for too long
   MAX_KEY = 512, MAX_BODY = 64 * 1024, MAX_COMMANDS = 100, WEEK = 7 * 86_400_000; // the app's longest window is a day

const bad = (why) => { throw new Error(`ERR ${why}`); };
const int = (v, min, max) => (Number.isSafeInteger(v) && v >= min && v <= max ? v : bad("a number is out of range"));
const key = (v) => (typeof v === "string" && v.length > 0 && v.length <= MAX_KEY ? v : bad("a key is empty or too long"));

export class Store {
  map = new Map(); // key -> [value, expires at, ms]
  dirty = false;
  swept = 0;
  constructor({ clock = Date.now, max = MAX_KEYS } = {}) { this.clock = clock; this.max = max; }
  get(k) {
    const e = this.map.get(k);
    if (e && e[1] > this.clock()) return e[0];
    if (e) { this.map.delete(k); this.dirty = true; }
    return undefined;
  }
  sweep() {
    const now = this.clock();
    this.swept = now;
    for (const [k, e] of this.map) if (e[1] <= now) { this.map.delete(k); this.dirty = true; }
  }
  put(k, value, expires) {
    if (!this.map.has(k) && this.map.size >= this.max) {
      if (this.clock() - this.swept >= 1_000) this.sweep();
      if (this.map.size >= this.max) bad("the store is full"); // never drop a live count: that would hand out a new allowance
    }
    this.map.set(k, [value, expires]);
    this.dirty = true;
  }
  run(c) {
    if (!Array.isArray(c) || typeof c[0] !== "string") bad("a command is a list");
    const name = c[0].toLowerCase();
    if (name === "evalsha" && c.length === 10) {
      if (c[1] !== SCRIPT) bad("unknown script");
      if (c[2] !== 3 || c[5] !== "") bad("the window takes two keys and no dynamic limit");
      const cur = key(c[3]), prev = key(c[4]), limit = int(c[6], 0, 1e9), now = int(c[7], 1, Number.MAX_SAFE_INTEGER), window = int(c[8], 1_000, WEEK), cost = int(c[9], 1, 10_000);
      const count = (k) => { const v = this.get(k) ?? 0; return Number.isSafeInteger(v) ? v : bad("that key holds no count"); };
      const current = count(cur), before = Math.floor((1 - (now % window) / window) * count(prev));
      if (before + current >= limit) return [-1, limit];
      this.put(cur, current + cost, current === 0 ? this.clock() + window * 2 + 1_000 : this.map.get(cur)[1]);
      return [limit - (current + cost + before), limit];
    }
    if (name === "set" && c.length === 6 && String(c[3]).toLowerCase() === "nx" && String(c[4]).toLowerCase() === "ex") {
      const k = key(c[1]), v = c[2], ttl = int(c[5], 1, WEEK / 1000);
      if (!(Number.isSafeInteger(v) || (typeof v === "string" && v.length <= MAX_KEY))) bad("a value is a short string or a number");
      if (this.get(k) !== undefined) return null;
      this.put(k, v, this.clock() + ttl * 1000);
      return "OK";
    }
    return bad("only the app's two commands");
  }
  dump() { this.sweep(); return JSON.stringify([...this.map].map(([k, [v, x]]) => [k, v, x])); }
  load(text) {
    const now = this.clock();
    for (const [k, v, x] of JSON.parse(text)) if (typeof k === "string" && x > now && this.map.size < this.max) this.map.set(k, [v, x]);
  }
}

const digest = (s) => createHash("sha256").update(s).digest();

/** The HTTP side. `rate` commands a second (twice that at once) from whoever holds the token. */
export function server(store, token, { rate = 500, clock = Date.now } = {}) {
  if (typeof token !== "string" || token.length < 32) throw new Error("the token is 32 characters or more");
  const want = digest(`Bearer ${token}`);
  let left = 2 * rate, at = clock();
  const stats = { commands: 0, refused: 0, unauthorised: 0 };
  const srv = http.createServer({ maxHeaderSize: 8 * 1024 }, (req, res) => {
    const send = (status, body) => { const text = JSON.stringify(body); res.writeHead(status, { "content-type": "application/json", "content-length": Buffer.byteLength(text), "cache-control": "no-store" }); res.end(text); };
    const stop = (status, error) => { req.resume(); res.shouldKeepAlive = false; send(status, { error }); };
    // no token: the connection is closed with the answer, so that idle ones from anybody cannot fill the places
    if (req.method === "GET" && req.url === "/health") { res.shouldKeepAlive = false; return send(200, { ok: true }); }
    if (req.method !== "POST" || (req.url !== "/" && req.url !== "/pipeline")) return stop(404, "ERR nothing here");
    if (!timingSafeEqual(digest(String(req.headers.authorization ?? "")), want)) { stats.unauthorised++; return stop(401, "ERR unauthorised"); }
    const parts = [];
    let size = 0;
    req.on("data", (d) => {
      size += d.length;
      if (size <= MAX_BODY) parts.push(d);
      else if (!res.headersSent) { res.shouldKeepAlive = false; send(413, { error: "ERR too large" }); }
    });
    req.on("error", () => {});
    req.on("end", () => {
      if (res.headersSent) return;
      let body;
      try { body = JSON.parse(Buffer.concat(parts).toString("utf8")); } catch { return send(400, { error: "ERR not JSON" }); }
      const many = req.url === "/pipeline";
      if (!Array.isArray(body) || (many && body.length > MAX_COMMANDS)) return send(400, { error: "ERR not a list of commands" });
      const commands = many ? body : [body];
      const now = clock();
      left = Math.min(2 * rate, left + ((now - at) / 1000) * rate);
      at = now;
      if (left < commands.length) { stats.refused++; return send(429, { error: "ERR too many requests" }); }
      left -= commands.length;
      stats.commands += commands.length;
      const out = commands.map((c) => { try { return { result: store.run(c) }; } catch (e) { stats.refused++; return { error: e.message }; } });
      send(many || !out[0].error ? 200 : 400, many ? out : out[0]);
    });
  });
  srv.maxConnections = 512;
  srv.headersTimeout = 10_000;
  srv.requestTimeout = 10_000;
  srv.keepAliveTimeout = 95_000; // longer than the tunnel keeps an idle connection, so it never writes into a closing one
  srv.stats = stats;
  return srv;
}

/** Reads the file, serves, writes the file once a second when something changed and once on the way out. */
export function main(env = process.env, log = (l) => console.log(l)) {
  const token = readFileSync(env.LIMITS_TOKEN_FILE, "utf8").trim(), path = env.LIMITS_FILE;
  const store = new Store();
  try { store.load(readFileSync(path, "utf8")); } catch (e) { if (e.code !== "ENOENT") log(`limits: the file could not be read, starting empty (${e.code ?? e.name})`); }
  const srv = server(store, token, { rate: Number(env.LIMITS_RATE ?? 500) });
  let due = 0, failed = false;
  const save = () => {
    if (!store.dirty) return;
    const began = Date.now();
    try {
      store.dirty = false;
      writeFileSync(`${path}.new`, store.dump(), { mode: 0o600 });
      renameSync(`${path}.new`, path);
      failed = false;
    } catch (e) { store.dirty = true; if (!failed) log(`limits: cannot write ${path} (${e.code ?? e.name})`); failed = true; }
    due = Date.now() + 10 * (Date.now() - began); // a very large store is written less often
  };
  const timer = setInterval(() => { if (Date.now() >= due) save(); }, 1_000);
  const every = setInterval(() => { store.sweep(); log(`limits: keys=${store.map.size} commands=${srv.stats.commands} refused=${srv.stats.refused} unauthorised=${srv.stats.unauthorised}`); }, 300_000);
  const stop = () => { clearInterval(timer); clearInterval(every); srv.close(); srv.closeAllConnections(); save(); };
  srv.listen(Number(env.LIMITS_PORT ?? 24880), "127.0.0.1", () => log(`limits: listening, ${store.map.size} keys from before`));
  return { srv, store, stop };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const app = main();
  for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => { app.stop(); process.exit(0); });
}
