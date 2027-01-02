// src/lean-sol-pusher.ts
import { Connection as Connection3, PublicKey as PublicKey8 } from "@solana/web3.js";

// src/lean/keepalive-fetch.ts
import * as https from "node:https";
var MAIN_LANE = { name: "main", sockets: 3, deadlineMs: null };
var methodOf = (body) => {
  try {
    const j = JSON.parse(body);
    return typeof j?.method === "string" ? j.method : "";
  } catch {
    return "";
  }
};
function createKeepAliveFetch(o = {}) {
  const stats = { requests: 0, socketsCreated: 0 }, agents = /* @__PURE__ */ new Map();
  const agentOf = (lane) => {
    let agent = agents.get(lane.name);
    if (agent) return agent;
    const n = lane === MAIN_LANE ? o.maxSockets ?? lane.sockets : lane.sockets;
    agent = new https.Agent({ keepAlive: true, keepAliveMsecs: o.keepAliveMsecs ?? 3e4, maxSockets: n, maxFreeSockets: n, scheduling: "fifo", ...o.agentOpts ?? {} });
    const origCreate = agent.createConnection.bind(agent);
    agent.createConnection = (...a) => {
      stats.socketsCreated++;
      return origCreate(...a);
    };
    agents.set(lane.name, agent);
    return agent;
  };
  const fallback = o.fallback ?? ((i, init) => fetch(i, init));
  const f = (input, init) => {
    const url = typeof input === "string" ? new URL(input) : input instanceof URL ? input : new URL(input.url);
    if (url.protocol !== "https:" || typeof init?.body !== "string") return fallback(input, init);
    stats.requests++;
    const lane = o.laneOf ? o.laneOf(methodOf(init.body)) : MAIN_LANE;
    let timer;
    return new Promise((resolve2, reject) => {
      const headers = {};
      new Headers(init.headers).forEach((v, k) => {
        headers[k] = v;
      });
      headers["content-length"] = String(Buffer.byteLength(init.body));
      const req = https.request(url, { method: init.method ?? "POST", headers, agent: agentOf(lane) }, (res) => {
        const chunks = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () => {
          const h = new Headers();
          for (const [k, v] of Object.entries(res.headers)) if (v !== void 0) h.set(k, Array.isArray(v) ? v.join(", ") : v);
          const status = res.statusCode ?? 0;
          resolve2(new Response(status === 204 || status === 304 ? null : Buffer.concat(chunks), { status, headers: h }));
        });
        res.on("error", reject);
      });
      req.setTimeout(o.timeoutMs ?? 3e4, () => req.destroy(new Error("request timed out")));
      if (lane.deadlineMs !== null) timer = setTimeout(() => {
        const e = new Error("request timed out");
        reject(e);
        req.destroy(e);
      }, lane.deadlineMs);
      const sig = init.signal;
      if (sig) {
        if (sig.aborted) {
          req.destroy(Object.assign(new Error("This operation was aborted"), { name: "AbortError" }));
        } else sig.addEventListener("abort", () => req.destroy(Object.assign(new Error("This operation was aborted"), { name: "AbortError" })), { once: true });
      }
      req.on("error", reject);
      req.end(init.body);
    }).finally(() => clearTimeout(timer));
  };
  return { fetch: f, stats, destroy: () => {
    for (const a of agents.values()) a.destroy();
  } };
}

// src/lean/mainnet-guard.ts
import * as fs from "node:fs";
import { execFileSync } from "node:child_process";
import { Keypair } from "@solana/web3.js";

// src/rpc-failover.ts
var GENESIS_HASH = {
  devnet: "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG",
  mainnet: "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d"
};

// src/lean/mainnet-guard.ts
function assertMainnetRpcUrl(url, what) {
  let u;
  try {
    u = new URL(url);
  } catch {
    throw new Error(`${what} is not a URL (value withheld: it may carry a key)`);
  }
  const loopback = u.hostname === "127.0.0.1" || u.hostname === "localhost";
  if (u.protocol !== "https:" && !(u.protocol === "http:" && loopback)) throw new Error(`${what} must be https on mainnet (http only for 127.0.0.1 / localhost)`);
}
function lsShowsAcl(out) {
  const lines = out.split("\n");
  return /^\S+\+(\s|$)/.test(lines[0] ?? "") || lines.slice(1).some((l) => /^\s*\d+:\s/.test(l));
}
function darwinHasAcl(p) {
  return lsShowsAcl(execFileSync("/bin/ls", ["-led", "--", p], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }));
}
function readSecretFile(path3, o) {
  const x = o.fsx ?? fs;
  const shown = path3;
  let rp = path3;
  if (x.realpathSync || !o.fsx) {
    try {
      rp = (x.realpathSync ?? fs.realpathSync)(path3);
    } catch {
      throw new Error(`${o.what}: cannot read ${shown}`);
    }
  }
  path3 = rp;
  let st;
  try {
    st = x.statSync(path3);
  } catch {
    throw new Error(`${o.what}: cannot read ${path3}`);
  }
  if (!st.isFile()) throw new Error(`${o.what}: ${path3} is not a regular file`);
  const problem = (msg) => {
    if (o.cluster === "mainnet") throw new Error(msg);
    o.warn?.(`WARNING ${msg}`);
  };
  const uid = typeof process.getuid === "function" ? process.getuid() : null;
  if (uid !== null && st.uid !== uid) problem(`${o.what}: ${path3} is owned by uid ${st.uid}, not the current user (uid ${uid}); the key file must be yours`);
  if (st.mode & 63) problem(`${o.what}: ${path3} has mode ${(st.mode & 511).toString(8)}; it must be 0600 (chmod 600)`);
  const probe = o.acl ?? (o.fsx || process.platform !== "darwin" ? null : darwinHasAcl);
  if (probe) {
    let acl = null;
    try {
      acl = probe(path3);
    } catch {
    }
    if (acl === null) problem(`${o.what}: cannot check ${path3} for an extended ACL (ls -led failed)`);
    else if (acl) problem(`${o.what}: ${path3} has an extended ACL (ls -le shows it); remove it (chmod -N) so only the owner can read the key`);
  }
  try {
    return x.readFileSync(path3, "utf8");
  } catch {
    throw new Error(`${o.what}: cannot read ${path3}`);
  }
}
function loadKeypairFile(path3, o) {
  const text3 = readSecretFile(path3, o);
  let arr;
  try {
    arr = JSON.parse(text3);
  } catch {
    throw new Error(`${o.what}: ${path3} is not a JSON keypair file`);
  }
  if (!Array.isArray(arr) || arr.length !== 64 || arr.some((b) => !Number.isInteger(b) || b < 0 || b > 255)) throw new Error(`${o.what}: ${path3} is not a 64-byte keypair array`);
  try {
    return Keypair.fromSecretKey(Uint8Array.from(arr));
  } catch {
    throw new Error(`${o.what}: ${path3} is not a valid keypair`);
  }
}

// src/lean/price/settings.ts
var sleep = (ms) => new Promise((r2) => {
  setTimeout(r2, ms);
});

// src/lean/pushfeed/client.ts
import { PublicKey, TransactionInstruction, SystemProgram } from "@solana/web3.js";
var w = (pubkey, isSigner = false) => ({ pubkey, isSigner, isWritable: true });
var r = (pubkey, isSigner = false) => ({ pubkey, isSigner, isWritable: false });
var ROOT_SIZE = 192;
var SET_SIZE = 640;
var FEED_SIZE = 512;
var KEYS_MAX = 8;
var BATCH_MAX = 28;
var MAX_PRICE = 1000000000000n;
var ROOT_SEED = Buffer.from("pfrt");
var BPF_UPGRADEABLE = new PublicKey("BPFLoaderUpgradeab1e11111111111111111111111");
var CANON = {
  kMin: 2n,
  nMin: 3,
  ageSlots: [50n, 100n],
  ageSecs: [20n, 60n],
  futureSecsMax: 30n,
  band: [10n, 100n],
  confCap: [10n, 100n],
  delay: [216000n, 2160000n],
  ttlMult: 7n
};
var KIND = { addKey: 1, setParams: 2, setPolicy: 3, closeFeed: 4 };
var deriveRoot = (prog) => PublicKey.findProgramAddressSync([ROOT_SEED], prog);
var u64 = (b, off, v) => b.writeBigUInt64LE(BigInt.asUintN(64, v), off);
function readParams(b, off) {
  return {
    k: b.readBigUInt64LE(off),
    maxAgeSlots: b.readBigUInt64LE(off + 8),
    maxAgeSecs: b.readBigUInt64LE(off + 16),
    maxFutureSecs: b.readBigUInt64LE(off + 24),
    bandBps: b.readBigUInt64LE(off + 32),
    confCapBps: b.readBigUInt64LE(off + 40)
  };
}
var policyTagOf = (policyHash) => policyHash.readUInt32LE(0);
function post(prog, a) {
  const B = a.entries.length;
  const d = Buffer.alloc(40 + 32 * B);
  d[0] = 3;
  d[1] = a.keyIdx;
  d[2] = B;
  (a.digest ?? Buffer.alloc(32)).copy(d, 8, 0, 32);
  a.entries.forEach((e, i) => {
    const o = 40 + 32 * i;
    u64(d, o, e.price);
    u64(d, o + 8, e.conf);
    u64(d, o + 16, e.pubTime);
    d.writeUInt32LE(e.policyTag >>> 0, o + 24);
  });
  return new TransactionInstruction({ programId: prog, data: d, keys: [r(a.pusher, true), r(a.set), ...a.entries.map((e) => w(e.feed))] });
}
var pk = (b, off) => new PublicKey(b.subarray(off, off + 32));
function parseRoot(b) {
  return {
    magic: b.readUInt32LE(0),
    version: b[4],
    bump: b[5],
    admin: pk(b, 8),
    guardian: pk(b, 40),
    pauser0: pk(b, 72),
    pauser1: pk(b, 104),
    armed0: b[136] === 1,
    armed1: b[137] === 1,
    addDelaySlots: b.readBigUInt64LE(144),
    setCount: b.readBigUInt64LE(152),
    feedCount: b.readBigUInt64LE(160)
  };
}
function parseSet(b) {
  const keys = [];
  for (let i = 0; i < KEYS_MAX; i++) {
    const o = 200 + 48 * i;
    keys.push({ key: pk(b, o), activeFrom: b.readBigUInt64LE(o + 32), gen: b.readUInt32LE(o + 40), live: b[o + 44] === 1 });
  }
  return {
    magic: b.readUInt32LE(0),
    version: b[4],
    nLive: b[5],
    params: readParams(b, 8),
    prev: readParams(b, 56),
    pending: { kind: b[104], idx: b[105], proposeSlot: b.readBigUInt64LE(112), effectiveSlot: b.readBigUInt64LE(120), payload: Buffer.from(b.subarray(128, 176)) },
    keys
  };
}
function parseFeed(b) {
  const posts = [];
  for (let i = 0; i < KEYS_MAX; i++) {
    const o = 120 + 40 * i;
    posts.push({ price: b.readBigUInt64LE(o), conf: b.readBigUInt64LE(o + 8), pubTime: b.readBigUInt64LE(o + 16), postSlot: b.readBigUInt64LE(o + 24), gen: b.readUInt32LE(o + 32) });
  }
  return {
    magic: b.readUInt32LE(0),
    price: b.readBigUInt64LE(8),
    conf: b.readBigUInt64LE(16),
    publishSlot: b.readBigUInt64LE(24),
    magic2: b.readUInt32LE(32),
    version: b[36],
    paused: b[37] === 1,
    unitExp: b.readInt8(38),
    set: pk(b, 40),
    policyHash: Buffer.from(b.subarray(72, 104)),
    lastAggSlot: b.readBigUInt64LE(104),
    aggCount: b.readBigUInt64LE(112),
    posts,
    pending: { kind: b[440], proposeSlot: b.readBigUInt64LE(448), effectiveSlot: b.readBigUInt64LE(456), policy: Buffer.from(b.subarray(464, 496)) }
  };
}

