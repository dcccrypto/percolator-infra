// src/lean/solprice/settings.ts
import { createHash } from "node:crypto";
import { PublicKey as PublicKey4 } from "@solana/web3.js";

// src/rpc-failover.ts
var GENESIS_HASH = {
  devnet: "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG",
  mainnet: "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d"
};

// src/lean/mainnet-guard.ts
import { Keypair } from "@solana/web3.js";

// src/lean/price/pools.ts
import { PublicKey } from "@solana/web3.js";
var PROGRAMS = {
  "raydium-amm-v4": "675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8",
  "raydium-cpmm": "CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C",
  "raydium-clmm": "CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK",
  pumpswap: "pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA",
  "orca-whirlpool": "whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc",
  "meteora-damm-v2": "cpamdpZCGKUy5JxQXB4dcpGPiikHawvSWAd6mEn1sGG"
};
var key = (s) => new PublicKey(s);
var PUMP_GLOBAL = PublicKey.findProgramAddressSync([Buffer.from("global_config")], key(PROGRAMS.pumpswap))[0].toBase58();
var disc = (...b) => Buffer.from(b);
var STATE = disc(247, 237, 227, 245, 215, 195, 222, 70);
var POOL = disc(241, 154, 109, 4, 17, 177, 109, 188);
var WHIRL = disc(63, 149, 209, 12, 225, 128, 99, 9);
var GLOBAL = disc(149, 8, 156, 202, 160, 252, 176, 217);
var BAND = 1.25;
var STEP = 1.0001;
var BAND_STEPS = Math.ceil(Math.log(BAND) / Math.log(STEP));
var WHIRL_FIXED = disc(69, 97, 189, 190, 110, 7, 66, 187);
var WHIRL_DYNAMIC = disc(17, 216, 246, 142, 225, 199, 218, 56);
var RAY_STEPS = disc(192, 155, 85, 205, 49, 249, 129, 42);

// src/lean/pushfeed/client.ts
import { PublicKey as PublicKey2, TransactionInstruction, SystemProgram } from "@solana/web3.js";
var KEYS_MAX = 8;
var ROOT_SEED = Buffer.from("pfrt");
var BPF_UPGRADEABLE = new PublicKey2("BPFLoaderUpgradeab1e11111111111111111111111");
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
var pk = (b, off) => new PublicKey2(b.subarray(off, off + 32));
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

// src/lean/pushfeed/policy.ts
import { PublicKey as PublicKey3 } from "@solana/web3.js";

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

// src/lean/solprice/sources.ts
import { SYSVAR_CLOCK_PUBKEY } from "@solana/web3.js";
var PYTH_SOL_USD = "ef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d";
var SOURCES = {
  pools: { group: "pools", host: "", everyMs: 2e3 },
  jupiter: { group: "oracles", host: "https://api.jup.ag", everyMs: 3e3, keyHeader: "x-api-key" },
  pyth: { group: "oracles", host: "https://hermes.pyth.network", everyMs: 2e3, keyHeader: "authorization" },
  coinbase: { group: "coinbase", host: "https://api.exchange.coinbase.com", everyMs: 2e3, licence: true },
  kraken: { group: "kraken", host: "https://api.kraken.com", everyMs: 2e3, licence: true },
  bitstamp: { group: "bitstamp", host: "https://www.bitstamp.net", everyMs: 2e3, licence: true }
};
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
var middle = (bid, ask) => bid <= ask && (ask - bid) / bid * 1e4 <= WIDEST_BPS ? (bid + ask) / 2 : unsure();
var READ = {
  pyth: { path: `/v2/updates/price/latest?ids[]=${PYTH_SOL_USD}&parsed=true`, word: (j) => {
    const p = j?.parsed?.length === 1 ? j.parsed[0] : bad();
    if (String(p?.id).replace(/^0x/, "") !== PYTH_SOL_USD) bad();
    const e = p.price?.expo, px = num(p.price?.price) * 10 ** (Number.isInteger(e) && e <= 0 && e >= -18 ? e : bad()), doubt = p.price?.conf, conf = (typeof doubt === "number" ? doubt : typeof doubt === "string" && /^\d+$/.test(doubt) ? Number(doubt) : bad()) * 10 ** e;
    return { px: !(conf >= 0) ? bad() : conf / px * 1e4 <= WIDEST_BPS ? px : unsure(), at: num(p.price.publish_time) * 1e3 };
  } },
  coinbase: { path: "/products/SOL-USD/book?level=1", word: (j) => ({ px: j?.auction_mode === false ? middle(num(j.bids?.[0]?.[0]), num(j.asks?.[0]?.[0])) : j?.auction_mode === true ? unsure() : bad(), at: num(Date.parse(String(j.time))) }) },
  // a level says when it changed last; the newest of ten a side says when the book was alive
  kraken: { path: "/0/public/Depth?pair=SOLUSD&count=10", word: (j) => {
    const b = j?.error?.length === 0 ? j.result?.SOLUSD : bad();
    return { px: middle(num(b?.bids?.[0]?.[0]), num(b?.asks?.[0]?.[0])), at: Math.max(...[...b.bids, ...b.asks].map((x) => num(x[2]))) * 1e3 };
  } },
  bitstamp: { path: "/api/v2/ticker/solusd/", word: (j) => ({ px: middle(num(j?.bid), num(j?.ask)), at: num(j?.timestamp) * 1e3 }) }
};

