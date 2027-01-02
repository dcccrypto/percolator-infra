// src/lean/solprice/testkit.ts
import { Keypair as Keypair2 } from "@solana/web3.js";

// src/lean/solprice/settings.ts
import { PublicKey as PublicKey4 } from "@solana/web3.js";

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
var ROOT_SEED = Buffer.from("pfrt");
var BPF_UPGRADEABLE = new PublicKey2("BPFLoaderUpgradeab1e11111111111111111111111");

// src/lean/pushfeed/policy.ts
import { PublicKey as PublicKey3 } from "@solana/web3.js";

// src/lean/pushfeed/user-policy.ts
var SOL_MINT = "So11111111111111111111111111111111111111112";
var USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
var DEX_CODES = { wp: "orca-whirlpool", rc: "raydium-cpmm", r4: "raydium-amm-v4", rl: "raydium-clmm", ps: "pumpswap", md: "meteora-dlmm", m2: "meteora-damm-v2" };

// src/lean/pushfeed/policy.ts
var DEX_NAMES = Object.values(DEX_CODES);

// src/lean/solprice/sources.ts
import { SYSVAR_CLOCK_PUBKEY } from "@solana/web3.js";
var PYTH_SOL_USD = "ef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d";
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

// src/lean/solprice/testkit.ts
var NOW = Date.now();
function answer(id, px, at, block = 1) {
  const bid = String(px * 0.9999), ask = String(px * 1.0001), s = Math.floor(at / 1e3);
  switch (id) {
    case "jupiter":
      return { So11111111111111111111111111111111111111112: { usdPrice: px, blockId: block, decimals: 9 } };
    case "pyth":
      return { parsed: [{ id: PYTH_SOL_USD, price: { price: String(Math.round(px * 1e8)), conf: "3000000", expo: -8, publish_time: s } }] };
    case "coinbase":
      return { bids: [[bid, "1", 1]], asks: [[ask, "1", 1]], auction_mode: false, time: new Date(at).toISOString() };
    case "kraken":
      return { error: [], result: { SOLUSD: { asks: [[ask, "1", s]], bids: [[bid, "1", s - 4]] } } };
    case "bitstamp":
      return { bid, ask, timestamp: String(s) };
  }
}

// src/lean/solprice/__fixtures__/pools-1230.json
var pools_1230_default = { slot: 487663721, unix: 1798605504, accounts: { SysvarC1ock11111111111111111111111111111111: ["Sysvar1111111111111111111111111111111111111", "aSgRHQAAAABKUzNrAAAAAGgEAAAAAAAAaQQAAAAAAADAijRrAAAAAA=="], Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE: ["whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc", "P5XRDOGAYwkT5EH4ORPKaLBjT7Al/eqohzfoQRDRJV41ezN33e4czf8EAAQAkAEUBbVBcxIMzAEAAAAAAAAAAABmOJD1Yo0xPgAAAAAAAAAAdJH//01x2hAAAAAAg/23AAAAAAAGm4hX/quBhPtof2NGGMA12sQ53BrrO1WYoPAAAAAAAchN8kM4mDvkqFswl7r0C8lXEQjSiawAs2jfF11Edc96Ionka1cTKMcAAAAAAAAAAMb6evO+2606PWXzaqvJdDGxu+TC0vbg5HymAgNFL11hFl+VcsWpaqUC3VEQVKJqbSWO98HW1sGu4SkZFNxRAjLb4rcCy66kGAAAAAAAAAAAvIo0awAAAAAMANCv64YU2n8Zq6AtQPGMaSWF9lAg387T1eX5qcDE4Q8bkJQIzrVDfhKReyB9qZTQ6FenQB4SLAPfa/fG1/wqui6/LwKaI7GKR1R798LZ7CubYjLuw+NoR9dh+omDPGYAAAAAAAAAAAAAAAAAAAAAIxHh3tFPDkQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA="], "3ucNos4NbumPLZNWztqGHNFFgkHeRMBQAVemeeomsUxv": ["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"] } };
export {
  POOLS,
  answer,
  pools_1230_default as pictures
};