// src/lean/pushfeed/log.ts
var Said = class extends Error {
};
function errText(e) {
  if (e instanceof Said) return e.message;
  const x = e, net = String(x?.cause?.code ?? "");
  return `error ${Number.isSafeInteger(x?.code) ? x.code : /(?:^|Error: )([45]\d\d)\b/.exec(String(x?.message ?? ""))?.[1] ?? (/^(E[A-Z]{3,12}|UND_ERR_[A-Z_]{3,24})$/.test(net) ? net : "without a number")}`;
}
var fmt = (v) => {
  const s = typeof v === "bigint" ? v.toString() : typeof v === "string" ? v : JSON.stringify(v);
  return /[\s"=]/.test(s) ? JSON.stringify(s) : s;
};
function pfp(event, fields2 = {}) {
  return `PFP ${event}` + Object.entries(fields2).filter(([, v]) => v !== void 0).map(([k, v]) => ` ${k}=${fmt(v)}`).join("");
}

// src/lean/pushfeed/endpoints.ts
import { Connection } from "@solana/web3.js";
var MAINNET_GENESIS = GENESIS_HASH.mainnet;
var DEVNET_GENESIS = GENESIS_HASH.devnet;
var EndpointRing = class {
  constructor(urls, expected, getGenesis, make = (u) => new Connection(u, { commitment: "confirmed", disableRetryOnRateLimit: true }), log2 = () => {
  }, sleep2 = (ms) => new Promise((r2) => setTimeout(r2, ms))) {
    this.urls = urls;
    this.expected = expected;
    this.getGenesis = getGenesis;
    this.make = make;
    this.log = log2;
    this.sleep = sleep2;
    if (!urls.length) throw new Said("no rpc endpoint");
    this.conns = urls.map((u) => this.make(u));
  }
  urls;
  expected;
  getGenesis;
  make;
  log;
  sleep;
  i = 0;
  fails = 0;
  conns;
  /** a wrong genesis is final; an unreachable / rate-limited endpoint is retried `attempts` times (free RPCs answer 429 when several pushers start together) */
  async genesis(i, attempts = 1) {
    for (let a = 1; ; a++) {
      try {
        return await this.getGenesis(this.urls[i]) === this.expected ? "ok" : "wrong";
      } catch {
        if (a >= attempts) return "away";
        await this.sleep(500 * 2 ** (a - 1));
      }
    }
  }
  async genesisOk(i, attempts = 1) {
    return await this.genesis(i, attempts) === "ok";
  }
  /** every endpoint must report the expected genesis (fail closed). `oneIsEnough`: one that is away may stay away (nothing is asked of it before it has shown its genesis), one on another chain may not */
  async verifyAll(oneIsEnough = false) {
    if (oneIsEnough) {
      const all = await Promise.all(this.urls.map((_, i) => this.genesis(i, 4))), wrong = all.indexOf("wrong"), first = all.indexOf("ok");
      if (wrong >= 0) throw new Said(`refusing to run: rpc endpoint #${wrong} does not report the expected genesis`);
      if (first < 0) throw new Said("refusing to run: no rpc endpoint answers");
      this.i = first;
      all.forEach((x, i) => {
        if (x === "away") this.log(`PFP RPC away endpoint=#${i}`);
      });
      return;
    }
    for (let i = 0; i < this.urls.length; i++) if (!await this.genesisOk(i, 6)) throw new Said(`refusing to run: rpc endpoint #${i} does not report the expected genesis (or is unreachable)`);
  }
  get index() {
    return this.i;
  }
  async call(f) {
    try {
      const r2 = await f(this.conns[this.i]);
      this.fails = 0;
      return r2;
    } catch (e) {
      this.fails++;
      if (this.fails >= 2 && this.urls.length > 1) {
        const from = this.i;
        for (let k = 1; k < this.urls.length; k++) {
          const next = (from + k) % this.urls.length;
          if (await this.genesisOk(next)) {
            this.i = next;
            this.fails = 0;
            this.log(`PFP RPC switch endpoint=#${next}`);
            break;
          }
          this.log(`PFP RPC no-switch endpoint=#${next} (does not report the expected genesis, or unreachable)`);
        }
      }
      throw e;
    }
  }
  getMultipleAccountsInfoAndContext(k, c) {
    return this.call((x) => x.getMultipleAccountsInfoAndContext(k, c));
  }
  getBalance(k, c) {
    return this.call((x) => x.getBalance(k, c));
  }
  getLatestBlockhash(c) {
    return this.call(async (x) => {
      if (!x.getLatestBlockhashAndContext) return x.getLatestBlockhash(c);
      const r2 = await x.getLatestBlockhashAndContext(c);
      return { ...r2.value, slot: r2.context.slot };
    });
  }
  sendRawTransaction(raw, o) {
    return this.call((x) => x.sendRawTransaction(raw, o));
  }
  getSignatureStatuses(s) {
    return this.call((x) => x.getSignatureStatuses(s));
  }
  /** the current endpoint as a web3.js Connection-like for the LUT helper */
  current() {
    return this.conns[this.i];
  }
};

// src/lean/pushfeed/health.ts
import * as fs2 from "node:fs";
function writeHealth(file, doc) {
  if (!file) return;
  try {
    fs2.writeFileSync(file + ".tmp", JSON.stringify(doc));
    fs2.renameSync(file + ".tmp", file);
  } catch {
  }
}
function stopped(file, why, say) {
  let last = {};
  try {
    last = JSON.parse(fs2.readFileSync(file ?? "", "utf8"));
  } catch {
  }
  writeHealth(file, { ...last, stopped: why, lastError: say });
}
var newMarketHealth = (market, feed) => ({
  market,
  feed,
  servable: false,
  lastReason: null,
  lastValue: null,
  lastLandedSlot: null,
  onchainPostSlot: null,
  skips: {},
  consecutiveFailures: 0
});

// src/lean/pushfeed/pusher.ts
import { PublicKey as PublicKey6, SYSVAR_CLOCK_PUBKEY } from "@solana/web3.js";

// src/lean/pushfeed/archive.ts
import * as fs3 from "node:fs";
import * as path from "node:path";

// src/lean/pushfeed/policy.ts
import { PublicKey as PublicKey2 } from "@solana/web3.js";

// src/lean/pushfeed/user-policy.ts
var SOL_MINT = "So11111111111111111111111111111111111111112";
var USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
var DEX_CODES = { wp: "orca-whirlpool", rc: "raydium-cpmm", r4: "raydium-amm-v4", rl: "raydium-clmm", ps: "pumpswap", md: "meteora-dlmm", m2: "meteora-damm-v2" };

// src/lean/pushfeed/policy.ts
function jcs(v) {
  if (v === null) return "null";
  switch (typeof v) {
    case "boolean":
      return v ? "true" : "false";
    case "string":
      return JSON.stringify(v);
    case "number":
      if (!Number.isFinite(v)) throw new Error("jcs: non-finite number");
      return JSON.stringify(v);
    // ECMAScript Number-to-string, which is what RFC 8785 specifies
    case "object": {
      if (Array.isArray(v)) return "[" + v.map(jcs).join(",") + "]";
      const o = v;
      return "{" + Object.keys(o).filter((k) => o[k] !== void 0).sort().map((k) => JSON.stringify(k) + ":" + jcs(o[k])).join(",") + "}";
    }
    default:
      throw new Error(`jcs: unsupported type ${typeof v}`);
  }
}
var DEX_NAMES = Object.values(DEX_CODES);
var allowlistCheck = (l, onchainHash) => onchainHash.equals(l.hash) ? null : `on-chain policyHash ${onchainHash.toString("hex").slice(0, 16)}\u2026 != allowlisted ${l.hashHex.slice(0, 16)}\u2026`;

// src/lean/pushfeed/batch.ts
import { createHash } from "node:crypto";
import { ComputeBudgetProgram, TransactionMessage, VersionedTransaction } from "@solana/web3.js";
var MAX_TX_BYTES = 1232;
var DUMMY_BLOCKHASH = "11111111111111111111111111111111";
var withFee = (c, ix) => c.fee ? [ComputeBudgetProgram.setComputeUnitLimit({ units: c.fee.units }), ComputeBudgetProgram.setComputeUnitPrice({ microLamports: c.fee.microLamports }), ix] : [ix];
var postIx = (c, entries, digest = Buffer.alloc(32)) => post(c.prog, { pusher: c.pusher, set: c.set, keyIdx: c.keyIdx, digest, entries });
function postTxSize(c, entries, lut) {
  const ix = withFee(c, postIx(c, entries));
  const mk = (v0) => {
    const m = new TransactionMessage({ payerKey: c.pusher, recentBlockhash: DUMMY_BLOCKHASH, instructions: ix });
    const msg = v0 ? m.compileToV0Message(lut ? [lut] : []) : m.compileToLegacyMessage();
    return msg.serialize().length + 1 + 64 * msg.header.numRequiredSignatures;
  };
  return { legacy: mk(false), v0: lut ? mk(true) : null };
}
var minPostSize = (c, entries, lut) => {
  const s = postTxSize(c, entries, lut);
  return s.v0 === null ? s.legacy : Math.min(s.legacy, s.v0);
};
function planBatches(items, size, maxEntries = BATCH_MAX, maxBytes = MAX_TX_BYTES) {
  const out = [];
  let cur = [];
  for (const it of items) {
    if (cur.length && (cur.length >= maxEntries || size([...cur, it]) > maxBytes)) {
      out.push(cur);
      cur = [];
    }
    cur.push(it);
    if (size(cur) > maxBytes) throw new Error("one Post entry does not fit in a transaction");
  }
  if (cur.length) out.push(cur);
  return out;
}
function buildPostTx(c, payer, entries, digest, blockhash, lut) {
  const sz = postTxSize(c, entries, lut);
  const ixs = withFee(c, postIx(c, entries, digest));
  const m = new TransactionMessage({ payerKey: c.pusher, recentBlockhash: blockhash, instructions: ixs });
  const v0 = sz.legacy > MAX_TX_BYTES;
  if (v0 && (sz.v0 === null || sz.v0 > MAX_TX_BYTES)) throw new Error(`Post of ${entries.length} entries is ${Math.min(sz.legacy, sz.v0 ?? Infinity)} B, over ${MAX_TX_BYTES}`);
  const tx = new VersionedTransaction(v0 ? m.compileToV0Message([lut]) : m.compileToLegacyMessage());
  tx.sign([payer]);
  return { tx, mode: v0 ? "v0" : "legacy", bytes: tx.serialize().length };
}
var sha256 = (b) => createHash("sha256").update(b).digest();

// src/lean/pushfeed/archive.ts
var digestOf = (doc) => sha256(jcs(doc));
var archiveFile = (dir, digest) => path.join(dir, `${digest.toString("hex").slice(0, 8)}.jsonl`);
function appendArchive(dir, digest, doc) {
  fs3.mkdirSync(dir, { recursive: true });
  const f = archiveFile(dir, digest);
  fs3.appendFileSync(f, JSON.stringify({ digest: digest.toString("hex"), doc }) + "\n");
  return f;
}

// src/lean/rewrite/vendor/companions/pushfeed.ts
import { PublicKey as PublicKey4, TransactionInstruction as TransactionInstruction2, SystemProgram as SystemProgram2 } from "@solana/web3.js";
var FEED_SIZE2 = 576;
var KEYS_MAX2 = 8;
var ROOT_SEED2 = Buffer.from("pfrt");
var BPF_UPGRADEABLE2 = new PublicKey4("BPFLoaderUpgradeab1e11111111111111111111111");
var pk2 = (b, off) => new PublicKey4(b.subarray(off, off + 32));
var MARK = { root: 1414678096, set: 1413829456, feed: 844252752, feed2: 1094993488 };
var expect = (ok, what) => {
  if (!ok) throw new Error(`not a PushFeed ${what}`);
};
function parseFeed2(b) {
  expect(b.length === FEED_SIZE2 && b.readUInt32LE(0) === MARK.feed && b.readUInt32LE(32) === MARK.feed2, "feed");
  const posts = [];
  for (let i = 0; i < KEYS_MAX2; i++) {
    const o = 120 + 40 * i;
    posts.push({ price: b.readBigUInt64LE(o), conf: b.readBigUInt64LE(o + 8), pubTime: b.readBigUInt64LE(o + 16), postSlot: b.readBigUInt64LE(o + 24), gen: b.readUInt32LE(o + 32) });
  }
  return {
    magic: b.readUInt32LE(0),
    price: b.readBigUInt64LE(8),
    conf: b.readBigUInt64LE(16),
    publishSlot: b.readBigUInt64LE(24),
    magic2: b.readUInt32LE(32),
    version: b[36],
    paused: b[37] === 1,
    unitExp: b.readInt8(38),
    set: pk2(b, 40),
    policyHash: Buffer.from(b.subarray(72, 104)),
    lastAggSlot: b.readBigUInt64LE(104),
    aggCount: b.readBigUInt64LE(112),
    posts,
    pending: { kind: b[440], proposeSlot: b.readBigUInt64LE(448), effectiveSlot: b.readBigUInt64LE(456), policy: Buffer.from(b.subarray(464, 496)), capUsd: b.readBigUInt64LE(496) },
    /** the price that the mark follows (0 = none yet), the slot its limit counts from, the cap */
    limPrice: b.readBigUInt64LE(512),
    limSlot: b.readBigUInt64LE(520),
    capUsd: b.readBigUInt64LE(528)
  };
}

// src/lean/pushfeed/feed.ts
var PFR2 = 844252752;
var PFR2_SECOND = 1094993488;
function parseAnyFeed(data) {
  const b = Buffer.from(data);
  if (b.length === FEED_SIZE) return b.readUInt32LE(0) === PFR2 ? null : parseFeed(b);
  if (b.length !== FEED_SIZE2 || b.readUInt32LE(0) !== PFR2 || b.readUInt32LE(32) !== PFR2_SECOND) return null;
  const f = parseFeed2(b);
  return { ...f, limited: { price: f.limPrice, slot: f.limSlot, capUsd: f.capUsd } };
}

// src/lean/price/pools.ts
import { PublicKey as PublicKey5 } from "@solana/web3.js";
var PROGRAMS = {
  "raydium-amm-v4": "675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8",
  "raydium-cpmm": "CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C",
  "raydium-clmm": "CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK",
  pumpswap: "pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA",
  "orca-whirlpool": "whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc",
  "meteora-damm-v2": "cpamdpZCGKUy5JxQXB4dcpGPiikHawvSWAd6mEn1sGG"
};
var key = (s) => new PublicKey5(s);
var PUMP_GLOBAL = PublicKey5.findProgramAddressSync([Buffer.from("global_config")], key(PROGRAMS.pumpswap))[0].toBase58();
var SOL = "So11111111111111111111111111111111111111112";
var disc = (...b) => Buffer.from(b);
var STATE = disc(247, 237, 227, 245, 215, 195, 222, 70);
var POOL = disc(241, 154, 109, 4, 17, 177, 109, 188);
var WHIRL = disc(63, 149, 209, 12, 225, 128, 99, 9);
var GLOBAL = disc(149, 8, 156, 202, 160, 252, 176, 217);
var pk3 = (b, o) => new PublicKey5(b.subarray(o, o + 32)).toBase58();
var u642 = (b, o) => b.readBigUInt64LE(o);
var u128 = (b, o) => u642(b, o) | u642(b, o + 8) << 64n;
var q64 = (b, o) => Number(u128(b, o)) / 2 ** 64;
var More = class extends Error {
};
var No = class extends Error {
};
var no = (why) => {
  throw new No(why);
};
var is = (d, len, what) => {
  if (![].concat(len).includes(d.length) || what && !d.subarray(0, 8).equals(what)) no("not such a pool");
};
var plain = { takeA: 0n, takeB: 0n, virtualB: 0n, off: false };
var VIEWS = {
  // status 6 (swaps only): in the others a part of the money lies in an order book
  "raydium-amm-v4": (d) => {
    is(d, 752);
    return { ...plain, off: u642(d, 0) !== 6n, decA: Number(u642(d, 32)), decB: Number(u642(d, 40)), takeA: u642(d, 192), takeB: u642(d, 200), va: pk3(d, 336), vb: pk3(d, 368), a: pk3(d, 400), b: pk3(d, 432), fee: 1e6 * Number(u642(d, 176)) / Number(u642(d, 184)) };
  },
  "raydium-cpmm": (d) => {
    is(d, 637, STATE);
    return { ...plain, va: pk3(d, 72), vb: pk3(d, 104), a: pk3(d, 168), b: pk3(d, 200), off: !!(d[329] & 4), decA: d[331], decB: d[332], takeA: u642(d, 341) + u642(d, 357) + u642(d, 397), takeB: u642(d, 349) + u642(d, 365) + u642(d, 405), fee: { at: pk3(d, 8), read: (c) => Number(u642(c, 12)) } };
  },
  "raydium-clmm": (d) => {
    is(d, 1544, STATE);
    return { ...plain, a: pk3(d, 73), b: pk3(d, 105), va: pk3(d, 137), vb: pk3(d, 169), decA: d[233], decB: d[234], off: !!(d[389] & 16), curve: { liquidity: Number(u128(d, 237)), root: q64(d, 253), now: d.readInt32LE(269), every: d.readUInt16LE(235) }, fee: { at: pk3(d, 9), read: (c) => c.readUInt32LE(47) } };
  },
  "orca-whirlpool": (d) => {
    is(d, 653, WHIRL);
    return { ...plain, a: pk3(d, 101), va: pk3(d, 133), b: pk3(d, 181), vb: pk3(d, 213), curve: { liquidity: Number(u128(d, 49)), root: q64(d, 65), now: d.readInt32LE(81), every: d.readUInt16LE(41) }, fee: d.readUInt16LE(45) };
  },
  pumpswap: (d) => {
    is(d, [211, 243, 300, 301], POOL);
    return { ...plain, a: pk3(d, 43), b: pk3(d, 75), va: pk3(d, 139), vb: pk3(d, 171), virtualB: d.length >= 261 ? BigInt.asIntN(128, u128(d, 245)) : 0n, fee: 2500 };
  },
  // a fee that falls with time (bytes 16 to 40) counts as none
  "meteora-damm-v2": (d) => {
    is(d, 1112, POOL);
    if (d[484] > 1) no("a kind whose price is not known");
    return { ...plain, a: pk3(d, 168), b: pk3(d, 200), va: pk3(d, 232), vb: pk3(d, 264), off: d[481] !== 0, curve: { liquidity: Number(u128(d, 360) >> 64n), root: q64(d, 456), now: 0, from: q64(d, 424), to: q64(d, 440) || Infinity }, fee: d.subarray(16, 40).every((x) => x === 0) ? Number(u642(d, 8)) / 1e3 : 0 };
  }
};
var Plan = class {
  of = /* @__PURE__ */ new Map();
  /** the pools that had no price in what this node said last, and why (in our own words): for the alarm, no price depends on it */
  mute = /* @__PURE__ */ new Map();
  learn(pool, v) {
    const old = this.of.get(pool), fee = typeof v.fee === "object" ? v.fee.at : void 0, steps = v.curve?.every ? stepAccounts(pool, v) : [];
    if (old && old.vaults[0] === v.va && old.vaults[1] === v.vb && old.fee === fee && steps.every((k) => old.steps.includes(k))) return false;
    this.of.set(pool, { vaults: [v.va, v.vb], ...fee ? { fee } : {}, steps, fine: !!v.curve?.every && 2 * BAND_STEPS / spanOf(v) > FINE });
    return true;
  }
  /** are its steps so fine that its depth takes many accounts? undefined = not seen yet */
  fine(pool) {
    return this.of.get(pool)?.fine;
  }
  /** `deep`: with all that says how much lies there */
  keys(m, deep = false) {
    const out = /* @__PURE__ */ new Set();
    for (const l of legs(m)) {
      out.add(l.pool);
      const p = this.of.get(l.pool);
      if (l.dex === "pumpswap") out.add(PUMP_GLOBAL);
      if (p && (deep || !curved(l.dex))) p.vaults.forEach((k) => out.add(k));
      if (p && deep && l !== m.quote) {
        if (p.fee) out.add(p.fee);
        p.steps.forEach((k) => out.add(k));
      }
    }
    return [...out];
  }
};
var curved = (dex) => dex === "raydium-clmm" || dex === "orca-whirlpool" || dex === "meteora-damm-v2";
var FINE = 12;
var legs = (m) => [...m.pools, ...m.quote && m.pools.some((p) => p.quoteMint === SOL) ? [m.quote] : []];
function readPool(l, at, plan, deep) {
  const get2 = (k, owner) => {
    const a2 = at.get(k);
    if (a2 === void 0) throw new More();
    if (!a2 || owner && a2.owner !== owner) return no("not there");
    return a2.data;
  };
  const program = PROGRAMS[l.dex] ?? no("unknown kind"), v = VIEWS[l.dex](get2(l.pool, program)), fresh2 = plan.learn(l.pool, v), first = v.a === l.baseMint && v.b === l.quoteMint;
  if (!first && !(v.b === l.baseMint && v.a === l.quoteMint)) no("other tokens");
  const decA = first ? l.baseDecimals : l.quoteDecimals, decB = first ? l.quoteDecimals : l.baseDecimals;
  if ((v.decA ?? decA) !== decA || (v.decB ?? decB) !== decB) no("other decimals");
  const fee = () => !deep ? 0 : typeof v.fee === "number" ? v.fee : v.fee.read(get2(v.fee.at, program)), dead = (why) => ({ px: 0, base: 0, quote: 0, fee: fee(), dead: why });
  if (v.off) return dead("closed");
  if (l.dex === "pumpswap") {
    const g = get2(PUMP_GLOBAL, program);
    if (g.length < 57 || !g.subarray(0, 8).equals(GLOBAL)) no("no switch");
    if (g[56] & 24) return dead("closed");
  }
  let frozen = false;
  const vault = (k, mint, take) => {
    const d = get2(k);
    if (d.length < 72 || pk3(d, 0) !== mint) no("not its vault");
    if (d[108] === 2) frozen = true;
    return Number(u642(d, 64) - take);
  };
  let a = 0, b = 0, raw;
  const c = v.curve;
  if (!c || deep) {
    a = vault(v.va, v.a, v.takeA);
    b = vault(v.vb, v.b, v.takeB);
    if (frozen) return dead("frozen");
  }
  if (c) {
    if (!(c.root > 0)) no("no price");
    if (!(c.liquidity > 0)) return dead("nothing at its price");
    raw = c.root ** 2;
  } else {
    if (a < 0 || b < 0) no("not its sums");
    if (!(a > 0 && b + Number(v.virtualB) > 0)) return dead("empty");
    raw = (b + Number(v.virtualB)) / a;
  }
  if (deep && fresh2 && c?.every) throw new More();
  if (deep && c) {
    const ticks = c.every ? stepAccounts(l.pool, v).flatMap((k) => {
      const s = at.get(k);
      if (s === void 0) throw new More();
      return s && s.owner === program ? ticksOf(s.data, c.every) : [];
    }) : [], even = evenLiquidity(c, ticks);
    a = Math.min(a, even / c.root);
    b = Math.min(b, even * c.root);
  }
  const bPerA = raw * 10 ** (decA - decB), px = first ? bPerA : 1 / bPerA;
  if (!(px > 0 && Number.isFinite(px))) no("no price");
  return { px, base: (first ? a : b) / 10 ** l.baseDecimals, quote: (first ? b : a) / 10 ** l.quoteDecimals, fee: fee() };
}
function says(m, at, plan, deep = false) {
  try {
    const sol = legs(m).includes(m.quote) ? readPool(m.quote, at, plan, false) : void 0, usd = sol ? sol.px : 1;
    let more;
    if (sol?.dead) return void 0;
    const said = (l, why) => {
      if (why) plan.mute.set(l.pool, why);
      else plan.mute.delete(l.pool);
    };
    const all = m.pools.flatMap((l) => {
      try {
        const p = readPool(l, at, plan, deep), q = l.quoteMint === SOL ? usd : 1;
        said(l, p.dead);
        return [{ ...p, px: p.px * q, usd: q }];
      } catch (e) {
        if (e instanceof More) {
          more = e;
          return [];
        }
        if (e instanceof No) said(l, e.message);
        throw e;
      }
    });
    if (more) throw more;
    const live = all.filter((p) => !p.dead), alive = live.length === all.length;
    if (!alive && live.length < 2) return void 0;
    const px = one(live.map((p) => p.px), m.maxSpreadBps);
    const deeps = all.map((p) => 2 * Math.max(0, Math.min(p.base * p.px, p.quote * p.usd))).sort((x, y) => x - y), sum = (l) => l.reduce((n, x) => n + x, 0), depth = sum(deeps.slice(0, Math.floor(deeps.length / 2) + 1)), whole = sum(deeps);
    return { ...px === void 0 ? {} : { px }, depth, share: whole > 0 && alive ? depth / whole : 0, feeBp: Math.min(...all.map((p) => p.fee)) / 100 };
  } catch (e) {
    if (e instanceof More) throw e;
    return void 0;
  }
}
function one(px, spreadBps) {
  const s = [...px].sort((a, b) => a - b), n = s.length;
  if (n === 0) return void 0;
  if (n % 2) return s[(n - 1) / 2];
  const lo = s[n / 2 - 1], hi = s[n / 2], mid = (lo + hi) / 2;
  return (hi - lo) * 1e4 <= spreadBps * mid ? mid : void 0;
}
var BAND = 1.25;
var STEP = 1.0001;
var BAND_STEPS = Math.ceil(Math.log(BAND) / Math.log(STEP));
var WHIRL_TICKS = 88;
var RAY_TICKS = 60;
var WHIRL_FIXED = disc(69, 97, 189, 190, 110, 7, 66, 187);
var WHIRL_DYNAMIC = disc(17, 216, 246, 142, 225, 199, 218, 56);
var RAY_STEPS = disc(192, 155, 85, 205, 49, 249, 129, 42);
var spanOf = (v) => v.curve.every * (typeof v.fee === "object" ? RAY_TICKS : WHIRL_TICKS);
function stepAccounts(pool, v) {
  const c = v.curve, ray = typeof v.fee === "object", span = spanOf(v), at = Math.round(2 * Math.log(c.root) / Math.log(STEP)), out = [], program = key(PROGRAMS[ray ? "raydium-clmm" : "orca-whirlpool"]);
  if (!span || !Number.isFinite(at)) return no("no steps");
  for (let i = Math.floor((at - BAND_STEPS) / span); i <= Math.floor((at + BAND_STEPS) / span); i++) {
    const n = Buffer.alloc(4);
    n.writeInt32BE(i * span);
    out.push(address(pool, ray ? n : Buffer.from(String(i * span)), program));
  }
  return out;
}
var known = /* @__PURE__ */ new Map();
function address(pool, n, program) {
  const id = `${pool}${n.toString("hex")}`;
  let a = known.get(id);
  if (!a) {
    if (known.size > 2e4) known.clear();
    known.set(id, a = PublicKey5.findProgramAddressSync([Buffer.from("tick_array"), key(pool).toBuffer(), n], program)[0].toBase58());
  }
  return a;
}
function ticksOf(d, every) {
  const kind = d.subarray(0, 8), out = [], net = (o) => Number(BigInt.asIntN(128, u128(d, o)));
  if (kind.equals(WHIRL_FIXED) && d.length === 9988) {
    const from = d.readInt32LE(8);
    for (let i = 0; i < WHIRL_TICKS; i++) {
      const o = 12 + 113 * i;
      if (d[o]) out.push([from + i * every, net(o + 1)]);
    }
    return out;
  }
  if (kind.equals(WHIRL_DYNAMIC) && d.length >= 148) {
    const from = d.readInt32LE(8);
    let o = 60;
    for (let i = 0; i < WHIRL_TICKS; i++) {
      if (d[o] === 0) {
        o++;
        continue;
      }
      if (d[o] !== 1) no("steps that cannot be read");
      out.push([from + i * every, net(o + 1)]);
      o += 113;
    }
    return out;
  }
  if (kind.equals(RAY_STEPS) && d.length === 10240) {
    for (let i = 0; i < RAY_TICKS; i++) {
      const o = 44 + 168 * i;
      if (u128(d, o + 20) !== 0n) out.push([d.readInt32LE(o), net(o + 4)]);
    }
    return out;
  }
  return no("steps of an unknown kind");
}
function evenLiquidity(c, ticks) {
  const rootAt = (t) => STEP ** (t / 2), far = Math.sqrt(BAND);
  let least = c.liquidity;
  const walk = (steps, end, way, width, stop) => {
    let l = c.liquidity, at = c.root, sum = 0;
    const mean = (to) => {
      sum += l * width(at, to);
      at = to;
      const w2 = width(c.root, to);
      if (w2 > 0) least = Math.min(least, sum / w2);
    };
    for (const [t, net] of steps) {
      const r2 = rootAt(t);
      if (way * (end - r2) <= 0) break;
      if (way * (r2 - at) > 0) mean(r2);
      l = Math.max(0, l + way * net);
    }
    if (stop !== void 0 && way * (end - stop) > 0) {
      if (way * (stop - at) > 0) mean(stop);
      l = 0;
    }
    mean(end);
  };
  walk(ticks.filter(([t]) => t <= c.now).sort((a, b) => b[0] - a[0]), c.root / far, -1, (a, b) => a - b, c.from);
  walk(ticks.filter(([t]) => t > c.now).sort((a, b) => a[0] - b[0]), c.root * far, 1, (a, b) => 1 / a - 1 / b, c.to);
  return least;
}

// src/lean/price/market.ts
var KEEP_MS = 3 * 36e5;
function toUnits(usd, unitExp) {
  const x = Math.round(usd * 10 ** -unitExp);
  return Number.isSafeInteger(x) && x >= 1 && BigInt(x) <= MAX_PRICE ? BigInt(x) : void 0;
}

// src/lean/pushfeed/pusher.ts
var LAMPORTS_PER_SOL = 1e9;
var BALANCE_EVERY_MS = 3e5;
var BLOCKHASH_REUSE_MS = 25e3;
var SEND_CONCURRENCY = 4;
var LANDING_SEC = 3n;
var READ_KEYS = 100;
var BLOCKHASH_BACKOFF_BASE_MS = 2e3;
var BLOCKHASH_BACKOFF_MAX_MS = 3e4;
var CLOCK_ALARM_SEC = 10;
var unixOf = (a) => a && a.data.length >= 40 ? Number(a.data.readBigInt64LE(32)) : void 0;
function isDue(policy, price, last, nowSec) {
  if (!last) return { due: true, why: "first" };
  const diff = price > last.price ? price - last.price : last.price - price;
  if (diff * 10000000n > BigInt(Math.round(policy.moveBps * 1e3)) * last.price) return { due: true, why: "move" };
  return nowSec - last.atSec >= policy.heartbeatSec ? { due: true, why: "heartbeat" } : { due: false, why: "none" };
}
function postTime(atSec, behindSec, stored = 0n) {
  const real = BigInt(Math.floor(atSec)), said = BigInt(Math.floor(atSec - behindSec));
  return said < stored && stored <= real ? stored : said;
}
var PushFeedPusher = class {
  constructor(o) {
    this.o = o;
    this.h = {
      startedAt: new Date((o.now ?? Date.now)()).toISOString(),
      at: "",
      pusher: o.payer.publicKey.toBase58(),
      keyIdx: null,
      dryRun: !o.live,
      tickMs: o.tickMs ?? 2e3,
      ticks: 0,
      payerLamports: null,
      payerLow: false,
      consecutiveTxFailures: 0,
      txLanded: 0,
      txFailed: 0,
      lastError: "",
      clockBehindSec: null,
      prices: null,
      tokens: null,
      markets: Object.fromEntries(o.policies.map((p) => [p.policy.market, newMarketHealth(p.policy.market, p.policy.feed)]))
    };
  }
  o;
  keyIdx = -1;
  /** last post of this pusher that is known to have landed (read back from the feed) */
  lastPost = /* @__PURE__ */ new Map();
  /** sent, not yet seen on chain: resolved from the account read at the start of a later tick (no per-tx status polling: the free RPC allows ~10 getSignatureStatuses per 10 s per IP) */
  pending = /* @__PURE__ */ new Map();
  h;
  lastLog = /* @__PURE__ */ new Map();
  lastBalanceMs = -Infinity;
  /** seconds that the chain's clock is behind ours */
  behindSec = 0;
  /** feeds that never had a price */
  first = /* @__PURE__ */ new Set();
  stopped = false;
  running = null;
  nextPolicies = null;
  bh = null;
  bhFails = 0;
  bhRetryAt = 0;
  now() {
    return (this.o.now ?? Date.now)();
  }
  sleep(ms) {
    return (this.o.sleep ?? ((m) => new Promise((r2) => setTimeout(r2, m))))(ms);
  }
  /**
   * Latest blockhash. A failed fetch (the free RPC rate-limits it) starts a back-off (2 s, 4 s ... 30 s, +0..25 % jitter): no call is made until it ends, instead of one more call per tick.
   * Meanwhile a blockhash fetched < BLOCKHASH_REUSE_MS ago is reused (the Post is built and sent as usual); without one the tick fails fast with a clear error.
   */
  async blockhash() {
    const t = this.now(), recent = this.bh && t - this.bh.atMs < BLOCKHASH_REUSE_MS ? this.bh.v : null;
    if (this.bhFails > 0 && t < this.bhRetryAt) {
      if (recent) return recent;
      throw new Said(`blockhash fetch backing off after ${this.bhFails} failure(s), next try in ${Math.ceil((this.bhRetryAt - t) / 1e3)}s`);
    }
    try {
      const v = await this.o.conn.getLatestBlockhash("confirmed");
      this.bh = { v, atMs: this.now() };
      this.bhFails = 0;
      return v;
    } catch (e) {
      this.bhFails++;
      this.bhRetryAt = this.now() + Math.round(Math.min(BLOCKHASH_BACKOFF_BASE_MS * 2 ** (this.bhFails - 1), BLOCKHASH_BACKOFF_MAX_MS) * (1 + 0.25 * (this.o.random ?? Math.random)()));
      if (recent) return recent;
      throw e;
    }
  }
  /** log on change, and again at most every logRepeatMs while the same condition holds */
  logOnce(key2, line) {
    const t = this.now(), prev = this.lastLog.get(key2);
    if (prev && prev.text === line && t - prev.atMs < (this.o.logRepeatMs ?? 3e4)) return;
    this.lastLog.set(key2, { text: line, atMs: t });
    this.o.log(line);
  }
  get health() {
    return this.h;
  }
  setLut(l) {
    this.o.lut = l;
  }
  stop() {
    this.stopped = true;
  }
  /** a feed that can be served and never had a price */
  waits(market) {
    return this.first.has(market) && !this.pending.has(market);
  }
  /** Replaces the markets served. During a tick the change waits for its end; a market that stays (same name and feed) keeps its state. */
  setPolicies(next, tokens = this.h.tokens) {
    this.nextPolicies = next;
    this.h.tokens = tokens;
    if (!this.running) this.applyPolicies();
  }
  applyPolicies() {
    const next = this.nextPolicies;
    if (!next) return;
    this.nextPolicies = null;
    const feedOf = new Map(next.map((p) => [p.policy.market, p.policy.feed])), had = new Map(this.o.policies.map((p) => [p.policy.market, p.policy.feed]));
    for (const [market, feed] of had) {
      if (feedOf.get(market) === feed) continue;
      delete this.h.markets[market];
      this.lastPost.delete(market);
      this.pending.delete(market);
      for (const k of [...this.lastLog.keys()]) if (k.split(":")[1] === market) this.lastLog.delete(k);
    }
    const added = [];
    for (const [market, feed] of feedOf) if (had.get(market) !== feed) {
      this.h.markets[market] = newMarketHealth(market, feed);
      added.push(market);
    }
    const removed = [...had].filter(([m, f]) => feedOf.get(m) !== f).map(([m]) => m);
    this.o.policies = next;
    if (added.length || removed.length) this.o.log(pfp("POLICIES", { markets: next.length, added: added.join(","), removed: removed.join(",") }));
  }
  /** Reads the set; refuses (throws) when this key is not a live key of it. */
  async init() {
    const { value } = await this.o.conn.getMultipleAccountsInfoAndContext([this.o.set], "confirmed");
    const info = value[0];
    if (!info || !info.owner.equals(this.o.programId) || info.data.length !== SET_SIZE) throw new Said(`refusing to start: ${this.o.set.toBase58()} is not a PushFeed set account owned by the program`);
    const s = parseSet(Buffer.from(info.data));
    const idx = s.keys.findIndex((k) => k.live && k.key.equals(this.o.payer.publicKey));
    if (idx < 0) throw new Said(`refusing to start: pusher key ${this.o.payer.publicKey.toBase58()} is not a live key in the set`);
    this.keyIdx = idx;
    this.h.keyIdx = idx;
    this.o.log(pfp("START", { pusher: this.o.payer.publicKey.toBase58(), keyIdx: idx, k: s.params.k, nLive: s.nLive, markets: this.o.policies.map((p) => p.policy.market).join(","), mode: this.o.live ? "live" : "dryrun" }));
  }
  skip(market, reason, detail, res) {
    const m = this.h.markets[market];
    m.skips[reason] = (m.skips[reason] ?? 0) + 1;
    m.lastReason = reason;
    m.consecutiveFailures++;
    res.skipped[market] = reason;
    this.logOnce(`skip:${market}:${reason}`, pfp("SKIP", { market, reason, detail }));
  }
  /** beats never overlap: one that is asked for while another runs starts after it */
  tick() {
    return this.running ? this.running.then(() => this.tick()) : this.running = this.tickNow().finally(() => {
      this.running = null;
    });
  }
  async tickNow() {
    const res = { skipped: {}, notDue: [], batches: [], sent: 0 }, nowMs = this.now();
    this.applyPolicies();
    this.h.ticks++;
    try {
      await this.tickInner(res, nowMs, Math.floor(nowMs / 1e3));
    } catch (e) {
      res.error = errText(e);
      this.h.lastError = res.error;
      this.logOnce("fail:tick", pfp("FAIL", { stage: "tick", err: res.error }));
    }
    this.h.at = new Date(this.now()).toISOString();
    const prices = JSON.parse(this.o.prices.health());
    this.h.prices = prices;
    for (const [market, x] of Object.entries(prices.markets ?? {})) if (x.dead && this.h.markets[market]) this.logOnce(`pool:${market}`, pfp("ALERT", { kind: "dead_pool", market, pools: Object.entries(x.dead).map(([pool, why]) => `${pool} ${why}`).join(", "), price: this.o.prices.mean(market) ? "goes_on" : "none" }));
    writeHealth(this.o.healthFile, this.h);
    return res;
  }
  async tickInner(res, nowMs, nowSec) {
    const { conn, policies, payer } = this.o;
    const { slot, value: [clock, ...value] } = await this.readAccounts(conn, [SYSVAR_CLOCK_PUBKEY, this.o.set, ...policies.map((p) => new PublicKey6(p.policy.feed))]);
    const chainSec = unixOf(clock), off = chainSec === void 0 ? void 0 : Math.round(this.now() / 1e3 - chainSec);
    this.h.clockBehindSec = off ?? null;
    if (off !== void 0) this.behindSec = off;
    if (off === void 0 || Math.abs(off) > CLOCK_ALARM_SEC) this.logOnce("alert:clock", pfp("ALERT", { kind: off === void 0 ? "clock_unread" : "clock_apart", chainBehindSec: off === void 0 ? "?" : Math.round(off / 5) * 5 }));
    const setInfo = value[0];
    if (!setInfo || !setInfo.owner.equals(this.o.programId) || setInfo.data.length !== SET_SIZE) throw new Said("set account missing or not owned by the program");
    const set = parseSet(Buffer.from(setInfo.data));
    const idx = set.keys.findIndex((k) => k.live && k.key.equals(payer.publicKey));
    const dropAll = (reason, detail) => {
      for (const p of policies) this.skip(p.policy.market, reason, detail, res);
    };
    if (idx < 0) {
      this.keyIdx = -1;
      this.h.keyIdx = null;
      this.logOnce("alert:key", pfp("ALERT", { kind: "key_not_live", pusher: payer.publicKey.toBase58() }));
      dropAll("key_inactive", "this key is not live in the set");
      await this.balance(nowMs);
      return;
    }
    this.keyIdx = idx;
    this.h.keyIdx = idx;
    const keyEnt = set.keys[idx];
    if (keyEnt.activeFrom > BigInt(slot)) {
      dropAll("key_inactive", `key becomes active at slot ${keyEnt.activeFrom}`);
      await this.balance(nowMs);
      return;
    }
    const servable = [], stored = /* @__PURE__ */ new Map(), old = /* @__PURE__ */ new Set(), mineBy = /* @__PURE__ */ new Map();
    policies.forEach((lp, i) => {
      const m = this.h.markets[lp.policy.market], info = value[i + 1];
      m.servable = false;
      const f = info?.owner.equals(this.o.programId) ? parseAnyFeed(info.data) : null;
      if (!f) return this.skip(lp.policy.market, "feed_mismatch", "feed account missing or not owned by the program", res);
      if (!f.set.equals(this.o.set)) return this.skip(lp.policy.market, "feed_mismatch", "feed belongs to another set", res);
      if (f.unitExp !== lp.policy.unitExp) return this.skip(lp.policy.market, "feed_mismatch", `on-chain unitExp ${f.unitExp} != policy ${lp.policy.unitExp}`, res);
      if (f.pending.kind === KIND.setPolicy) this.logOnce(`alert:setpolicy:${lp.policy.market}`, pfp("ALERT", { kind: "setpolicy_pending", market: lp.policy.market, proposed: f.pending.policy.toString("hex"), effectiveSlot: f.pending.effectiveSlot }));
      const bad2 = allowlistCheck(lp, f.policyHash);
      if (bad2) return this.skip(lp.policy.market, "allowlist", bad2, res);
      if (!f.limited) return this.skip(lp.policy.market, "feed_mismatch", "not a feed of version 2", res);
      if (f.paused) return this.skip(lp.policy.market, "paused", "feed is paused", res);
      if (f.aggCount === 0n) this.first.add(lp.policy.market);
      else this.first.delete(lp.policy.market);
      if (this.o.keepYoung && f.publishSlot > 0n && BigInt(slot) - f.publishSlot > set.params.maxAgeSlots) old.add(lp.policy.market);
      const mine = f.posts[idx];
      m.onchainPostSlot = mine.gen === keyEnt.gen ? mine.postSlot.toString() : null;
      mineBy.set(lp.policy.market, mine);
      if (mine.gen === keyEnt.gen && mine.pubTime > 0n) stored.set(lp.policy.market, mine.pubTime);
      m.servable = true;
      servable.push(lp);
    });
    await this.resolvePending(mineBy, keyEnt.gen, nowMs);
    const obsByMarket = /* @__PURE__ */ new Map(), entries = [], dueInfo = /* @__PURE__ */ new Map();
    for (const lp of servable) {
      const p = lp.policy, m = this.h.markets[p.market], was = stored.get(p.market);
      if (this.pending.has(p.market)) {
        res.notDue.push(p.market);
        m.lastReason = "pending";
        continue;
      }
      const x = this.o.prices.mean(p.market) ?? (this.first.has(p.market) ? this.o.prices.last(p.market) : void 0), price = x && toUnits(x.px, p.unitExp);
      if (!x || price === void 0) {
        this.skip(p.market, "no_price", x ? "it cannot be said in the feed's unit" : "two providers do not say the same, or its pools do not agree, or the mean is not there yet", res);
        continue;
      }
      const half = price * BigInt(Math.round(1e9 * ("high" in x ? (x.high - x.low) / 2 / x.px : 0))) / 1000000000n, cap = price * set.params.confCapBps / 10000n, conf = half < cap ? half : cap, pubTime = postTime(x.at / 1e3, this.behindSec, was);
      if (BigInt(Math.floor(this.now() / 1e3 - this.behindSec)) - pubTime > set.params.maxAgeSecs - LANDING_SEC || was !== void 0 && pubTime < was) {
        this.skip(p.market, "too_old", "the last price is too old for the program", res);
        continue;
      }
      m.lastValue = { price: price.toString(), conf: conf.toString(), pubTime: pubTime.toString(), atSec: nowSec };
      const due = isDue(p, price, this.lastPost.get(p.market), nowSec);
      if (!due.due && !old.has(p.market)) {
        res.notDue.push(p.market);
        m.lastReason = "not_due";
        m.consecutiveFailures = 0;
        continue;
      }
      dueInfo.set(p.market, due.due ? due.why : "feed_old");
      obsByMarket.set(p.market, { market: p.market, feed: p.feed, policyHash: lp.hashHex, unitExp: p.unitExp, sources: this.o.prices.sources?.(p.market) ?? [{ kind: "pools", id: p.market, price: x.px, time: Math.floor(x.at / 1e3), state: "fresh", used: true }], value: { price: price.toString(), conf: conf.toString(), pubTime: pubTime.toString(), policyTag: lp.tag } });
      entries.push({ market: p.market, feed: new PublicKey6(p.feed), price, conf, pubTime, policyTag: lp.tag });
    }
    const fee = this.o.fee, c = { prog: this.o.programId, pusher: payer.publicKey, set: this.o.set, keyIdx: idx, ...fee ? { fee: { units: fee.units, microLamports: Math.min(fee.mostMicroLamports, fee.microLamports * 2 ** Math.min(20, this.h.consecutiveTxFailures)) } } : {} };
    const bh = this.o.live && entries.length ? await this.blockhash() : { blockhash: "11111111111111111111111111111111", lastValidBlockHeight: 0 };
    const batches = entries.length ? planBatches(entries, (b) => minPostSize(c, b, this.o.lut), Math.min(this.o.maxEntries ?? BATCH_MAX, BATCH_MAX)) : [];
    if (batches.length) {
      let next = 0, failed = false;
      const one2 = async (b) => {
        const doc = { v: 1, pusher: payer.publicKey.toBase58(), tickSec: nowSec, markets: b.map((e) => obsByMarket.get(e.market)) };
        const digest = digestOf(doc);
        const built = buildPostTx(c, payer, b, digest, bh.blockhash, this.o.lut);
        const br = { markets: b.map((e) => e.market), entries: b.length, bytes: built.bytes, mode: built.mode, digest: digest.toString("hex"), dataHex: Buffer.from(built.tx.message.compiledInstructions.at(-1).data).toString("hex") };
        res.batches.push(br);
        const list2 = b.map((e) => `${e.market}:${e.price}\xB1${e.conf}`).join(" ");
        if (!this.o.live) {
          this.o.log(pfp("DRYRUN", { markets: br.markets.length, bytes: br.bytes, mode: br.mode, digest: br.digest.slice(0, 16), post: list2, due: [...dueInfo].map(([m, w2]) => `${m}=${w2}`).join(",") }));
          return;
        }
        try {
          if (this.o.archiveDir) appendArchive(this.o.archiveDir, digest, doc);
          const sig = await conn.sendRawTransaction(built.tx.serialize(), { skipPreflight: true, maxRetries: 3 });
          br.sig = sig;
          res.sent++;
          this.o.log(pfp("POST", { markets: br.markets.length, bytes: br.bytes, mode: br.mode, digest: br.digest.slice(0, 16), sig: sig.slice(0, 12), post: list2 }));
          for (const e of b) {
            this.pending.set(e.market, { price: e.price, pubTime: e.pubTime, sig, sentMs: this.now(), sentSec: nowSec, ctxSlot: slot });
            this.h.markets[e.market].lastReason = "sent";
          }
        } catch (e) {
          this.h.txFailed++;
          this.h.consecutiveTxFailures++;
          const err = errText(e);
          this.h.lastError = err;
          for (const m of br.markets) this.h.markets[m].consecutiveFailures++;
          this.o.log(pfp("FAIL", { stage: "post", consecutive: this.h.consecutiveTxFailures, markets: br.markets.join(","), err }));
          failed = true;
        }
      };
      const worker = async () => {
        while (!failed && next < batches.length) await one2(batches[next++]);
      };
      await Promise.all(Array.from({ length: Math.min(SEND_CONCURRENCY, batches.length) }, worker));
    }
    await this.balance(nowMs);
  }
  /** one read, or several of 100 keys; `slot` = the newest, so a later post slot is after every read */
  async readAccounts(conn, keys) {
    const chunks = [];
    for (let i = 0; i < keys.length; i += READ_KEYS) chunks.push(keys.slice(i, i + READ_KEYS));
    const got = await Promise.all(chunks.map((c) => conn.getMultipleAccountsInfoAndContext(c, "confirmed")));
    return { slot: Math.max(...got.map((g) => g.context.slot)), value: got.flatMap((g) => g.value) };
  }
  /**
   * Did the Posts sent on earlier ticks land? Read back from the feed: our key's record has a post slot after the state we sent from and a pubTime >= ours.
   * Not visible after landWaitMs: ask for the signature status once, to tell "failed" / "landed but the program skipped the entry" / "dropped".
   */
  async resolvePending(mineBy, gen, nowMs) {
    if (!this.pending.size) return;
    const landedSigs = /* @__PURE__ */ new Set(), status = /* @__PURE__ */ new Map();
    for (const [market, p] of [...this.pending]) {
      const mine = mineBy.get(market), m = this.h.markets[market];
      if (mine && mine.gen === gen && mine.postSlot > BigInt(p.ctxSlot) && mine.pubTime >= p.pubTime) {
        this.pending.delete(market);
        this.lastPost.set(market, { price: p.price, atSec: p.sentSec, slot: Number(mine.postSlot) });
        m.lastLandedSlot = Number(mine.postSlot);
        m.consecutiveFailures = 0;
        m.lastReason = "posted";
        if (!landedSigs.has(p.sig)) {
          landedSigs.add(p.sig);
          this.h.txLanded++;
          this.h.consecutiveTxFailures = 0;
          this.o.log(pfp("LAND", { sig: p.sig.slice(0, 12), slot: mine.postSlot, market }));
        }
        continue;
      }
      if (nowMs - p.sentMs < (this.o.landWaitMs ?? 1e4)) continue;
      this.pending.delete(market);
      if (!status.has(p.sig)) {
        try {
          status.set(p.sig, (await this.o.conn.getSignatureStatuses([p.sig])).value[0] ?? null);
        } catch {
          status.set(p.sig, "error");
        }
      }
      const st = status.get(p.sig);
      if (st && st !== "error" && !st.err && (st.confirmationStatus === "confirmed" || st.confirmationStatus === "finalized")) {
        m.skips.onchain_skip = (m.skips.onchain_skip ?? 0) + 1;
        m.lastReason = "onchain_skip";
        this.lastPost.set(market, { price: p.price, atSec: p.sentSec, slot: st.slot });
        this.logOnce(`alert:onchain:${market}`, pfp("ALERT", { kind: "entry_skipped_onchain", market, sig: p.sig.slice(0, 12), landedSlot: st.slot, storedPostSlot: mine?.postSlot }));
      } else {
        const err = st && st !== "error" && st.err ? "failed on chain" : st === "error" ? "status unavailable" : "not on chain (dropped or expired)";
        this.h.txFailed++;
        this.h.consecutiveTxFailures++;
        m.consecutiveFailures++;
        m.lastReason = "tx_failed";
        this.h.lastError = err;
        this.o.log(pfp("FAIL", { stage: "post", consecutive: this.h.consecutiveTxFailures, markets: market, sig: p.sig.slice(0, 12), err }));
      }
    }
  }
  async balance(nowMs) {
    if (nowMs - this.lastBalanceMs < (this.o.balanceEveryMs ?? BALANCE_EVERY_MS)) return;
    this.lastBalanceMs = nowMs;
    try {
      const lamports = await this.o.conn.getBalance(this.o.payer.publicKey, "confirmed");
      this.h.payerLamports = lamports;
      this.h.payerLow = lamports < (this.o.lowBalanceLamports ?? 0.5 * LAMPORTS_PER_SOL);
      if (this.h.payerLow) this.logOnce("alert:balance", pfp("ALERT", { kind: "low_balance", sol: (lamports / LAMPORTS_PER_SOL).toFixed(4), pusher: this.o.payer.publicKey.toBase58() }));
    } catch (e) {
      this.o.log(pfp("FAIL", { stage: "balance", err: errText(e) }));
    }
  }
  /**
   * Tick loop: ticks never overlap and start at least tickMs apart.
   * With `tickPhaseMs` set, every tick (the first too) starts on the wall clock at a multiple of tickMs plus the phase: pushers with different phases (key i: 2 s * i) then post
   * in a fixed order, so the k-th key's post lands inside the set's age window of the earlier ones. A tick that overruns its slot skips to the next slot (no catch-up burst).
   */
  async run() {
    const every = this.o.tickMs ?? 2e3;
    if (this.o.tickPhaseMs === void 0) {
      while (!this.stopped) {
        const t0 = this.now();
        await this.tick();
        const wait = every - (this.now() - t0);
        if (wait > 0 && !this.stopped) await this.sleep(wait);
      }
    } else {
      const phase = (this.o.tickPhaseMs % every + every) % every;
      const slotAtOrAfter = (t) => Math.ceil((t - phase) / every) * every + phase;
      let last = -Infinity;
      while (!this.stopped) {
        if (this.now() < last - every) last = -Infinity;
        const slot = slotAtOrAfter(Math.max(this.now(), last + 1));
        for (let w2 = slot - this.now(); w2 > 0 && w2 <= every && !this.stopped; w2 = slot - this.now()) await this.sleep(Math.min(w2, 1e3));
        if (this.stopped) break;
        last = slot;
        await this.tick();
      }
    }
    this.o.log(pfp("STOP", {}));
  }
};

// src/lean/pushfeed/rpcfetch.ts
import { Connection as Connection2 } from "@solana/web3.js";
var isTransient = (e) => /429|rate limit|fetch failed|ECONN|ETIMEDOUT|timed out|socket|network|failed to get recent blockhash/i.test(String(e?.message ?? e));
async function retryTransient(what, f, o = {}) {
  const attempts = o.attempts ?? 8, sleep2 = o.sleep ?? ((ms) => new Promise((r2) => setTimeout(r2, ms)));
  for (let a = 1; ; a++) {
    try {
      return await f();
    } catch (e) {
      if (a >= attempts || !isTransient(e)) throw e;
      o.log?.(`PFP RETRY step=${what} attempt=${a} err=${errText(e)}`);
      await sleep2(Math.min(1e3 * a, 8e3));
    }
  }
}

// src/lean/solprice/decide.ts
var AHEAD_MS = 2e3;
var fresh = (w2, rule, now) => Number.isFinite(w2.px) && w2.px > 0 && w2.at <= now + AHEAD_MS && now - w2.at <= rule.maxAgeSec * 1e3;
var partBps = (a, b) => Math.abs(a - b) / b * 1e4;
var middle = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  return (s[s.length - 1 >> 1] + s[s.length >> 1]) / 2;
};
function decide(all, rule, now) {
  const heard = all.filter((v) => fresh(v, rule, now)), px = heard.filter((v) => v.maker).map((v) => v.px).sort((a, b) => a - b), n = px.length;
  if (n < 2) return { no: "few_makers", agree: [] };
  const lo = px[Math.floor((n - 1) / 2)], hi = px[Math.ceil((n - 1) / 2)], mid = (lo + hi) / 2, near = heard.filter((v) => partBps(v.px, mid) <= rule.maxSpreadBps), made = near.filter((v) => v.maker), agree = near.map((v) => v.id);
  if (partBps(hi, lo) > rule.maxSpreadBps || made.length < 2 || new Set(near.map((v) => v.group)).size < rule.need) return { no: "few_agree", agree };
  if (near.length * 2 <= heard.length) return { no: "most_differ", agree };
  const said = /* @__PURE__ */ new Map();
  for (const v of heard) said.set(v.group, [...said.get(v.group) ?? [], v.px]);
  for (const g of new Set(made.map((v) => v.group))) if (partBps(mid, middle([...said].flatMap(([k, x]) => k === g ? [] : [middle(x)]))) > rule.maxSpreadBps) return { no: "one_alone", agree };
  return { px: mid, at: Math.min(...made.map((v) => v.at)), low: Math.min(mid, ...made.map((v) => v.px)), high: Math.max(mid, ...made.map((v) => v.px)), agree };
}