// src/lean/solprice/settings.ts
var leg = (dex, pool) => ({ dex, pool, baseMint: SOL_MINT, quoteMint: USDC_MINT, baseDecimals: 9, quoteDecimals: 6 });
var POOLS = [leg("orca-whirlpool", "Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE"), leg("raydium-clmm", "3ucNos4NbumPLZNWztqGHNFFgkHeRMBQAVemeeomsUxv")];
var MARKET = "SOL-USD";
var no = (why) => {
  throw new Error(why);
};
function fields(x, what, names) {
  if (!x || typeof x !== "object" || Array.isArray(x)) return no(`${what} is not an object`);
  const o = x, known = names.map((n) => n.replace("?", ""));
  for (const k of Object.keys(o)) if (!known.includes(k)) no(`${what}: unknown field ${JSON.stringify(k.slice(0, 40))}`);
  for (const n of names) if (!n.endsWith("?") && o[n] === void 0) no(`${what}: ${n} is missing`);
  return o;
}
var text = (x, what, most = 200) => typeof x === "string" && x.trim() && x.length <= most && !/^(<.*>|UNSET|TODO.*)$/i.test(x.trim()) ? x : no(`${what} is not filled in`);
var number = (x, what, lo, hi, whole = true) => typeof x === "number" && x >= lo && x <= hi && (!whole || Number.isInteger(x)) ? x : no(`${what} must be ${whole ? "a whole number" : "a number"} from ${lo} to ${hi}`);
var address = (x, what) => {
  try {
    if (typeof x === "string" && new PublicKey4(x).toBase58() === x) return x;
  } catch {
  }
  return no(`${what} is no address`);
};
var list = (x, what, n) => Array.isArray(x) && x.length >= n[0] && x.length <= n[1] ? x : no(`${what} must be a list of ${n[0]} to ${n[1]}`);
var once = (xs, what) => {
  if (new Set(xs).size !== xs.length) no(what);
};
function parseSettings(x) {
  const o = fields(x, "settings", ["v", "cluster", "genesisHash", "program", "set", "feed", "policy", "tickMs", "robots", "lowBalanceSol", "fee"]), genesis = text(o.genesisHash, "genesisHash");
  if (o.v !== 1) no("settings: v must be 1");
  const cluster = o.cluster === "mainnet-beta" || o.cluster === "local" ? o.cluster : no("settings: cluster must be mainnet-beta (or local, for a test)");
  if (cluster === "mainnet-beta" ? genesis !== GENESIS_HASH.mainnet : genesis === GENESIS_HASH.mainnet || genesis === GENESIS_HASH.devnet) no(`settings: genesisHash is not of ${cluster}`);
  const p = fields(o.policy, "policy", ["market", "unitExp", "makers", "witnesses", "pools", "need", "maxSpreadBps", "maxAgeSec", "moveBps", "heartbeatSec"]), ids = (k, n) => list(p[k], `policy.${k}`, n).map((s) => typeof s === "string" && Object.hasOwn(SOURCES, s) ? s : no(`policy.${k}: unknown source ${JSON.stringify(s)}`));
  if (p.market !== MARKET) no(`policy.market must be ${MARKET}`);
  const makers = ids("makers", [2, 6]), witnesses = ids("witnesses", [0, 4]), all = [...makers, ...witnesses], groups = (l) => new Set(l.map((s) => SOURCES[s].group)).size;
  once(all, "policy: a source is named twice");
  const pools = list(p.pools, "policy.pools", all.includes("pools") ? [1, 3] : [0, 0]).map((l, i) => {
    const q = fields(l, `policy.pools[${i}]`, ["dex", "pool"]);
    return typeof q.dex === "string" && Object.hasOwn(PROGRAMS, q.dex) ? { dex: q.dex, pool: address(q.pool, `policy.pools[${i}].pool`) } : no(`policy.pools[${i}]: unknown dex`);
  });
  once(pools.map((l) => l.pool), "policy: a pool is named twice");
  const need = number(p.need, "policy.need", 3, 6);
  if (groups(makers) < 2) no("policy: the makers all stand on one root");
  if (groups(all) <= need) no(`policy: ${groups(all)} independent sources for need ${need}: one that is away would stop the price`);
  const policy = { market: MARKET, unitExp: number(p.unitExp, "policy.unitExp", -6, -6), makers, witnesses, pools, need, maxSpreadBps: number(p.maxSpreadBps, "policy.maxSpreadBps", 10, 100), maxAgeSec: number(p.maxAgeSec, "policy.maxAgeSec", 3, 15), moveBps: number(p.moveBps, "policy.moveBps", 1, 50), heartbeatSec: number(p.heartbeatSec, "policy.heartbeatSec", 2, 15) };
  const robots = list(o.robots, "robots", [3, 8]).map((r, i) => {
    const q = fields(r, `robots[${i}]`, ["name", "key", "home"]);
    return { name: text(q.name, `robots[${i}].name`, 32), key: address(q.key, `robots[${i}].key`), home: text(q.home, `robots[${i}].home`, 64) };
  });
  for (const k of ["name", "key", "home"]) once(robots.map((r) => r[k].toLowerCase()), `robots: two have the same ${k}: each needs its own`);
  const named = [address(o.program, "program"), address(o.set, "set"), address(o.feed, "feed"), ...robots.map((r) => r.key)];
  once(named, "settings: one address stands for two things");
  const f = fields(o.fee, "fee", ["units", "microLamports", "mostMicroLamports"]), microLamports = number(f.microLamports, "fee.microLamports", 0, 1e7);
  return { cluster, genesis, program: named[0], set: named[1], feed: named[2], policy, tickMs: number(o.tickMs, "tickMs", 1e3, 5e3), robots, lowBalanceSol: number(o.lowBalanceSol, "lowBalanceSol", 0.01, 100, false), fee: { units: number(f.units, "fee.units", 1e4, 14e5), microLamports, mostMicroLamports: number(f.mostMicroLamports, "fee.mostMicroLamports", microLamports, 1e7) } };
}
var policyOf = (s) => {
  const hash = createHash("sha256").update(jcs(s.policy)).digest(), { market, unitExp, moveBps, heartbeatSec } = s.policy;
  return { policy: { market, feed: s.feed, class: "major", unitExp, sources: [], maxSpreadBps: s.policy.maxSpreadBps, minSources: s.policy.need, moveBps, heartbeatSec }, hash, hashHex: hash.toString("hex"), tag: policyTagOf(hash), file: "settings" };
};
function checkSet(s, set, power) {
  const live = set.keys.filter((k) => k.live).map((k) => k.key.toBase58());
  if (live.some((k) => !s.robots.some((r) => r.key === k))) no("the set on the chain has other keys than the robots of the settings");
  if (set.params.k < CANON.kMin || set.params.k * 2n <= BigInt(set.nLive)) no("the set on the chain lets a minority of the robots make a price");
  if (BigInt(s.policy.maxSpreadBps) > set.params.confCapBps) no("policy.maxSpreadBps is more than the set's confCapBps: the program would refuse what the rule allows");
  if (BigInt(s.policy.maxSpreadBps) > set.params.bandBps) no("policy.maxSpreadBps is more than the set's bandBps: in a fast hour the robots would not be taken for agreeing");
  if (set.params.maxAgeSlots > 80n) no("the set's maxAgeSlots is more than 80: whenever one robot stops the feed would be too old for its readers");
  if (BigInt(s.policy.maxAgeSec + s.policy.heartbeatSec) >= set.params.maxAgeSecs) no("policy.maxAgeSec and heartbeatSec together are not shorter than the set's maxAgeSecs: the feed would have holes");
  if (s.robots.some((r) => power.includes(r.key))) no("a robot's key is also admin, guardian or pauser of the price program");
  return s.robots.filter((r) => !live.includes(r.key)).map((r) => r.name);
}
export {
  checkSet,
  parseRoot,
  parseSet,
  parseSettings,
  policyOf
};