// src/lean/solprice/sources.ts
import { SYSVAR_CLOCK_PUBKEY as SYSVAR_CLOCK_PUBKEY2 } from "@solana/web3.js";

// src/lean/price/nodes.ts
var CALL_MS = 1500;
var REST_MS = 700;
var MOST_REST_MS = 1e4;
var BURST = 3;
var ACCOUNT_CHARS = 16e3;
var FRAME_CHARS = 1e3;
var Refused = class extends Error {
  constructor(code, restMs = 0) {
    super(`code ${code}`);
    this.code = code;
    this.restMs = restMs;
  }
  code;
  restMs;
};
async function text(r2, most) {
  const from = r2.body?.getReader(), parts = [];
  let n = 0;
  for (; ; ) {
    const x = await from?.read();
    if (!x || x.done) return Buffer.concat(parts).toString("utf8");
    n += x.value.length;
    if (n > most) throw new Refused(3);
    parts.push(x.value);
  }
}
var Node = class {
  /** (it starts with none kept and asks only when they are all there: a process that starts again and again makes no more calls than one that runs) */
  constructor(name, env, cfg) {
    this.name = name;
    this.env = env;
    this.cfg = cfg;
    this.filledAt = env.now();
  }
  name;
  env;
  cfg;
  ok = 0;
  failed = 0;
  /** of the last failure: the HTTP status, the number of a JSON-RPC error, 1 = no answer in time, 2 = not an answer, 3 = too long */
  code = 0;
  restUntil = -Infinity;
  left = 0;
  filledAt;
  full = false;
  get most() {
    return this.cfg.maxAccounts ?? 100;
  }
  get limited() {
    return this.cfg.callsPerSecond !== void 0;
  }
  /** may it be asked `n` times now? Whoever asks looks here first: the limit holds for orders too */
  may(n = 1) {
    const t = this.env.now(), rate = this.cfg.callsPerSecond;
    if (t < this.restUntil) return false;
    if (rate === void 0) return true;
    this.left = Math.min(BURST, this.left + Math.max(0, t - this.filledAt) / 1e3 * rate);
    this.filledAt = t;
    this.full ||= this.left >= BURST;
    return this.full && this.left >= n;
  }
  async call(method, params, most) {
    const { env, cfg } = this, stop = new AbortController();
    this.left--;
    try {
      const ask = (async () => {
        const r2 = await env.fetch(cfg.url, {
          method: "POST",
          headers: { "content-type": "application/json", ...cfg.headers },
          body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
          signal: stop.signal,
          redirect: "error"
          /* a header with a key would go along */
        });
        if (!r2.ok) throw new Refused(r2.status, 1e3 * (Number(r2.headers.get("retry-after")) || 0));
        const j = JSON.parse(await text(r2, most));
        if (j?.error) throw new Refused(Number.isSafeInteger(j.error.code) ? j.error.code : 2);
        return j?.result;
      })();
      const got = await Promise.race([ask, env.sleep(CALL_MS).then(() => {
        throw new Refused(1);
      })]);
      this.ok++;
      return got;
    } catch (e) {
      stop.abort();
      this.failed++;
      this.code = e instanceof Refused ? e.code : 2;
      if (this.code === 429) this.restUntil = env.now() + Math.min(MOST_REST_MS, Math.max(REST_MS, e instanceof Refused ? e.restMs : 0));
      throw new Refused(this.code);
    }
  }
  /** the newest slot that it knows of */
  async slot() {
    const s = await this.call("getSlot", [{ commitment: "processed" }], FRAME_CHARS);
    return isSlot(s) ? s : this.bad();
  }
  /** these accounts, all of one moment */
  async picture(keys) {
    const r2 = await this.call("getMultipleAccounts", [keys, { encoding: "base64", commitment: "confirmed" }], FRAME_CHARS + keys.length * ACCOUNT_CHARS);
    const slot = r2?.context?.slot, v = r2?.value;
    if (!isSlot(slot) || !Array.isArray(v) || v.length !== keys.length) return this.bad();
    return { slot, at: new Map(keys.map((k, i) => {
      const a = v[i];
      if (a === null) return [k, null];
      if (typeof a?.owner !== "string" || typeof a?.data?.[0] !== "string") return this.bad();
      return [k, { owner: a.owner, data: Buffer.from(a.data[0], "base64") }];
    })) };
  }
  bad() {
    this.failed++;
    this.code = 2;
    throw new Refused(2);
  }
};
var isSlot = (x) => Number.isSafeInteger(x) && x > 0;

// src/lean/solprice/sources.ts
var PYTH_SOL_USD = "ef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d";
var SOURCES = {
  pools: { group: "pools", host: "", everyMs: 2e3 },
  jupiter: { group: "oracles", host: "https://api.jup.ag", everyMs: 3e3, keyHeader: "x-api-key" },
  pyth: { group: "oracles", host: "https://hermes.pyth.network", everyMs: 2e3, keyHeader: "authorization" },
  coinbase: { group: "coinbase", host: "https://api.exchange.coinbase.com", everyMs: 2e3, licence: true },
  kraken: { group: "kraken", host: "https://api.kraken.com", everyMs: 2e3, licence: true },
  bitstamp: { group: "bitstamp", host: "https://www.bitstamp.net", everyMs: 2e3, licence: true }
};
var ANSWER_MS = 2e3;
var MOST_CHARS = 64e3;
var CHAIN_AHEAD_MS = 1e4;
var JUMP = 50;
var BLOCK_MS = 100;
var FORGET_MS = 3e4;
var WIDEST_BPS = 50;
var Away = class extends Error {
  constructor(code) {
    super(`code ${code}`);
    this.code = code;
  }
  code;
};
var Unsure = class extends Away {
  constructor() {
    super(4);
  }
};
var bad = () => {
  throw new Away(2);
};
var unsure = () => {
  throw new Unsure();
};
var num = (x) => {
  const n = typeof x === "number" ? x : typeof x === "string" && /^\d+(\.\d+)?$/.test(x) ? Number(x) : NaN;
  return Number.isFinite(n) && n > 0 ? n : bad();
};
var middle2 = (bid, ask) => bid <= ask && (ask - bid) / bid * 1e4 <= WIDEST_BPS ? (bid + ask) / 2 : unsure();
async function get(env, url, headers) {
  const stop = new AbortController();
  const ask = (async () => {
    const r2 = await env.fetch(url, { headers: { accept: "application/json", ...headers }, signal: stop.signal, redirect: "error" });
    if (!r2.ok) throw new Away(r2.status);
    const from = r2.body?.getReader(), parts = [];
    let n = 0;
    for (; ; ) {
      const x = await from?.read();
      if (!x || x.done) break;
      if ((n += x.value.length) > MOST_CHARS) throw new Away(3);
      parts.push(x.value);
    }
    return JSON.parse(Buffer.concat(parts).toString("utf8"));
  })();
  try {
    return await Promise.race([ask, env.sleep(ANSWER_MS).then(() => {
      throw new Away(1);
    })]);
  } catch (e) {
    stop.abort();
    ask.catch(() => {
    });
    throw e instanceof Away ? e : new Away(2);
  }
}
var READ = {
  pyth: { path: `/v2/updates/price/latest?ids[]=${PYTH_SOL_USD}&parsed=true`, word: (j) => {
    const p = j?.parsed?.length === 1 ? j.parsed[0] : bad();
    if (String(p?.id).replace(/^0x/, "") !== PYTH_SOL_USD) bad();
    const e = p.price?.expo, px = num(p.price?.price) * 10 ** (Number.isInteger(e) && e <= 0 && e >= -18 ? e : bad()), doubt = p.price?.conf, conf = (typeof doubt === "number" ? doubt : typeof doubt === "string" && /^\d+$/.test(doubt) ? Number(doubt) : bad()) * 10 ** e;
    return { px: !(conf >= 0) ? bad() : conf / px * 1e4 <= WIDEST_BPS ? px : unsure(), at: num(p.price.publish_time) * 1e3 };
  } },
  coinbase: { path: "/products/SOL-USD/book?level=1", word: (j) => ({ px: j?.auction_mode === false ? middle2(num(j.bids?.[0]?.[0]), num(j.asks?.[0]?.[0])) : j?.auction_mode === true ? unsure() : bad(), at: num(Date.parse(String(j.time))) }) },
  // a level says when it changed last; the newest of ten a side says when the book was alive
  kraken: { path: "/0/public/Depth?pair=SOLUSD&count=10", word: (j) => {
    const b = j?.error?.length === 0 ? j.result?.SOLUSD : bad();
    return { px: middle2(num(b?.bids?.[0]?.[0]), num(b?.asks?.[0]?.[0])), at: Math.max(...[...b.bids, ...b.asks].map((x) => num(x[2]))) * 1e3 };
  } },
  bitstamp: { path: "/api/v2/ticker/solusd/", word: (j) => ({ px: middle2(num(j?.bid), num(j?.ask)), at: num(j?.timestamp) * 1e3 }) }
};
function makeSource(env, c) {
  const s = SOURCES[c.id], host = c.host ?? s.host, headers = c.key && s.keyHeader ? { [s.keyHeader]: c.key } : {};
  if (c.id === "pools") {
    const node = new Node("pools", env, c.node), plan = new Plan(), m = { id: "SOL-USD", pools: c.pools, maxSpreadBps: c.maxSpreadBps, dexVol24hUsd: 0 }, clock = SYSVAR_CLOCK_PUBKEY2.toBase58();
    return { id: c.id, read: async () => {
      if (!node.may()) throw new Away(429);
      const p = await node.picture([clock, ...plan.keys(m)]).catch(() => {
        throw new Away(node.code);
      }), t = p.at.get(clock)?.data;
      if (!t || t.length < 40) return bad();
      let px;
      try {
        px = says(m, p.at, plan)?.px;
      } catch (e) {
        if (!(e instanceof More)) throw e;
      }
      if (px === void 0) return unsure();
      const at = Number(t.readBigInt64LE(32)) * 1e3, now = env.now();
      return { px, at: at > now && at - now <= CHAIN_AHEAD_MS ? now : at };
    } };
  }
  if (c.id === "jupiter") {
    let block = 0, came = 0, since;
    return { id: c.id, read: async () => {
      const x = (await get(env, `${host}/price/v3?ids=${SOL_MINT}`, headers))?.[SOL_MINT], px = num(x?.usdPrice), b = num(x?.blockId);
      const now = env.now();
      if (block && b < block && now - came > FORGET_MS) block = 0;
      if (block && b - block > JUMP + (now - came) / BLOCK_MS) return bad();
      if (b > block) {
        since = block ? now : void 0;
        block = b;
        came = now;
      }
      if (since === void 0 || b < block) return bad();
      return { px, at: since };
    } };
  }
  const r2 = READ[c.id];
  return { id: c.id, read: async () => {
    const j = await get(env, `${host}${r2.path}`, headers);
    try {
      return r2.word(j);
    } catch (e) {
      throw e instanceof Away ? e : new Away(2);
    }
  } };
}

// src/lean/solprice/prices.ts
var TELL_MS = 6e4;
var SolPrices = class {
  constructor(env, market, rule, sources) {
    this.env = env;
    this.market = market;
    this.rule = rule;
    this.of = new Map(sources.map((s) => [s.source.id, { ...s, newest: -Infinity, ok: 0, failed: 0, code: 0, offSince: env.now(), told: false }]));
  }
  env;
  market;
  rule;
  of;
  on = true;
  lastNo = "";
  start() {
    for (const [id, s] of this.of) void (async () => {
      while (this.on) {
        const t = this.env.now();
        await this.ask(s);
        await this.env.sleep(Math.max(200, SOURCES[id].everyMs - (this.env.now() - t)));
      }
    })();
  }
  stop() {
    this.on = false;
  }
  async ask(s) {
    try {
      const w2 = await s.source.read();
      s.ok++;
      s.code = 0;
      if (w2.at > s.newest || s.word && w2.at === s.newest || s.newest > this.env.now()) {
        s.word = w2;
        s.newest = w2.at;
      }
    } catch (e) {
      s.failed++;
      s.code = e instanceof Away ? e.code : 2;
      if (e instanceof Unsure) s.word = void 0;
    }
    this.look();
  }
  /** one round of all, for a run of one beat and for the tests */
  async round() {
    await Promise.all([...this.of.values()].map((s) => this.ask(s)));
  }
  voices() {
    return [...this.of].flatMap(([id, s]) => s.word ? [{ ...s.word, id, group: SOURCES[id].group, maker: s.maker }] : []);
  }
  verdict() {
    return decide(this.voices(), this.rule, this.env.now());
  }
  look() {
    const v = this.verdict(), t = this.env.now(), no3 = "no" in v ? v.no : "";
    if (no3 !== this.lastNo) {
      this.lastNo = no3;
      this.env.log(no3 ? `no price: ${no3}, agree=${v.agree.join("+") || "nobody"}` : `price again, agree=${v.agree.join("+")}`);
    }
    for (const [id, s] of this.of) {
      const good = v.agree.includes(id);
      if (good) {
        if (s.told) this.env.log(`source ${id} is back`);
        s.offSince = t;
        s.told = false;
      } else if (!no3 && !s.told && t - s.offSince > TELL_MS) {
        s.told = true;
        this.env.log(`ALERT source ${id} ${s.word && fresh(s.word, this.rule, t) ? `is ${Math.round(partBps(s.word.px, v.px))} bp away from the others` : `has said nothing for ${Math.round((t - s.offSince) / 1e3)} s, code ${s.code}`}`);
      }
    }
  }
  mean(market) {
    const v = market === this.market ? this.verdict() : { no: "" };
    return "px" in v ? { px: v.px, at: v.at, low: v.low, high: v.high } : void 0;
  }
  /** what one of them says alone is never posted, not as the first price either */
  last() {
    return void 0;
  }
  sources() {
    const v = this.verdict(), t = this.env.now();
    return this.voices().map((x) => ({ kind: x.maker ? "maker" : "witness", id: x.id, price: x.px, time: Math.floor(x.at / 1e3), state: fresh(x, this.rule, t) ? "fresh" : "old", used: x.maker && v.agree.includes(x.id) }));
  }
  health() {
    const v = this.verdict(), t = this.env.now();
    return JSON.stringify({ ..."no" in v ? { price: null, no: v.no } : { price: v.px, ageMs: t - v.at }, agree: v.agree, sources: Object.fromEntries([...this.of].map(([id, s]) => [id, { maker: s.maker, ok: s.ok, failed: s.failed, code: s.code, px: s.word?.px ?? null, ageMs: s.word ? t - s.word.at : null }])), markets: {} });
  }
};

// src/lean/solprice/settings.ts
import * as fs4 from "node:fs";
import * as path2 from "node:path";
import { createHash as createHash2 } from "node:crypto";
import { PublicKey as PublicKey7 } from "@solana/web3.js";
var leg = (dex, pool) => ({ dex, pool, baseMint: SOL_MINT, quoteMint: USDC_MINT, baseDecimals: 9, quoteDecimals: 6 });
var POOLS = [leg("orca-whirlpool", "Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE"), leg("raydium-clmm", "3ucNos4NbumPLZNWztqGHNFFgkHeRMBQAVemeeomsUxv")];
var MARKET = "SOL-USD";
var APPROVES = "percolator SOL price robot";
var no2 = (why) => {
  throw new Error(why);
};
function fields(x, what, names) {
  if (!x || typeof x !== "object" || Array.isArray(x)) return no2(`${what} is not an object`);
  const o = x, known2 = names.map((n) => n.replace("?", ""));
  for (const k of Object.keys(o)) if (!known2.includes(k)) no2(`${what}: unknown field ${JSON.stringify(k.slice(0, 40))}`);
  for (const n of names) if (!n.endsWith("?") && o[n] === void 0) no2(`${what}: ${n} is missing`);
  return o;
}
var text2 = (x, what, most = 200) => typeof x === "string" && x.trim() && x.length <= most && !/^(<.*>|UNSET|TODO.*)$/i.test(x.trim()) ? x : no2(`${what} is not filled in`);
var number = (x, what, lo, hi, whole = true) => typeof x === "number" && x >= lo && x <= hi && (!whole || Number.isInteger(x)) ? x : no2(`${what} must be ${whole ? "a whole number" : "a number"} from ${lo} to ${hi}`);
var address2 = (x, what) => {
  try {
    if (typeof x === "string" && new PublicKey7(x).toBase58() === x) return x;
  } catch {
  }
  return no2(`${what} is no address`);
};
var list = (x, what, n) => Array.isArray(x) && x.length >= n[0] && x.length <= n[1] ? x : no2(`${what} must be a list of ${n[0]} to ${n[1]}`);
var once = (xs, what) => {
  if (new Set(xs).size !== xs.length) no2(what);
};
function read(file, what) {
  let raw, st;
  try {
    st = fs4.statSync(file);
    raw = fs4.readFileSync(file);
  } catch {
    return no2(`the ${what} file cannot be read: ${file}`);
  }
  if (!st.isFile() || raw.length > 64e3) no2(`the ${what} file is no such file: ${file}`);
  if (st.mode & 18) no2(`the ${what} file can be changed by others (chmod go-w): ${file}`);
  if (process.getuid && st.uid !== process.getuid()) no2(`the ${what} file is not yours: ${file}`);
  try {
    return { json: JSON.parse(raw.toString("utf8")), sha256: createHash2("sha256").update(raw).digest("hex") };
  } catch {
    return no2(`the ${what} file is no JSON: ${file}`);
  }
}
function parseSettings(x) {
  const o = fields(x, "settings", ["v", "cluster", "genesisHash", "program", "set", "feed", "policy", "tickMs", "robots", "lowBalanceSol", "fee"]), genesis = text2(o.genesisHash, "genesisHash");
  if (o.v !== 1) no2("settings: v must be 1");
  const cluster = o.cluster === "mainnet-beta" || o.cluster === "local" ? o.cluster : no2("settings: cluster must be mainnet-beta (or local, for a test)");
  if (cluster === "mainnet-beta" ? genesis !== GENESIS_HASH.mainnet : genesis === GENESIS_HASH.mainnet || genesis === GENESIS_HASH.devnet) no2(`settings: genesisHash is not of ${cluster}`);
  const p = fields(o.policy, "policy", ["market", "unitExp", "makers", "witnesses", "pools", "need", "maxSpreadBps", "maxAgeSec", "moveBps", "heartbeatSec"]), ids = (k, n) => list(p[k], `policy.${k}`, n).map((s) => typeof s === "string" && Object.hasOwn(SOURCES, s) ? s : no2(`policy.${k}: unknown source ${JSON.stringify(s)}`));
  if (p.market !== MARKET) no2(`policy.market must be ${MARKET}`);
  const makers = ids("makers", [2, 6]), witnesses = ids("witnesses", [0, 4]), all = [...makers, ...witnesses], groups = (l) => new Set(l.map((s) => SOURCES[s].group)).size;
  once(all, "policy: a source is named twice");
  const pools = list(p.pools, "policy.pools", all.includes("pools") ? [1, 3] : [0, 0]).map((l, i) => {
    const q = fields(l, `policy.pools[${i}]`, ["dex", "pool"]);
    return typeof q.dex === "string" && Object.hasOwn(PROGRAMS, q.dex) ? { dex: q.dex, pool: address2(q.pool, `policy.pools[${i}].pool`) } : no2(`policy.pools[${i}]: unknown dex`);
  });
  once(pools.map((l) => l.pool), "policy: a pool is named twice");
  const need = number(p.need, "policy.need", 3, 6);
  if (groups(makers) < 2) no2("policy: the makers all stand on one root");
  if (groups(all) <= need) no2(`policy: ${groups(all)} independent sources for need ${need}: one that is away would stop the price`);
  const policy = { market: MARKET, unitExp: number(p.unitExp, "policy.unitExp", -6, -6), makers, witnesses, pools, need, maxSpreadBps: number(p.maxSpreadBps, "policy.maxSpreadBps", 10, 100), maxAgeSec: number(p.maxAgeSec, "policy.maxAgeSec", 3, 15), moveBps: number(p.moveBps, "policy.moveBps", 1, 50), heartbeatSec: number(p.heartbeatSec, "policy.heartbeatSec", 2, 15) };
  const robots = list(o.robots, "robots", [3, 8]).map((r2, i) => {
    const q = fields(r2, `robots[${i}]`, ["name", "key", "home"]);
    return { name: text2(q.name, `robots[${i}].name`, 32), key: address2(q.key, `robots[${i}].key`), home: text2(q.home, `robots[${i}].home`, 64) };
  });
  for (const k of ["name", "key", "home"]) once(robots.map((r2) => r2[k].toLowerCase()), `robots: two have the same ${k}: each needs its own`);
  const named = [address2(o.program, "program"), address2(o.set, "set"), address2(o.feed, "feed"), ...robots.map((r2) => r2.key)];
  once(named, "settings: one address stands for two things");
  const f = fields(o.fee, "fee", ["units", "microLamports", "mostMicroLamports"]), microLamports = number(f.microLamports, "fee.microLamports", 0, 1e7);
  return { cluster, genesis, program: named[0], set: named[1], feed: named[2], policy, tickMs: number(o.tickMs, "tickMs", 1e3, 5e3), robots, lowBalanceSol: number(o.lowBalanceSol, "lowBalanceSol", 0.01, 100, false), fee: { units: number(f.units, "fee.units", 1e4, 14e5), microLamports, mostMicroLamports: number(f.mostMicroLamports, "fee.mostMicroLamports", microLamports, 1e7) } };
}
var policyOf = (s) => {
  const hash = createHash2("sha256").update(jcs(s.policy)).digest(), { market, unitExp, moveBps, heartbeatSec } = s.policy;
  return { policy: { market, feed: s.feed, class: "major", unitExp, sources: [], maxSpreadBps: s.policy.maxSpreadBps, minSources: s.policy.need, moveBps, heartbeatSec }, hash, hashHex: hash.toString("hex"), tag: policyTagOf(hash), file: "settings" };
};
function checkApproval(x, s, sha2562, live, now) {
  const o = fields(x, "approval", ["v", "approves", "cluster", "settingsSha256", "robots", "mode", "licensed", "by", "words", "date", "until"]);
  if (o.v !== 1 || o.approves !== APPROVES) no2(`approval: it must say v 1 and approves ${JSON.stringify(APPROVES)}`);
  if (o.cluster !== s.cluster) no2(`approval is for ${JSON.stringify(o.cluster)}, the settings are for ${s.cluster}`);
  if (o.settingsSha256 !== sha2562) no2(`approval is for other settings: these have the sha256 ${sha2562}`);
  if ([...list(o.robots, "approval.robots", [3, 8])].sort().join() !== s.robots.map((r2) => r2.key).sort().join()) no2("approval names other robots than the settings");
  if (o.mode !== "dry" && o.mode !== "live") no2("approval: mode must be dry or live");
  if (live && o.mode !== "live") no2("approval is for a dry run, and --live was asked for");
  text2(o.by, "approval.by");
  text2(o.words, "approval.words", 2e3);
  const day = (k) => {
    const t = /^\d{4}-\d\d-\d\d$/.test(String(o[k])) ? Date.parse(`${o[k]}T00:00:00Z`) : NaN;
    return Number.isFinite(t) ? t : no2(`approval.${k} must be a day, as 2027-01-31`);
  }, date = day("date"), until = day("until") + 864e5;
  if (date > now) no2("approval is dated in the future");
  if (until <= now) no2(`approval ended on ${o.until}`);
  if (until - date > 93 * 864e5) no2("approval is for more than 92 days");
  const licensed = list(o.licensed, "approval.licensed", [0, 6]);
  for (const m of s.policy.makers) if (SOURCES[m].licence && !licensed.includes(m)) no2(`${m} forbids to publish prices made of its own without a licence: make it a witness, or name it in approval.licensed`);
  return { until };
}
var operator = (u) => u.hostname === "127.0.0.1" ? u.host : u.hostname.split(".").slice(-2).join(".");
function readHome(x, file, s) {
  const o = fields(x, "home", ["v", "robot", "home", "keyFile", "rpc", "poolsNode?", "keyFiles?", "hosts?", "healthFile?", "archiveDir?"]), local = s.cluster === "local", secret = (f, what) => {
    const k = readSecretFile(path2.resolve(path2.dirname(file), text2(f, what)), { cluster: "mainnet", what }).trim();
    return /^((Bearer|Basic) )?[\x21-\x7e]+$/.test(k) ? k : no2(`${what} is not one line of text`);
  };
  if (o.v !== 1) no2("home: v must be 1");
  const node = (n, what) => {
    const q = fields(n, what, ["url", "header?", "keyFile?"]), url = text2(q.url, `${what}.url`);
    assertMainnetRpcUrl(url, `${what}.url`);
    const u = new URL(url);
    if (u.search || u.hash || u.username || u.password || u.pathname.split("/").some((y) => y.length > 20)) no2(`${what}.url has a key in it: give it as header and keyFile`);
    if (!local && u.protocol !== "https:") no2(`${what}.url must be https`);
    if (q.header === void 0 !== (q.keyFile === void 0)) no2(`${what} needs both header and keyFile, or neither`);
    return { url: u.href, ...q.header === void 0 ? {} : { headers: { [text2(q.header, `${what}.header`, 40)]: secret(q.keyFile, `${what}.keyFile`) } } };
  };
  const index = s.robots.findIndex((r2) => r2.name === o.robot);
  if (index < 0) no2("home: robot is none of the settings'");
  const me = s.robots[index];
  if (o.home !== me.home) no2(`home: this is ${JSON.stringify(o.home)}, robot ${me.name} lives in ${JSON.stringify(me.home)}`);
  const keyFile = path2.resolve(path2.dirname(file), text2(o.keyFile, "home.keyFile")), payer = loadKeypairFile(keyFile, { cluster: "mainnet", what: "home.keyFile" });
  if (payer.publicKey.toBase58() !== me.key) no2(`home.keyFile is not the key of robot ${me.name}`);
  for (const f of fs4.readdirSync(path2.dirname(keyFile))) {
    let k;
    try {
      const g = path2.join(path2.dirname(keyFile), f);
      if (fs4.statSync(g).size > 1e3) continue;
      k = JSON.parse(fs4.readFileSync(g, "utf8"));
    } catch {
      continue;
    }
    if (Array.isArray(k) && k.length === 64) {
      const pub = new PublicKey7(Uint8Array.from(k.slice(32))).toBase58();
      if (pub !== me.key && s.robots.some((r2) => r2.key === pub)) no2("home: another robot's key lies beside this one; each robot needs a home of its own");
    }
  }
  const rpc = list(o.rpc, "home.rpc", [local ? 1 : 2, 4]).map((n, i) => node(n, `home.rpc[${i}]`));
  once(rpc.map((r2) => operator(new URL(r2.url))), "home.rpc: two nodes of one operator are away together");
  const all = [...s.policy.makers, ...s.policy.witnesses], files = fields(o.keyFiles ?? {}, "home.keyFiles", ["jupiter?", "pyth?"]), keys = {};
  if (files.jupiter !== void 0) keys.jupiter = secret(files.jupiter, "home.keyFiles.jupiter");
  if (files.pyth !== void 0) keys.pyth = `Bearer ${secret(files.pyth, "home.keyFiles.pyth").replace(/^Bearer /, "")}`;
  if (all.includes("pyth") && !keys.pyth && !local) no2("home.keyFiles.pyth is missing: Pyth answers nobody without a key");
  if (all.includes("pools") !== (o.poolsNode !== void 0)) no2("home.poolsNode is needed for the source pools, and only for it");
  if (o.hosts !== void 0 && !local) no2("home.hosts is for a local test only");
  const hosts = fields(o.hosts ?? {}, "home.hosts", Object.keys(SOURCES).map((k) => `${k}?`));
  for (const h of Object.values(hosts)) if (new URL(h).hostname !== "127.0.0.1") no2("home.hosts must be on this machine");
  const at = (k) => o[k] === void 0 ? {} : { [k]: path2.resolve(path2.dirname(file), text2(o[k], `home.${k}`)) };
  return { index, name: me.name, payer, rpc, ...o.poolsNode === void 0 ? {} : { node: node(o.poolsNode, "home.poolsNode") }, keys, hosts, ...at("healthFile"), ...at("archiveDir") };
}
function check(file) {
  const s = read(file, "settings"), settings = parseSettings(s.json);
  return { settings, sha256: s.sha256, policyHash: policyOf(settings).hashHex };
}
function start(argv, now) {
  const files = {};
  let live = false, single = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--live") live = true;
    else if (a === "--once") single = true;
    else if (["--settings", "--approval", "--home"].includes(a) && argv[i + 1] && !argv[i + 1].startsWith("--") && !files[a]) files[a] = argv[++i];
    else no2(`unknown argument ${JSON.stringify(a.slice(0, 40))}`);
  }
  for (const a of ["--settings", "--approval", "--home"]) if (!files[a]) no2(`${a} FILE is missing: without written settings and an approval this robot does not start`);
  const s = read(files["--settings"], "settings"), settings = parseSettings(s.json), { until } = checkApproval(read(files["--approval"], "approval").json, settings, s.sha256, live, now);
  return { live, once: single, settings, sha256: s.sha256, until, home: readHome(read(files["--home"], "home").json, path2.resolve(files["--home"]), settings) };
}
function checkSet(s, set, power) {
  const live = set.keys.filter((k) => k.live).map((k) => k.key.toBase58());
  if (live.some((k) => !s.robots.some((r2) => r2.key === k))) no2("the set on the chain has other keys than the robots of the settings");
  if (set.params.k < CANON.kMin || set.params.k * 2n <= BigInt(set.nLive)) no2("the set on the chain lets a minority of the robots make a price");
  if (BigInt(s.policy.maxSpreadBps) > set.params.confCapBps) no2("policy.maxSpreadBps is more than the set's confCapBps: the program would refuse what the rule allows");
  if (BigInt(s.policy.maxSpreadBps) > set.params.bandBps) no2("policy.maxSpreadBps is more than the set's bandBps: in a fast hour the robots would not be taken for agreeing");
  if (set.params.maxAgeSlots > 80n) no2("the set's maxAgeSlots is more than 80: whenever one robot stops the feed would be too old for its readers");
  if (BigInt(s.policy.maxAgeSec + s.policy.heartbeatSec) >= set.params.maxAgeSecs) no2("policy.maxAgeSec and heartbeatSec together are not shorter than the set's maxAgeSecs: the feed would have holes");
  if (s.robots.some((r2) => power.includes(r2.key))) no2("a robot's key is also admin, guardian or pauser of the price program");
  return s.robots.filter((r2) => !live.includes(r2.key)).map((r2) => r2.name);
}

// src/lean-sol-pusher.ts
var log = (l) => console.log(`${(/* @__PURE__ */ new Date()).toISOString()} ${l}`);
console.error = console.warn = () => log(pfp("FAIL", { stage: "library", err: "a library wrote a message" }));
var healthFile;
async function main() {
  const args = process.argv.slice(2);
  if (args[0] === "--check" && args.length === 2) {
    try {
      const c = check(args[1]);
      log(pfp("CHECK", { cluster: c.settings.cluster, sha256: c.sha256, policyHash: c.policyHash }));
      return;
    } catch (e) {
      throw new Said(e.message);
    }
  }
  let s;
  try {
    s = start(args, Date.now());
  } catch (e) {
    throw new Said(`refusing to start: ${e.message}`);
  }
  const { settings, home, live } = s, { policy } = settings, programId = new PublicKey8(settings.program), set = new PublicKey8(settings.set);
  healthFile = home.healthFile;
  log(pfp("SETTINGS", { cluster: settings.cluster, robot: home.name, home: settings.robots[home.index].home, sha256: s.sha256, policyHash: policyOf(settings).hashHex, mode: live ? "live" : "dryrun", until: new Date(s.until).toISOString() }));
  const nodes = new Map(home.rpc.map((r3) => [r3.url, r3])), conns = /* @__PURE__ */ new Map(), socket = createKeepAliveFetch({ maxSockets: 4 }).fetch;
  const mk = (url) => {
    let c = conns.get(url);
    if (!c) conns.set(url, c = new Connection3(url, { commitment: "confirmed", disableRetryOnRateLimit: true, httpHeaders: nodes.get(url).headers, fetch: ((u, o) => socket(u, { ...o, signal: AbortSignal.timeout(4e3) })) }));
    return c;
  };
  const ring = new EndpointRing([...nodes.keys()], settings.genesis, (u) => mk(u).getGenesisHash(), mk, log);
  await ring.verifyAll(true);
  const root = deriveRoot(programId)[0], [r2, k] = (await retryTransient("set", () => ring.getMultipleAccountsInfoAndContext([root, set], "confirmed"), { log })).value;
  if (!r2 || !k || !r2.owner.equals(programId) || !k.owner.equals(programId) || r2.data.length !== ROOT_SIZE || k.data.length !== SET_SIZE) throw new Said("refusing to start: the price program's root or set is not on this chain");
  const p = parseRoot(r2.data);
  try {
    const gone = checkSet(settings, parseSet(k.data), [p.admin, p.guardian, p.pauser0, p.pauser1].map((x) => x.toBase58()));
    if (gone.length) log(pfp("ALERT", { kind: "robot_without_key", robots: gone.join(",") }));
  } catch (e) {
    throw new Said(`refusing to start: ${e.message}`);
  }
  const env = { now: Date.now, sleep, fetch, log: (l) => log(pfp("PRICE", { said: l })), store: { get: () => void 0, set: () => {
  } } };
  const pools = policy.pools.map((l) => ({ ...POOLS[0], ...l })), prices = new SolPrices(env, MARKET, policy, [...policy.makers, ...policy.witnesses].map((id) => ({ maker: policy.makers.includes(id), source: makeSource(env, { id, ...id === "pools" ? { pools, maxSpreadBps: policy.maxSpreadBps, node: home.node } : {}, ...home.keys[id] ? { key: home.keys[id] } : {}, ...home.hosts[id] ? { host: home.hosts[id] } : {} }) })));
  const pusher = new PushFeedPusher({
    conn: ring,
    programId,
    set,
    payer: home.payer,
    policies: [policyOf(settings)],
    prices,
    live,
    log,
    tickMs: settings.tickMs,
    tickPhaseMs: Math.floor(settings.tickMs * home.index / settings.robots.length),
    landWaitMs: 5e3,
    keepYoung: true,
    fee: settings.fee,
    lut: null,
    lowBalanceLamports: Math.round(settings.lowBalanceSol * LAMPORTS_PER_SOL),
    ...healthFile ? { healthFile } : {},
    ...home.archiveDir ? { archiveDir: home.archiveDir } : {}
  });
  await retryTransient("init", () => pusher.init(), { log });
  const soon = () => {
    if (s.until - Date.now() < 7 * 864e5) log(pfp("ALERT", { kind: "approval_ends", until: new Date(s.until).toISOString(), say: "this robot goes on, but does not start again after that" }));
  };
  soon();
  setInterval(soon, 6 * 36e5).unref();
  let stopping = false;
  for (const g of ["SIGINT", "SIGTERM"]) process.on(g, () => {
    if (stopping) process.exit(1);
    stopping = true;
    log(pfp("STOP", { signal: g }));
    prices.stop();
    pusher.stop();
  });
  prices.start();
  if (s.once) {
    for (let i = 0; i < 40 && !prices.mean(MARKET); i++) await sleep(250);
    const t = await pusher.tick();
    prices.stop();
    log(pfp("TICK", { once: true, sent: t.sent, batches: t.batches.length, skipped: Object.entries(t.skipped).map(([m, w2]) => `${m}=${w2}`).join(",") }));
    return;
  }
  await pusher.run();
  prices.stop();
}
process.on("unhandledRejection", (e) => log(pfp("FAIL", { stage: "unhandled", err: errText(e) })));
main().then(() => process.exit(0), (e) => {
  log(pfp("STOP", { err: errText(e) }));
  if (healthFile) stopped(healthFile, "error", errText(e));
  process.exit(1);
});
