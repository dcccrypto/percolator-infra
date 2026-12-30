var __defProp = Object.defineProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};

// percolator-lean/companions/client/launcher.ts
var launcher_exports = {};
__export(launcher_exports, {
  BPF_UPGRADEABLE_LOADER: () => BPF_UPGRADEABLE_LOADER,
  CANON: () => CANON,
  CANON_GRACE_SLOTS: () => CANON_GRACE_SLOTS,
  CANON_LIVE: () => CANON_LIVE,
  CANON_MARK: () => CANON_MARK,
  FEED_REGISTRY_SIZE: () => FEED_REGISTRY_SIZE,
  FEED_TYPE: () => FEED_TYPE,
  FEE_SPLIT: () => FEE_SPLIT,
  LAUNCHER_CFG_SIZE: () => LAUNCHER_CFG_SIZE,
  LAUNCHER_VERSION: () => LAUNCHER_VERSION,
  LERR: () => LERR,
  MARKET_RECORD_SIZE: () => MARKET_RECORD_SIZE,
  MARKET_SIZE: () => MARKET_SIZE,
  MAX_PRICE: () => MAX_PRICE,
  MIN_BUF_COOLDOWN: () => MIN_BUF_COOLDOWN,
  MIN_BUF_DELAY: () => MIN_BUF_DELAY,
  MIN_POOL_SHARES: () => MIN_POOL_SHARES,
  ORACLE_CLASS: () => ORACLE_CLASS,
  PYTH_DEVNET_FEEDS: () => PYTH_DEVNET_FEEDS,
  PYTH_PUSH_PROGRAM: () => PYTH_PUSH_PROGRAM,
  PYTH_RECEIVER: () => PYTH_RECEIVER,
  REG_MAX: () => REG_MAX,
  SPLIT_SEED: () => SPLIT_SEED,
  activate: () => activate,
  deriveBufferPool: () => deriveBufferPool,
  deriveProgramData: () => deriveProgramData,
  derivePushFeed: () => derivePushFeed,
  deriveSplitPda: () => deriveSplitPda,
  distribute: () => distribute,
  ewmaTermsOk: () => ewmaTermsOk,
  feeParts: () => feeParts,
  initLauncher: () => initLauncher,
  isOurBufferPool: () => isOurBufferPool,
  isOurMarket: () => isOurMarket,
  launchMarket: () => launchMarket,
  markAgeLimit: () => markAgeLimit,
  markBandOk: () => markBandOk,
  markHeadroomOk: () => markHeadroomOk,
  markLive: () => markLive,
  markResolved: () => markResolved,
  marketIdentity: () => marketIdentity,
  oracleLegKeys: () => oracleLegKeys,
  oracleSpotChecked: () => oracleSpotChecked,
  oracleSpotE6: () => oracleSpotE6,
  parseFeedRegistry: () => parseFeedRegistry,
  parseLauncherCfg: () => parseLauncherCfg,
  parseMarketRecord: () => parseMarketRecord,
  pythLegE6: () => pythLegE6,
  pythPriceE6: () => pythPriceE6,
  refreshFeed: () => refreshFeed,
  registerFeed: () => registerFeed,
  registryIndex: () => registryIndex,
  relayHoldDt: () => relayHoldDt,
  retireFeed: () => retireFeed,
  trackingOk: () => trackingOk,
  unverify: () => unverify,
  unverifyAgeLimit: () => unverifyAgeLimit,
  unverifyMark: () => unverifyMark,
  unverifyMarkDeviation: () => unverifyMarkDeviation
});
import { PublicKey, TransactionInstruction } from "@solana/web3.js";
var i64 = (b, o) => new DataView(b.buffer, b.byteOffset, b.byteLength).getBigInt64(o, true);
var w = (pubkey, isSigner = false) => ({ pubkey, isSigner, isWritable: true });
var r = (pubkey, isSigner = false) => ({ pubkey, isSigner, isWritable: false });
var LAUNCHER_CFG_SIZE = 544;
var FEED_REGISTRY_SIZE = 11328;
var REG_MAX = 64;
var FEED_TYPE = { pyth: 1, chainlink: 2, switchboard: 3 };
var MARKET_RECORD_SIZE = 272;
var LAUNCHER_VERSION = 11;
var MARKET_SIZE = 424;
var PYTH_PUSH_PROGRAM = new PublicKey("pythWSnswVUd12oZpeFP8e9CVaEqJg25g1Vtc2biRsT");
var PYTH_RECEIVER = new PublicKey("rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ");
var PYTH_DEVNET_FEEDS = {
  SOL: { feedId: "ef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d", pda: "7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE", bump: 252 },
  BTC: { feedId: "e62df6c8b4a85fe1a67db44dc12de5db330f7ac66b72dc658afedf0f4a415b43", pda: "4cSM2e6rvbGQUFiJbqytoVMi5GgghSMr8LwVrT9VPSPo", bump: 254 },
  ETH: { feedId: "ff61491a931112ddf1bd8147cd1b641375f79f5825126d665480874634fd0ace", pda: "42amVS4KgzR9rA28tkVYqVXjq9Qa8dcZQMbH5EYFX6XC", bump: 255 }
};
var CANON_MARK = { minStaleness: 300n, maxStaleness: 1500n, minMoveBps: 2n, maxMoveBps: 100n, maxFund8hBps: 100n, maxFundStepBps: 5n };
var CANON = {
  maxAgeSecs: 60n,
  maxAgeSlots: 150n,
  maxConfBps: 200n,
  /** v10 (r6 #2) */
  minConfBps: 50n,
  minAlphaBps: 5000n,
  minDevBps: 10n,
  minMultBps: 5000n,
  maxMultBps: 20000n,
  minFundDt: 1n,
  maxFundDt: 600n
};
var BPF_UPGRADEABLE_LOADER = new PublicKey("BPFLoaderUpgradeab1e11111111111111111111111");
var ORACLE_CLASS = { oracleAdapter: 0, feedRelay: 1 };
var SPLIT_SEED = Buffer.from("lspl");
var LERR = {
  progMismatch: 900,
  dexMismatch: 901,
  mintMismatch: 902,
  mktMismatch: 903,
  cfgMismatch: 904,
  badSplitPda: 905,
  feeTooLow: 906,
  badParams: 907,
  badDestination: 908,
  nothingAccrued: 909,
  birthMismatch: 910,
  badBufferAuth: 911,
  badInsuranceAuth: 912,
  badAdapter: 913,
  feedNotAllowed: 914,
  alreadyActive: 915,
  gateMismatch: 918,
  notAuthorized: 919,
  badRelay: 913,
  oracleTerms: 1090,
  feedNotPinned: 1091,
  badVersion: 1092,
  feedNotRegistered: 1094,
  markTerms: 1095,
  badRegistry: 1096,
  stillValid: 1097,
  notPushFeed: 1099,
  markOffFeed: 1130,
  notPinnable: 1131,
  markResolution: 1132,
  mktNotActive: 1133,
  markHeadroom: 1134,
  markStale: 1135,
  badRiskCfg: 1136
};
var CANON_LIVE = {
  maxMarkAge: 150n,
  maxMark: 500000000000n,
  /** v10 r8: Launcher.lean CANON_MAX_MARK_DEV_BPS (bps of the source price) */
  maxMarkDevBps: 200n
};
var MAX_PRICE = 1000000000000n;
function derivePushFeed(pushProg, shard, feedId) {
  const s3 = Buffer.alloc(2);
  s3.writeUInt16LE(shard, 0);
  return PublicKey.findProgramAddressSync([s3, feedId], pushProg);
}
function deriveSplitPda(launcher, record) {
  return PublicKey.findProgramAddressSync([SPLIT_SEED, record.toBuffer()], launcher);
}
function deriveProgramData(lp) {
  return PublicKey.findProgramAddressSync([lp.toBuffer()], BPF_UPGRADEABLE_LOADER)[0];
}
function deriveBufferPool(insuranceModule, market, cooldown, delay) {
  const n = Buffer.alloc(16);
  n.writeBigUInt64LE(cooldown, 0);
  n.writeBigUInt64LE(delay, 8);
  return PublicKey.findProgramAddressSync([Buffer.from("bufp"), market.toBuffer(), n.subarray(0, 8), n.subarray(8, 16)], insuranceModule);
}
var FEE_SPLIT = { protocolBps: 2000n, bufferBps: 1600n, liquidityBps: 4800n };
function initLauncher(lp, a) {
  const d = Buffer.alloc(a.liquidity ? 248 : 240);
  [a.protocolBps, a.bufferBps, a.minTradeFeeBps, a.bufCooldown, a.bufDelay].forEach((v, i) => d.writeBigUInt64LE(v, 8 + 8 * i));
  if (a.feedOwners.length > 3) throw new Error("initLauncher: feedOwners length above 3");
  a.feedOwners.forEach((k, i) => k.toBuffer().copy(d, 48 + 32 * i));
  a.gateCfg?.toBuffer().copy(d, 144);
  a.feedRelay?.toBuffer().copy(d, 176);
  a.pythPushProg?.toBuffer().copy(d, 208);
  if (a.liquidity) d.writeBigUInt64LE(a.liquidity.bps, 240);
  return new TransactionInstruction({
    programId: lp,
    keys: [
      w(a.cfg, true),
      r(a.percolator),
      r(a.dex),
      r(a.protocolOwner),
      r(a.insuranceModule),
      r(a.oracleAdapter),
      r(lp),
      r(deriveProgramData(lp)),
      r(a.authority, true),
      w(a.registry, true),
      ...a.liquidity ? [r(a.liquidity.riskController)] : []
    ],
    data: d
  });
}
function launchMarket(lp, a) {
  const p = a.params, d = Buffer.alloc(176);
  d.writeUInt8(1, 0);
  d.writeUInt8(a.bump, 1);
  d.writeUInt8(a.bufBump, 2);
  d.writeUInt8(a.oracleClass ?? 0, 3);
  d.writeUInt8(a.oracleBump, 4);
  a.oracleCfg.toBuffer().copy(d, 144);
  [p.imBps, p.mmBps, p.liqFeeBps, p.tradeFeeBps, p.maxMoveBps, p.maxOi, p.maxStaleness, p.minMm, p.fundingCfg ?? 0n].forEach((v, i) => d.writeBigUInt64LE(v, 8 + 8 * i));
  (p.insuranceAuth ?? PublicKey.default).toBuffer().copy(d, 80);
  (p.bufferAuth ?? PublicKey.default).toBuffer().copy(d, 112);
  return new TransactionInstruction({
    programId: lp,
    keys: [
      w(a.cfg),
      w(a.record, true),
      r(a.creator, true),
      r(a.percolator),
      w(a.dex),
      w(a.market, true),
      r(a.mint),
      r(a.oracleAuth),
      r(a.splitPda),
      ...a.gate ? [r(a.gate.gateProg), r(a.gate.gateCfg), w(a.gate.permit)] : []
    ],
    data: d
  });
}
var MIN_BUF_COOLDOWN = 150n;
var MIN_BUF_DELAY = 1500n;
var MIN_POOL_SHARES = 20000n;
function distribute(lp, a) {
  return new TransactionInstruction({
    programId: lp,
    keys: [
      r(a.cfg),
      w(a.record),
      r(a.percolator),
      r(a.dex),
      w(a.market),
      r(a.splitPda),
      r(a.mint),
      w(a.dexVault),
      w(a.protocolTok),
      w(a.creatorTok),
      r(a.tokenProgram),
      w(a.bufTok),
      r(a.bufPool),
      ...a.liquidity ? [r(a.liquidity.cfg), ...a.liquidity.portfolio ? [w(a.liquidity.portfolio)] : []] : []
    ],
    data: Buffer.from([2])
  });
}
function feeParts(rec, fees, x) {
  const part = (bps) => fees * bps / 10000n, lb = rec.liquidityBps, buffer = x.buffer ? part(rec.bufferBps) : 0n;
  const protocol = part(rec.protocolBps) + (lb === 0n && !x.buffer ? part(rec.bufferBps) : 0n);
  const liquidity = lb === 0n || !x.pool ? 0n : fees - protocol - buffer - part(10000n - rec.protocolBps - rec.bufferBps - lb);
  return { protocol, buffer, liquidity, creator: fees - protocol - buffer - liquidity };
}
var IM_POOL = { size: 168, magic: 1347636809, kind: 5, percolator: 24, dex: 56, market: 88, mint: 120, marketId: 160 };
function isOurBufferPool(cfg, market, pool) {
  if (!pool || !pool.owner.equals(cfg.insuranceModule) || pool.data.length !== IM_POOL.size) return false;
  const p = pool.data;
  return p.readUInt32LE(0) === IM_POOL.magic && p[IM_POOL.kind] === 1 && pk(p, IM_POOL.market).equals(market.key) && u64(p, IM_POOL.marketId) === u64(market.data, 8) && pk(p, IM_POOL.percolator).equals(cfg.percolator) && pk(p, IM_POOL.dex).equals(cfg.dex) && pk(p, IM_POOL.mint).equals(cfg.quoteMint);
}
var u8 = (v, what) => {
  if (!Number.isInteger(v) || v < 0 || v > 255) throw new Error(`${what} must be 0..255, got ${v}`);
  return v;
};
function activate(lp, a) {
  if (a.legs.length < 1 || a.legs.length > 2) throw new Error("activate: 1 or 2 legs");
  return new TransactionInstruction({
    programId: lp,
    keys: [r(a.cfg), w(a.record), r(a.market), r(a.adapterCfg), r(a.bufPool), r(a.registry), ...a.legs.map((l) => r(l.feed))],
    data: Buffer.from([3, u8(a.legs[0].idx, "activate: idx"), u8(a.legs[1]?.idx ?? 0, "activate: idx")])
  });
}
function registerFeed(lp, a) {
  const d = Buffer.alloc(5);
  d.writeUInt8(5, 0);
  d.writeUInt8(a.feedType, 1);
  d.writeUInt16LE(a.shard ?? 0, 2);
  d.writeUInt8(a.bump ?? 0, 4);
  return new TransactionInstruction({ programId: lp, keys: [r(a.cfg), w(a.registry), r(a.protocolOwner, true), r(a.feed)], data: d });
}
function refreshFeed(lp, a) {
  return new TransactionInstruction({ programId: lp, keys: [r(a.cfg), w(a.registry), r(a.protocolOwner, true), r(a.feed)], data: Buffer.from([8, u8(a.idx, "refreshFeed: idx"), u8(a.bump, "refreshFeed: bump")]) });
}
function retireFeed(lp, a) {
  return new TransactionInstruction({ programId: lp, keys: [r(a.cfg), w(a.registry), r(a.protocolOwner, true)], data: Buffer.from([6, u8(a.idx, "retireFeed: idx")]) });
}
function unverify(lp, a) {
  return new TransactionInstruction({
    programId: lp,
    keys: [r(a.cfg), w(a.record), r(a.oracleCfg), r(a.registry), ...a.legs.map((l) => r(l.feed))],
    data: Buffer.from([7, u8(a.legs[0].idx, "unverify: idx"), u8(a.legs[1]?.idx ?? 0, "unverify: idx")])
  });
}
function unverifyMark(lp, a) {
  return new TransactionInstruction({ programId: lp, keys: [r(a.cfg), w(a.record), r(a.market)], data: Buffer.from([9]) });
}
function unverifyMarkDeviation(lp, a) {
  return new TransactionInstruction({ programId: lp, keys: [r(a.cfg), w(a.record), r(a.market), r(a.oracleCfg), ...a.feeds.map((f) => r(f))], data: Buffer.from([9]) });
}
function oracleLegKeys(oracleClass, oracleCfgData) {
  const legs = [pk(oracleCfgData, 72)];
  if (oracleClass !== 1 && (oracleCfgData[7] & 1) !== 0) legs.push(pk(oracleCfgData, 192));
  return legs;
}
function pythPriceE6(b) {
  if (b.length < 133 || b[40] !== 1) return null;
  const price = i64(b, 73), expo = b.readInt32LE(89);
  if (price <= 0n || expo < -18 || expo > 6) return null;
  const e6 = expo < 0 ? price * 1000000n / 10n ** BigInt(-expo) : price * 1000000n * 10n ** BigInt(expo);
  return e6 <= MAX_PRICE ? e6 : null;
}
function oracleSpotE6(oracleClass, oracleCfgData, feedData) {
  const base = feedData[0] && pythPriceE6(feedData[0]);
  if (!base) return null;
  if (oracleClass === 1 || (oracleCfgData[7] & 1) === 0) return base;
  const q = feedData[1] && pythPriceE6(feedData[1]);
  return q ? base * 1000000n / q : null;
}
function markBandOk(mark, spot) {
  if (mark > MAX_PRICE || spot > MAX_PRICE) return false;
  const d = mark >= spot ? mark - spot : spot - mark;
  return d * 10000n <= CANON_LIVE.maxMarkDevBps * spot;
}
function trackingOk(mark, spot, _maxMoveBps) {
  return markBandOk(mark, spot);
}
var DISC_PYTH_V2 = 0xcdf47e9d6323f122n;
function pythLegE6(f, pin, maxAge, maxConfBps, curTs, curSlot) {
  if (!f.key.equals(pin.key)) return `leg ${f.key.toBase58()} is not the pinned feed ${pin.key.toBase58()}`;
  if (!f.owner.equals(pin.owner)) return `leg ${f.key.toBase58()} owner ${f.owner.toBase58()} is not the pinned owner`;
  const b = f.data;
  if (b.length < 133 || b.readBigUInt64LE(0) !== DISC_PYTH_V2 || b[40] !== 1) return `leg ${f.key.toBase58()} fails the Full PriceUpdateV2 read (data under 133 bytes, discriminator, or verification level not Full)`;
  if (pin.feedId && !b.subarray(41, 73).equals(pin.feedId)) return `leg ${f.key.toBase58()} has another feed id`;
  const price = i64(b, 73), conf = b.readBigUInt64LE(81), expo = b.readInt32LE(89), pub = i64(b, 93), posted = b.readBigUInt64LE(125);
  if (price <= 0n) return `leg ${f.key.toBase58()} price <= 0`;
  const fresh2 = pub >= 0n && curTs >= 0n && (curTs >= pub && curTs - pub <= maxAge || pub > curTs && pub - curTs <= 30n) && posted <= curSlot;
  if (!fresh2) return `leg ${f.key.toBase58()} fails the freshness clause (publishTime ${pub}, now ${curTs}, max age ${maxAge} s, postedSlot ${posted}, slot ${curSlot})`;
  let pE6, cE6;
  if (expo < 0) {
    const n = -expo;
    if (n > 18) return "bad exponent";
    if (n >= 6) {
      const d = 10n ** BigInt(n - 6);
      pE6 = BigInt.asUintN(64, price) / d;
      cE6 = conf / d + (conf % d !== 0n ? 1n : 0n);
    } else {
      const m = 10n ** BigInt(6 - n);
      pE6 = price * m;
      cE6 = conf * m;
    }
  } else {
    if (expo > 6) return "bad exponent";
    const m = 10n ** BigInt(expo + 6);
    pE6 = price * m;
    cE6 = conf * m;
  }
  if (pE6 <= 0n || pE6 > MAX_PRICE) return `leg ${f.key.toBase58()} price ${pE6} outside (0, MAX_PRICE]`;
  if (cE6 > pE6 * maxConfBps / 10000n) return `leg ${f.key.toBase58()} confidence ${cE6} wider than ${maxConfBps} bps of ${pE6}`;
  return pE6;
}
function oracleSpotChecked(oracleClass, cfgData, feeds, curTs, curSlot) {
  if (oracleClass === 1) {
    if (cfgData.length < 216 || cfgData[5] !== FEED_TYPE.pyth) return "relay cfg is under 216 bytes or its source type is not Pyth";
    if (cfgData[7] !== 0) return "relay halt byte is nonzero (FeedRelay CfgOff.halt @7)";
    if (!feeds[0]) return "relay source account not supplied";
    return pythLegE6(feeds[0], { key: pk(cfgData, 72), owner: pk(cfgData, 104), feedId: Buffer.from(cfgData.subarray(136, 168)) }, u64(cfgData, 200), u64(cfgData, 208), curTs, curSlot);
  }
  if (cfgData.length < 432) return "adapter cfg is under 432 bytes";
  const flags = cfgData[7], maxAge = u64(cfgData, 104), maxConf = u64(cfgData, 112);
  if (cfgData[5] !== FEED_TYPE.pyth) return "adapter base leg is not Pyth";
  if (!feeds[0]) return "adapter base feed account not supplied";
  const base = pythLegE6(feeds[0], { key: pk(cfgData, 72), owner: pk(cfgData, 128), feedId: flags & 2 ? Buffer.from(cfgData.subarray(160, 192)) : null }, maxAge, maxConf, curTs, curSlot);
  if (typeof base === "string" || (flags & 1) === 0) return base;
  if (cfgData[6] !== FEED_TYPE.pyth) return "adapter quote leg is not Pyth";
  if (!feeds[1]) return "adapter quote feed account not supplied";
  const q = pythLegE6(feeds[1], { key: pk(cfgData, 192), owner: pk(cfgData, 224), feedId: flags & 4 ? Buffer.from(cfgData.subarray(256, 288)) : null }, maxAge, maxConf, curTs, curSlot);
  if (typeof q === "string") return q;
  const r8 = base * 1000000n / q;
  return r8 > 0n && r8 <= MAX_PRICE ? r8 : `ratio ${r8} outside (0, MAX_PRICE]`;
}
function markResolved(mark, maxMoveBps) {
  return mark * (maxMoveBps >> 1n) / 10000n >= 1n;
}
function markHeadroomOk(mark, maxMoveBps) {
  return mark * (maxMoveBps >> 1n) / 10000n >= 2n;
}
function markAgeLimit(oracleClass, maxStaleness) {
  return oracleClass === 1 ? maxStaleness - (maxStaleness >> 4n) : CANON_LIVE.maxMarkAge;
}
function relayHoldDt(maxStaleness) {
  const w8 = maxStaleness >> 3n < 1n ? 1n : maxStaleness >> 3n;
  return maxStaleness > w8 ? maxStaleness - w8 : 0n;
}
var CANON_GRACE_SLOTS = 316n;
function unverifyAgeLimit(oracleClass, maxStaleness) {
  const g = (oracleClass === 1 ? relayHoldDt(maxStaleness) : 0n) + CANON_GRACE_SLOTS, m = markAgeLimit(oracleClass, maxStaleness);
  return m <= g ? g : m;
}
function markLive(status, mark, maxMoveBps, curSlot, lastOracleSlot, oracleClass = 0, maxStaleness = 0n) {
  const age = curSlot >= lastOracleSlot ? curSlot - lastOracleSlot : 0n, lim = markAgeLimit(oracleClass, maxStaleness);
  if (status !== 0) return `Core market status ${status} is not ACTIVE`;
  if (age > lim) return `mark age ${age} slots exceeds the markAgeLimit ${lim}`;
  if (mark > CANON_LIVE.maxMark) return `mark ${mark} above CANON_LIVE.maxMark ${CANON_LIVE.maxMark}`;
  if (maxMoveBps > CANON_MARK.maxMoveBps) return `maxMoveBps ${maxMoveBps} above canonical`;
  if (!markHeadroomOk(mark, maxMoveBps)) return "clamp-resolution headroom: Core's halved step is below 2";
  return null;
}
function ewmaTermsOk(alpha, maxDev, maxMoveBps) {
  return alpha === 0n || alpha >= CANON.minAlphaBps && alpha <= 10000n && (maxDev === 0n || maxDev >= CANON.minDevBps && maxDev <= 10000n && alpha * maxDev >= maxMoveBps * 10000n);
}
function parseFeedRegistry(b) {
  if (b.length !== FEED_REGISTRY_SIZE || b.readUInt32LE(0) !== 1380338768) throw new Error("not a FeedRegistry");
  const count = Number(b.readBigUInt64LE(8)), entries = [];
  if (64 + 176 * count > b.length) throw new Error(`not a FeedRegistry: it counts ${count} feeds, more than fit`);
  for (let i = 0; i < count; i++) {
    const o = 64 + 176 * i;
    entries.push({
      idx: i,
      feed: pk(b, o),
      owner: pk(b, o + 32),
      feedId: Buffer.from(b.subarray(o + 64, o + 96)),
      ctl1: pk(b, o + 96),
      ctl2: Buffer.from(b.subarray(o + 128, o + 160)),
      feedType: b[o + 160],
      status: b[o + 161],
      shard: b.readUInt16LE(o + 162),
      regSlot: b.readBigUInt64LE(o + 168)
    });
  }
  return { version: b[4], count, cfg: pk(b, 16), entries };
}
function registryIndex(b, feed) {
  const e = parseFeedRegistry(b).entries.find((x) => x.feed.equals(feed));
  return e ? e.idx : -1;
}
var u64 = (b, o) => b.readBigUInt64LE(o);
var pk = (b, o) => new PublicKey(b.subarray(o, o + 32));
function parseLauncherCfg(b) {
  if (b.length !== LAUNCHER_CFG_SIZE || b.readUInt32LE(0) !== 1178815568) throw new Error("not a LauncherCfg");
  return {
    version: b[4],
    feedRegistry: pk(b, 472),
    pythPushProg: pk(b, 504),
    percolator: pk(b, 8),
    dex: pk(b, 40),
    quoteMint: pk(b, 72),
    protocolOwner: pk(b, 104),
    insuranceModule: pk(b, 136),
    oracleAdapter: pk(b, 168),
    protocolBps: u64(b, 200),
    bufferBps: u64(b, 208),
    minTradeFeeBps: u64(b, 216),
    bufCooldown: u64(b, 224),
    bufDelay: u64(b, 232),
    marketCount: u64(b, 240),
    feedOwners: [pk(b, 248), pk(b, 280), pk(b, 312)],
    betaGate: pk(b, 344),
    feedRelay: pk(b, 376),
    riskController: pk(b, 408),
    liquidityBps: u64(b, 440)
  };
}
function parseMarketRecord(b) {
  if (b.length !== MARKET_RECORD_SIZE || b.readUInt32LE(0) !== 1380797520) throw new Error("not a MarketRecord");
  return {
    splitBump: b[4],
    verified: b[5],
    oracleClass: b[6],
    oracleBump: b[7],
    cfg: pk(b, 8),
    market: pk(b, 40),
    creator: pk(b, 72),
    marketId: u64(b, 104),
    protocolBps: u64(b, 112),
    cumProtocol: u64(b, 120),
    cumCreator: u64(b, 128),
    distributions: u64(b, 136),
    launchSlot: u64(b, 144),
    tradeFeeBps: u64(b, 152),
    bufferBps: u64(b, 160),
    cumBuffer: u64(b, 168),
    adapterCfg: pk(b, 176),
    liquidityBps: u64(b, 208),
    cumLiquidity: u64(b, 216)
  };
}
function isOurMarket(a) {
  const no = (why2, launchedByUs = false, verified2 = false) => ({ ours: false, launchedByUs, verified: verified2, listable: false, why: why2 });
  if (!a.recordOwner.equals(a.launcherId)) return no("record not owned by our launcher program");
  if (a.recordData.length !== MARKET_RECORD_SIZE) return no("not a MarketRecord");
  let rec;
  try {
    rec = parseMarketRecord(a.recordData);
  } catch {
    return no("not a MarketRecord");
  }
  if (!a.canonicalCfgs.some((c) => c.equals(rec.cfg))) return no("cfg is not a canonical launcher cfg");
  if (!rec.market.equals(a.market)) return no("record is for another market");
  const verified = rec.verified === 1 || rec.verified === 2;
  if (!verified) return no("record.verified is not 1 or 2", true, false);
  if (!a.registryData || !a.oracleCfgData) return no("registry or oracle cfg not supplied: leg liveness not checked", true, true);
  let reg;
  try {
    reg = parseFeedRegistry(a.registryData);
  } catch {
    return no("not a FeedRegistry", true, true);
  }
  if (!reg.cfg.equals(rec.cfg)) return no("registry belongs to another cfg", true, true);
  const o = a.oracleCfgData, legs = [];
  if (rec.oracleClass === 1) legs.push(pk(o, 72));
  else {
    legs.push(pk(o, 72));
    if ((o[7] & 1) !== 0) legs.push(pk(o, 192));
  }
  for (const leg of legs) {
    const e = reg.entries.find((x) => x.feed.equals(leg));
    if (!e || e.status !== 1 || e.feedType !== FEED_TYPE.pyth) return no(`leg ${leg.toBase58()} is not a live Pyth entry of the registry`, true, true);
  }
  if (!a.marketData) return no("market data not supplied: mark state not checked", true, true);
  const m = a.marketData;
  if (m.length < MKT.size || m.readUInt32LE(0) !== MKT_MAGIC) return no(`market data is shorter than ${MKT.size} bytes or lacks the MKTP magic`, true, true);
  const idWhy = marketIdentity(rec, m, a.marketOwner, a.cfgData);
  if (idWhy) return no(idWhy, true, true);
  if (a.curSlot === void 0) return no("current slot not supplied: mark age not checked", true, true);
  const why = markLive(m[4], u64(m, MKT.markPrice), u64(m, MKT.maxMoveBps), a.curSlot, u64(m, MKT.lastOracleSlot), rec.oracleClass, u64(m, MKT.maxStaleness));
  if (why) return no(why, true, true);
  if (!a.feedAccounts || a.curTs === void 0) return no("live feed accounts (key, owner, data) or curTs not supplied: distance to the source not checked", true, true);
  const spot = oracleSpotChecked(rec.oracleClass, a.oracleCfgData, a.feedAccounts, a.curTs, a.curSlot);
  if (typeof spot === "string") return no(`oracle price not obtained (${spot}): distance to the source not checked`, true, true);
  const mark = u64(m, MKT.markPrice);
  if (!markBandOk(mark, spot)) return no(`mark ${mark} and source price ${spot} fail markBandOk`, true, true);
  return { ours: true, launchedByUs: true, verified: true, listable: true };
}
var MKT = { size: MARKET_SIZE, maxMoveBps: 240, maxStaleness: 264, markPrice: 280, lastOracleSlot: 288 };
function marketIdentity(rec, m, marketOwner, cfgData) {
  if (!marketOwner || !cfgData) return "identity not checked: market owner or launcher cfg not supplied";
  let cfg;
  try {
    cfg = parseLauncherCfg(cfgData);
  } catch {
    return "identity not checked: the supplied launcher cfg does not parse";
  }
  if (!marketOwner.equals(cfg.percolator)) return "identity mismatch: the market account owner differs from cfg.percolator";
  if (m.length !== MKT.size || m.readUInt32LE(0) !== MKT_MAGIC) return "identity mismatch: the market account size or magic differs from a Core market";
  if (!pk(m, 16).equals(cfg.dex)) return "identity mismatch: the market is on another dex";
  if (u64(m, 8) !== rec.marketId) return `identity mismatch: the market marketId ${u64(m, 8)} differs from the recorded ${rec.marketId}`;
  const relay = rec.oracleClass === 1;
  const prog = relay ? cfg.feedRelay : cfg.oracleAdapter;
  let want = null;
  try {
    want = PublicKey.createProgramAddressSync([Buffer.from(relay ? "frly" : "orac"), rec.adapterCfg.toBuffer(), Buffer.from([rec.oracleBump])], prog);
  } catch {
    want = null;
  }
  if (!want || !pk(m, 48).equals(want)) return `identity mismatch: the market oracleAuth is not PDA[tag, record.adapterCfg, oracleBump ${rec.oracleBump}] of the class program, or that PDA does not exist`;
  return null;
}
var MKT_MAGIC = 1347701581;

// percolator-lean/companions/client/feedrelay.ts
var feedrelay_exports = {};
__export(feedrelay_exports, {
  DEFAULT_MIN_FUND_DT: () => DEFAULT_MIN_FUND_DT,
  EVT_CRANK: () => EVT_CRANK,
  EVT_HOLD: () => EVT_HOLD,
  EVT_WAIT: () => EVT_WAIT,
  FEED_SIZE: () => FEED_SIZE,
  FUND_CARRY_DEN: () => FUND_CARRY_DEN,
  FUND_DEN_K: () => FUND_DEN_K,
  HOLD_DIST_BPS: () => HOLD_DIST_BPS,
  HOLD_TOL_SLOTS: () => HOLD_TOL_SLOTS,
  HOLD_UNITS: () => HOLD_UNITS,
  K_SCALE: () => K_SCALE,
  MIN_MOVE_BPS: () => MIN_MOVE_BPS,
  OERR: () => OERR,
  RELAY_CFG_SIZE: () => RELAY_CFG_SIZE,
  RELAY_SEED: () => RELAY_SEED,
  RELAY_VERSION: () => RELAY_VERSION,
  RERR: () => RERR,
  ROOT_MAX: () => ROOT_MAX,
  ROOT_RENT: () => ROOT_RENT,
  ROOT_SEED: () => ROOT_SEED,
  ROOT_SIZE: () => ROOT_SIZE,
  SOURCE_CHAINLINK: () => SOURCE_CHAINLINK,
  SOURCE_PUSH: () => SOURCE_PUSH,
  SOURCE_PYTH_V2: () => SOURCE_PYTH_V2,
  SOURCE_SWITCHBOARD: () => SOURCE_SWITCHBOARD,
  USER_MARKET: () => USER_MARKET,
  coreFundCapUnits: () => coreFundCapUnits,
  crank: () => crank,
  crankLanded: () => crankLanded,
  derivePushFeed: () => derivePushFeed2,
  deriveRelayPda: () => deriveRelayPda,
  deriveRelayRoot: () => deriveRelayRoot,
  ewmaBlend: () => ewmaBlend,
  ewmaLagAtoms: () => ewmaLagAtoms,
  farTrack: () => farTrack,
  fundingGapSlots: () => fundingGapSlots,
  fundingHeartbeatLandings: () => fundingHeartbeatLandings,
  fundingRegime: () => fundingRegime,
  fundingTrackingPriority: () => fundingTrackingPriority,
  fundingTrendLimitBps: () => fundingTrendLimitBps,
  holdAllowed: () => holdAllowed,
  holdDistAtoms: () => holdDistAtoms,
  holdNotActive: () => holdNotActive,
  holdSlots: () => holdSlots,
  holdWindowSlots: () => holdWindowSlots,
  initRelay: () => initRelay,
  initRoot: () => initRoot,
  initRootIxs: () => initRootIxs,
  maxAllowedAt: () => maxAllowedAt,
  maxMinFundDt: () => maxMinFundDt,
  minFundDtOk: () => minFundDtOk,
  paceRoom: () => paceRoom,
  parseFeed: () => parseFeed,
  parseRelayCfg: () => parseRelayCfg,
  parseRelayRoot: () => parseRelayRoot,
  pricePlan: () => pricePlan,
  programDataOf: () => programDataOf,
  push: () => push,
  registerSource: () => registerSource,
  relayAcceptsType: () => relayAcceptsType,
  reserveOf: () => reserveOf,
  retireSource: () => retireSource,
  setControl: () => setControl,
  setHalt: () => setHalt,
  setPush: () => setPush,
  smoothSource: () => smoothSource,
  stepBps: () => stepBps,
  unitsCeil: () => unitsCeil,
  userMaxOi: () => userMaxOi,
  userTermsOk: () => userTermsOk
});
import { PublicKey as PublicKey3, TransactionInstruction as TransactionInstruction2, SystemProgram } from "@solana/web3.js";

// percolator-lean/companions/core2/bytes.ts
import { PublicKey as PublicKey2 } from "@solana/web3.js";
var view = (b) => new DataView(b.buffer, b.byteOffset, b.byteLength);
var u82 = (b, o) => view(b).getUint8(o);
var u16 = (b, o) => view(b).getUint16(o, true);
var u32 = (b, o) => view(b).getUint32(o, true);
var u642 = (b, o) => view(b).getBigUint64(o, true);
var i642 = (b, o) => view(b).getBigInt64(o, true);
var pk2 = (b, o) => new PublicKey2(b.slice(o, o + 32));
var isZero = (b, o, n = 32) => {
  if (o < 0 || o + n > b.length) throw new RangeError(`bytes ${o}..${o + n} of ${b.length}`);
  return b.subarray(o, o + n).every((x) => x === 0);
};
function expectAccount(b, magic, size2, what) {
  if (b.length !== size2) throw new Error(`${what}: account has ${b.length} bytes, expected ${size2}`);
  if (u32(b, 0) !== magic) throw new Error(`${what}: wrong account marker 0x${u32(b, 0).toString(16)}`);
}
function pack(...fields) {
  const parts = fields.map((f) => {
    if ("u8" in f) {
      if (!Number.isInteger(f.u8) || f.u8 < 0 || f.u8 > 255) throw new RangeError(`not a byte: ${f.u8}`);
      return Uint8Array.of(f.u8);
    }
    if ("u16" in f) {
      if (!Number.isInteger(f.u16) || f.u16 < 0 || f.u16 > 65535) throw new RangeError(`not a u16: ${f.u16}`);
      const a = new Uint8Array(2);
      view(a).setUint16(0, f.u16, true);
      return a;
    }
    if ("u64" in f) {
      if (typeof f.u64 !== "bigint" || f.u64 < 0n || f.u64 >= 1n << 64n) throw new RangeError(`not a u64: ${String(f.u64)}`);
      const a = new Uint8Array(8);
      view(a).setBigUint64(0, f.u64, true);
      return a;
    }
    if ("key" in f) return f.key ? f.key.toBytes() : new Uint8Array(32);
    if ("bytes" in f) return f.bytes;
    return new Uint8Array(f.zero);
  });
  const out = Buffer.alloc(parts.reduce((n, p) => n + p.length, 0));
  let at2 = 0;
  for (const p of parts) {
    out.set(p, at2);
    at2 += p.length;
  }
  return out;
}

// percolator-lean/companions/client/feedrelay.ts
var w2 = (pubkey, isSigner = false) => ({ pubkey, isSigner, isWritable: true });
var r2 = (pubkey, isSigner = false) => ({ pubkey, isSigner, isWritable: false });
var le16 = (v) => [{ u8: v % 256 }, { u8: Math.floor(v / 256) }];
var RELAY_CFG_SIZE = 352;
var RELAY_VERSION = 3;
var MIN_MOVE_BPS = 2n;
var DEFAULT_MIN_FUND_DT = 10n;
var maxMinFundDt = (maxStaleness) => maxStaleness / 2n;
var K_SCALE = 10000n;
var FUND_DEN_K = 7200000n;
var minFundDtOk = (minFundDt, maxStaleness) => minFundDt >= 1n && minFundDt <= maxStaleness / 2n;
var holdWindowSlots = (maxStaleness) => {
  const w8 = maxStaleness / 8n < 1n ? 1n : maxStaleness / 8n;
  return maxStaleness > w8 ? maxStaleness - w8 : 0n;
};
var HOLD_TOL_SLOTS = 300n;
var holdSlots = (maxStaleness) => {
  const w8 = maxStaleness / 8n < 1n ? 1n : maxStaleness / 8n, h = maxStaleness / 2n, t = h < HOLD_TOL_SLOTS ? h : HOLD_TOL_SLOTS, w9 = w8 < t ? t : w8;
  return maxStaleness > w9 ? maxStaleness - w9 : 0n;
};
var coreFundCapUnits = (oldP, maxFundE6, dt) => oldP * maxFundE6 * (dt < 720000n ? dt : 720000n) / FUND_DEN_K;
var fundingGapSlots = (oldP, maxFundE6) => {
  const d = oldP * maxFundE6;
  return d === 0n ? 0n : (FUND_CARRY_DEN + d - 1n) / d;
};
var stepBps = (maxMoveBps, dt) => dt === 1n && maxMoveBps > 1n ? maxMoveBps >> 1n : maxMoveBps;
var maxAllowedAt = (oldP, maxMoveBps, dt) => oldP * stepBps(maxMoveBps, dt) / 10000n;
var HOLD_UNITS = 256n;
var HOLD_DIST_BPS = 5n;
var holdDistAtoms = (oldP) => (oldP * HOLD_DIST_BPS + 9999n) / 10000n;
var holdAllowed = (oldP, dist) => dist < holdDistAtoms(oldP);
var farTrack = (oldP, dist, maxAllowed, maxFull, halved, trackLim) => {
  const h = holdDistAtoms(oldP);
  return halved && trackLim && 2n * maxAllowed < maxFull && maxAllowed < h && h + maxFull < dist;
};
var unitsCeil = (k) => (k + K_SCALE - 1n) / K_SCALE;
var reserveOf = (pCap, owedWhole, maxAllowed) => {
  const r8 = pCap < owedWhole ? pCap : owedWhole, h = maxAllowed / 2n;
  return r8 < h ? r8 : h;
};
function pricePlan(oldP, dist, maxAllowed, pCap, owedWhole, halved, maxFull) {
  const holdCap = (oldP * HOLD_DIST_BPS + 9999n) / 10000n, half = maxAllowed / 2n, lc = holdCap < half ? holdCap : half;
  const r0 = reserveOf(unitsCeil(pCap), unitsCeil(owedWhole), maxAllowed), reserve = dist > maxAllowed + lc ? 0n : r0 < maxAllowed + lc - dist ? r0 : maxAllowed + lc - dist;
  const room = maxAllowed > reserve ? maxAllowed - reserve : 0n, thr = halved ? room : holdCap < room ? holdCap : room;
  const far = maxFull !== void 0 && farTrack(oldP, dist, maxAllowed, maxFull, halved, dist >= thr);
  return { reserve, room, lagBudget: lc, holdThreshold: thr, trackLim: dist >= thr, step: dist < room ? dist : room, near: halved && maxAllowed === 0n || dist < holdCap || far };
}
function fundingRegime(oldP, maxFundE6, maxStaleness) {
  const g = fundingGapSlots(oldP, maxFundE6);
  if (g === 1n) return "pays";
  if (coreFundCapUnits(oldP, maxFundE6, holdSlots(maxStaleness)) > 0n) return "held";
  return coreFundCapUnits(oldP, maxFundE6, maxStaleness) > 0n ? "residual" : "unfundable";
}
var fundingTrendLimitBps = (maxMoveBps, g) => g === 0n ? 0 : Number(maxMoveBps) / Number(g);
var fundingTrackingPriority = (oldP, maxFundE6, maxMoveBps) => {
  const g = fundingGapSlots(oldP, maxFundE6);
  return g > 1n && fundingTrendLimitBps(maxMoveBps, g) < 1;
};
var fundingHeartbeatLandings = (slots, maxStaleness) => {
  const h = holdSlots(maxStaleness);
  return h === 0n ? 0n : slots / h;
};
var FUND_CARRY_DEN = FUND_DEN_K;
var FEED_SIZE = 32;
var RELAY_SEED = Buffer.from("frly");
var SOURCE_PYTH_V2 = 1;
var SOURCE_CHAINLINK = 2;
var SOURCE_SWITCHBOARD = 3;
var SOURCE_PUSH = 4;
var USER_MARKET = {
  maxMoveBps: 90n,
  minImBps: 2000n,
  minMmBps: 1000n,
  minStaleness: 1500n,
  maxStaleness: 9000n,
  maxFund8hBps: 100n,
  relay: { sourceType: SOURCE_PUSH, mode: 1, maxSourceAge: 150n, maxConfBps: 200n, ewmaAlphaBps: 0n, ewmaMaxDevBps: 0n }
};
var userTermsOk = (t) => t.maxMoveBps === USER_MARKET.maxMoveBps && t.imBps >= USER_MARKET.minImBps && t.mmBps >= USER_MARKET.minMmBps && t.maxStaleness >= USER_MARKET.minStaleness && t.maxStaleness <= USER_MARKET.maxStaleness && (t.fundingCfg >> 32n & 0xffffn) <= USER_MARKET.maxFund8hBps;
var userMaxOi = (capUsd, limPrice) => limPrice === 0n ? 0n : capUsd * 1000000n / limPrice;
var relayAcceptsType = (t) => t === SOURCE_PYTH_V2;
var ROOT_SEED = Buffer.from("frrt");
var ROOT_SIZE = 10048;
var ROOT_MAX = 55;
var ROOT_RENT = 70824960n;
var deriveRelayRoot = (relayProgram) => PublicKey3.findProgramAddressSync([ROOT_SEED], relayProgram);
var BPF_UPGRADEABLE = new PublicKey3("BPFLoaderUpgradeab1e11111111111111111111111");
var programDataOf = (prog) => PublicKey3.findProgramAddressSync([prog.toBuffer()], BPF_UPGRADEABLE)[0];
function derivePushFeed2(pushProg, shard, feedId) {
  const sh = pack(...le16(shard));
  return PublicKey3.findProgramAddressSync([sh, feedId], pushProg);
}
var RERR = {
  progMismatch: 960,
  halted: 961,
  notGuardian: 962,
  badParams: 963,
  sourceMismatch: 964,
  wideConf: 965,
  feedMismatch: 966,
  badPda: 967,
  cfgMismatch: 968,
  marketMismatch: 969,
  wrongMode: 970,
  tooSoon: 971,
  notActive: 972,
  badSource: 973,
  // fix round 3 (source identity)
  notRegistrar: 974,
  badRoot: 975,
  notRegistered: 976,
  sourceRetired: 977,
  sourceDrift: 978,
  notPushFeed: 979,
  notUpgradeAuth: 980,
  // fix round 4 (Chainlink / Switchboard cannot be pinned: Pyth push feeds only, like launcher v8)
  notPinnable: 981,
  /** user markets (source type 4) */
  userTerms: 982,
  oiCap: 983
};
var OERR = { feedStale: 300, feedWideConf: 301, feedMismatch: 302, badFeedFormat: 304, badFeedId: 305 };
function deriveRelayPda(relayProgram, cfg) {
  return PublicKey3.findProgramAddressSync([RELAY_SEED, cfg.toBuffer()], relayProgram);
}
function initRelay(rp, a) {
  const p = a.params;
  if (p.feedId && p.feedId.length !== 32) throw new Error("feedId must be 32 bytes");
  const bump = p.pdaBump ?? (p.mode === 1 ? deriveRelayPda(rp, a.cfg)[1] : 0);
  const d = pack(
    { u8: 0 },
    { u8: p.sourceType },
    { u8: p.mode },
    { u8: bump },
    { zero: 4 },
    { u64: p.maxSourceAge },
    { u64: p.maxConfBps },
    { bytes: p.feedId ?? new Uint8Array(32) },
    { u64: p.ewmaAlphaBps ?? 0n },
    { u64: p.ewmaMaxDevBps ?? 0n },
    { u64: p.multBps ?? 0n },
    { u64: p.minFundDt ?? DEFAULT_MIN_FUND_DT },
    { u8: p.rootIdx ?? 0 },
    { zero: 7 }
  );
  return new TransactionInstruction2({
    programId: rp,
    keys: [w2(a.cfg, true), r2(a.percolator), r2(a.source), r2(a.guardian), p.mode === 0 ? w2(a.feedOrMarket, true) : r2(a.feedOrMarket), r2(a.root ?? deriveRelayRoot(rp)[0])],
    data: d
  });
}
function push(rp, a) {
  return new TransactionInstruction2({ programId: rp, keys: [w2(a.cfg), w2(a.feed), r2(a.source), r2(a.root ?? deriveRelayRoot(rp)[0])], data: Buffer.from([1]) });
}
function setHalt(rp, a) {
  return new TransactionInstruction2({ programId: rp, keys: [w2(a.cfg), r2(a.guardian, true)], data: Buffer.from([2, a.halt ? 1 : 0]) });
}
function crank(rp, a) {
  return new TransactionInstruction2({
    programId: rp,
    keys: [w2(a.cfg), w2(a.market), r2(a.source), r2(a.relayPda), r2(a.percolator), r2(a.root ?? deriveRelayRoot(rp)[0]), ...a.pool ? [r2(a.pool.cfg), r2(a.pool.lpPortfolio)] : []],
    data: Buffer.from([3])
  });
}
function initRoot(rp, a) {
  const d = Buffer.alloc(168);
  d.writeUInt8(4, 0);
  a.registrar.toBuffer().copy(d, 8);
  (a.pythPushProg ?? PublicKey3.default).toBuffer().copy(d, 40);
  (a.ownerPyth ?? PublicKey3.default).toBuffer().copy(d, 72);
  (a.ownerChainlink ?? PublicKey3.default).toBuffer().copy(d, 104);
  (a.ownerSwitchboard ?? PublicKey3.default).toBuffer().copy(d, 136);
  return new TransactionInstruction2({ programId: rp, keys: [w2(a.root ?? deriveRelayRoot(rp)[0]), w2(a.authority, true), r2(SystemProgram.programId), r2(rp), r2(a.programData ?? programDataOf(rp))], data: d });
}
function initRootIxs(rp, a, rootLamports = 0n) {
  const ix = initRoot(rp, a), missing = ROOT_RENT - rootLamports;
  return [...missing > 0n ? [SystemProgram.transfer({ fromPubkey: a.authority, toPubkey: a.root ?? deriveRelayRoot(rp)[0], lamports: Number(missing) })] : [], ix, ix];
}
function registerSource(rp, a) {
  const d = pack({ u8: 5 }, { u8: a.sourceType }, ...le16(a.shard ?? 0), { u8: a.bump ?? 0 });
  return new TransactionInstruction2({ programId: rp, keys: [w2(a.root ?? deriveRelayRoot(rp)[0]), r2(a.registrar, true), r2(a.source)], data: d });
}
function retireSource(rp, a) {
  return new TransactionInstruction2({ programId: rp, keys: [w2(a.root ?? deriveRelayRoot(rp)[0]), r2(a.registrar, true)], data: pack({ u8: 6 }, { u8: a.idx }) });
}
function setPush(rp, a) {
  const d = pack({ u8: 7 }, { zero: 7 }, { key: a.pushProg }, { key: a.pushSet });
  return new TransactionInstruction2({ programId: rp, keys: [w2(a.root ?? deriveRelayRoot(rp)[0]), r2(a.registrar, true)], data: d });
}
function setControl(rp, a) {
  return new TransactionInstruction2({ programId: rp, keys: [w2(a.root ?? deriveRelayRoot(rp)[0]), r2(a.registrar, true)], data: pack({ u8: 8 }, { zero: 7 }, { key: a.control }) });
}
function parseRelayRoot(b) {
  if (b.length !== ROOT_SIZE || b.readUInt32LE(0) !== 1414681158) throw new Error("not a relay root");
  const count = Number(b.readBigUInt64LE(8));
  if (count > ROOT_MAX) throw new Error(`relay root count ${count} out of range (at most ${ROOT_MAX})`);
  const entries = Array.from({ length: count }, (_, i) => {
    const e = 192 + i * 176;
    return {
      feedAccount: pk3(b, e),
      feedOwner: pk3(b, e + 32),
      feedId: b.subarray(e + 64, e + 96),
      ctl1: b.subarray(e + 96, e + 128),
      ctl2: b.subarray(e + 128, e + 160),
      feedType: b[e + 160],
      status: b[e + 161],
      shard: b.readUInt16LE(e + 162),
      regSlot: b.readBigUInt64LE(e + 168)
    };
  });
  return {
    version: b[4],
    bump: b[5],
    count,
    registrar: pk3(b, 16),
    pythPushProg: pk3(b, 48),
    ownerPyth: pk3(b, 80),
    ownerChainlink: pk3(b, 112),
    ownerSwitchboard: pk3(b, 144),
    /** the same bytes, as they are used */
    pushProg: pk3(b, 112),
    pushSet: pk3(b, 144),
    /** our RiskController (`setControl`) */
    control: pk3(b, 9872),
    entries
  };
}
var u643 = (b, o) => b.readBigUInt64LE(o);
var pk3 = (b, o) => new PublicKey3(b.subarray(o, o + 32));
var EVT_CRANK = 123n;
var EVT_HOLD = 127n;
var holdNotActive = (log) => log.length >= 5 && log[0] === EVT_HOLD && log[1] === 0n;
var EVT_WAIT = 129n;
var crankLanded = (before, after) => after.crankCount > before.crankCount;
function ewmaBlend(prev, spot, alphaBps) {
  if (prev === 0n || alphaBps === 0n || alphaBps >= 10000n) return spot;
  const d = spot > prev ? spot - prev : prev - spot, st = (d * alphaBps + 9999n) / 10000n, m = st < d ? st : d;
  return spot > prev ? prev + m : prev - m;
}
function smoothSource(prev, raw, alphaBps, maxDevBps) {
  if (alphaBps === 0n) return raw;
  let c = raw;
  if (maxDevBps > 0n && prev > 0n) {
    const md = (prev * maxDevBps + 9999n) / 10000n;
    if (raw > prev) c = raw - prev > md ? prev + md : raw;
    else c = prev - raw > md ? prev > md ? prev - md : 1n : raw;
  }
  return ewmaBlend(prev, c, alphaBps);
}
var ewmaLagAtoms = (alphaBps, v) => alphaBps === 0n || alphaBps >= 10000n ? 0n : ((10000n - alphaBps) * v + alphaBps - 1n) / alphaBps;
function parseRelayCfg(b) {
  if (b.length !== RELAY_CFG_SIZE || b.readUInt32LE(0) !== 1498174022) throw new Error("not a RelayCfg");
  return {
    version: b[4],
    sourceType: b[5],
    mode: b[6],
    halt: b[7],
    percolator: pk3(b, 8),
    /** mode 0: the feed that it writes; mode 1: the market's dex, zero in a relay from before that */
    feed: pk3(b, 40),
    sourceAccount: pk3(b, 72),
    sourceOwner: pk3(b, 104),
    sourceFeedId: b.subarray(136, 168),
    guardian: pk3(b, 168),
    maxSourceAge: u643(b, 200),
    maxConfBps: u643(b, 208),
    lastPushSlot: u643(b, 216),
    pushCount: u643(b, 224),
    market: pk3(b, 232),
    marketId: u643(b, 264),
    pdaBump: b[272],
    ewmaAlphaBps: u643(b, 280),
    ewmaMaxDevBps: u643(b, 288),
    ewmaPrice: u643(b, 296),
    multBps: u643(b, 304),
    minFundDt: u643(b, 312),
    crankCount: u643(b, 320),
    /** running total, K units (1/10,000 price unit) */
    cumFundK: u643(b, 328),
    /** mode 1: the carry numerator over `FUND_CARRY_DEN` (fix round 2) and its direction (`carrySign`). */
    fundCarry: u643(b, 336),
    carrySign: b[344],
    /** v2: the source's relay-root entry */
    rootIdx: b[346],
    /** `SOURCE_PUSH`: the slot of the crank that paid last, what was left then, and which agreement it was (`paceRoom`) */
    paceSlot: u643(b, 216),
    paceLeft: u643(b, 224),
    paceAgg: b.readUInt32LE(276),
    /** fix round 7: low 32 bits of (slot + 1) of the slot whose crank last blended the EWMA (0 = none) */
    ewmaTag: b.readUInt32LE(348)
  };
}
var paceRoom = (c, mark, feed, now) => {
  const d = Number(BigInt.asUintN(32, feed.aggCount)) !== c.paceAgg && now > c.paceSlot ? now - c.paceSlot : 0n, got = c.paceLeft + mark * (d < 25n ? d : 25n), most = mark * 25n + 1500n;
  return (got < most ? got : most) / 1500n;
};
function parseFeed(b) {
  if (b.length !== FEED_SIZE || b.readUInt32LE(0) !== 1145390406) throw new Error("not a FEED");
  return { price: u643(b, 8), conf: u643(b, 16), publishSlot: u643(b, 24) };
}

// percolator-lean/companions/client/pushfeed.ts
var pushfeed_exports = {};
__export(pushfeed_exports, {
  BATCH_MAX: () => BATCH_MAX,
  BPF_UPGRADEABLE: () => BPF_UPGRADEABLE2,
  CANON: () => CANON2,
  DEFAULT_PARAMS: () => DEFAULT_PARAMS,
  FEED_SIZE: () => FEED_SIZE2,
  KEYS_MAX: () => KEYS_MAX,
  KIND: () => KIND,
  LIMIT: () => LIMIT,
  MAX_PRICE: () => MAX_PRICE2,
  PFERR: () => PFERR,
  ROOT_SEED: () => ROOT_SEED2,
  ROOT_SIZE: () => ROOT_SIZE2,
  SET_SIZE: () => SET_SIZE,
  SKIP: () => SKIP,
  aggregate: () => aggregate,
  applyFeed: () => applyFeed,
  applySet: () => applySet,
  cancelFeed: () => cancelFeed,
  cancelSet: () => cancelSet,
  countsPost: () => countsPost,
  deriveRoot: () => deriveRoot,
  initFeed: () => initFeed,
  initRoot: () => initRoot2,
  initSet: () => initSet,
  limitPrice: () => limitPrice,
  lowerCap: () => lowerCap,
  lowerMedian: () => lowerMedian,
  paramsCanon: () => paramsCanon,
  parseFeed: () => parseFeed2,
  parseRoot: () => parseRoot,
  parseSet: () => parseSet,
  policyTagOf: () => policyTagOf,
  post: () => post,
  programDataOf: () => programDataOf2,
  proposeAddKey: () => proposeAddKey,
  proposeCloseFeed: () => proposeCloseFeed,
  proposeSetParams: () => proposeSetParams,
  proposeSetPolicy: () => proposeSetPolicy,
  removeKey: () => removeKey,
  revertTighten: () => revertTighten,
  setPause: () => setPause,
  setPausers: () => setPausers,
  tighten: () => tighten,
  within: () => within
});
import { PublicKey as PublicKey4, TransactionInstruction as TransactionInstruction3, SystemProgram as SystemProgram2 } from "@solana/web3.js";
var w3 = (pubkey, isSigner = false) => ({ pubkey, isSigner, isWritable: true });
var r3 = (pubkey, isSigner = false) => ({ pubkey, isSigner, isWritable: false });
var ROOT_SIZE2 = 192;
var SET_SIZE = 640;
var FEED_SIZE2 = 576;
var KEYS_MAX = 8;
var BATCH_MAX = 28;
var MAX_PRICE2 = 1000000000000n;
var ROOT_SEED2 = Buffer.from("pfrt");
var BPF_UPGRADEABLE2 = new PublicKey4("BPFLoaderUpgradeab1e11111111111111111111111");
var CANON2 = {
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
var PFERR = {
  badRoot: 1300,
  badSet: 1301,
  badFeed: 1302,
  setMismatch: 1303,
  notAdmin: 1304,
  notGuardian: 1305,
  notPusher: 1306,
  badParams: 1307,
  badKeys: 1308,
  pendingBusy: 1309,
  noPending: 1310,
  tooEarly: 1311,
  expired: 1312,
  notTighter: 1313,
  notPauser: 1314,
  alreadyInit: 1315,
  notUpgradeAuth: 1316,
  badBatch: 1317,
  badRecipient: 1318
};
var SKIP = { price: 1, conf: 2, future: 3, old: 4, replay: 5, sameSlot: 6, policy: 7 };
var KIND = { addKey: 1, setParams: 2, setPolicy: 3, closeFeed: 4 };
var deriveRoot = (prog) => PublicKey4.findProgramAddressSync([ROOT_SEED2], prog);
var programDataOf2 = (prog) => PublicKey4.findProgramAddressSync([prog.toBuffer()], BPF_UPGRADEABLE2)[0];
var DEFAULT_PARAMS = { k: 2n, maxAgeSlots: 75n, maxAgeSecs: 30n, maxFutureSecs: 10n, bandBps: 50n, confCapBps: 50n };
var u644 = (b, off, v) => b.writeBigUInt64LE(v, off);
var u83 = (b, off, v) => b.writeUInt8(v, off);
var hash = (h) => {
  if (h.length !== 32) throw new Error(`a policy hash has 32 bytes, got ${h.length}`);
  return h;
};
function writeParams(b, off, p) {
  u644(b, off, p.k);
  u644(b, off + 8, p.maxAgeSlots);
  u644(b, off + 16, p.maxAgeSecs);
  u644(b, off + 24, p.maxFutureSecs);
  u644(b, off + 32, p.bandBps);
  u644(b, off + 40, p.confCapBps);
}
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
var paramsCanon = (p) => p.k >= CANON2.kMin && p.k <= BigInt(KEYS_MAX) && p.maxAgeSlots >= CANON2.ageSlots[0] && p.maxAgeSlots <= CANON2.ageSlots[1] && p.maxAgeSecs >= CANON2.ageSecs[0] && p.maxAgeSecs <= CANON2.ageSecs[1] && p.maxFutureSecs <= CANON2.futureSecsMax && p.bandBps >= CANON2.band[0] && p.bandBps <= CANON2.band[1] && p.confCapBps >= CANON2.confCap[0] && p.confCapBps <= CANON2.confCap[1];
function initRoot2(prog, a) {
  const d = Buffer.alloc(152);
  d[0] = 0;
  a.admin.toBuffer().copy(d, 8);
  a.guardian.toBuffer().copy(d, 40);
  a.pauser0.toBuffer().copy(d, 72);
  a.pauser1.toBuffer().copy(d, 104);
  u644(d, 136, a.addDelaySlots);
  const [root] = deriveRoot(prog);
  return new TransactionInstruction3({ programId: prog, data: d, keys: [
    w3(root),
    w3(a.authority, true),
    r3(SystemProgram2.programId),
    r3(prog),
    r3(programDataOf2(prog))
  ] });
}
function initSet(prog, a) {
  if (a.keys.length > KEYS_MAX) throw new RangeError(`initSet: at most ${KEYS_MAX} keys, got ${a.keys.length}`);
  const d = Buffer.alloc(8 + 48 + 32 * a.keys.length);
  d[0] = 1;
  d[1] = a.keys.length;
  writeParams(d, 8, a.params);
  a.keys.forEach((k, i) => k.toBuffer().copy(d, 56 + 32 * i));
  return new TransactionInstruction3({ programId: prog, data: d, keys: [w3(a.set), w3(deriveRoot(prog)[0]), r3(a.admin, true)] });
}
function initFeed(prog, a) {
  const d = Buffer.alloc(48);
  d[0] = 2;
  d.writeInt8(a.unitExp, 1);
  hash(a.policyHash).copy(d, 8, 0, 32);
  u644(d, 40, a.capUsd);
  return new TransactionInstruction3({ programId: prog, data: d, keys: [w3(a.feed), r3(a.set), w3(deriveRoot(prog)[0]), r3(a.admin, true)] });
}
function lowerCap(prog, a) {
  const d = Buffer.alloc(16);
  d[0] = 12;
  u644(d, 8, a.capUsd);
  return new TransactionInstruction3({ programId: prog, data: d, keys: [w3(a.feed), r3(a.set), r3(deriveRoot(prog)[0]), r3(a.signer, true)] });
}
var policyTagOf = (policyHash) => policyHash.readUInt32LE(0);
function post(prog, a) {
  const B = a.entries.length;
  if (B < 1 || B > BATCH_MAX) throw new RangeError(`post: 1 to ${BATCH_MAX} feeds, got ${B}`);
  const d = Buffer.alloc(40 + 32 * B);
  d[0] = 3;
  u83(d, 1, a.keyIdx);
  d[2] = B;
  (a.digest ?? Buffer.alloc(32)).copy(d, 8, 0, 32);
  a.entries.forEach((e, i) => {
    const o = 40 + 32 * i;
    u644(d, o, e.price);
    u644(d, o + 8, e.conf);
    u644(d, o + 16, e.pubTime);
    d.writeUInt32LE(e.policyTag, o + 24);
  });
  return new TransactionInstruction3({ programId: prog, data: d, keys: [r3(a.pusher, true), r3(a.set), ...a.entries.map((e) => w3(e.feed))] });
}
function proposeAddKey(prog, a) {
  const d = Buffer.alloc(56);
  d[0] = 4;
  d[1] = KIND.addKey;
  u83(d, 2, a.idx);
  a.newKey.toBuffer().copy(d, 8);
  return new TransactionInstruction3({ programId: prog, data: d, keys: [w3(a.set), r3(deriveRoot(prog)[0]), r3(a.admin, true)] });
}
function proposeSetParams(prog, a) {
  const d = Buffer.alloc(56);
  d[0] = 4;
  d[1] = KIND.setParams;
  writeParams(d, 8, a.params);
  return new TransactionInstruction3({ programId: prog, data: d, keys: [w3(a.set), r3(deriveRoot(prog)[0]), r3(a.admin, true)] });
}
function proposeSetPolicy(prog, a) {
  const d = Buffer.alloc(48);
  d[0] = 4;
  d[1] = KIND.setPolicy;
  hash(a.policyHash).copy(d, 8, 0, 32);
  u644(d, 40, a.capUsd);
  return new TransactionInstruction3({ programId: prog, data: d, keys: [w3(a.feed), r3(a.set), r3(deriveRoot(prog)[0]), r3(a.admin, true)] });
}
function proposeCloseFeed(prog, a) {
  const d = Buffer.alloc(8);
  d[0] = 4;
  d[1] = KIND.closeFeed;
  return new TransactionInstruction3({ programId: prog, data: d, keys: [w3(a.feed), r3(a.set), r3(deriveRoot(prog)[0]), r3(a.admin, true)] });
}
function applySet(prog, a) {
  return new TransactionInstruction3({ programId: prog, data: Buffer.from([5, 0]), keys: [w3(a.set), r3(deriveRoot(prog)[0])] });
}
function applyFeed(prog, a) {
  return new TransactionInstruction3({ programId: prog, data: Buffer.from([5, 1]), keys: [w3(a.feed), r3(a.set), r3(deriveRoot(prog)[0]), w3(a.recipient)] });
}
function cancelSet(prog, a) {
  return new TransactionInstruction3({ programId: prog, data: Buffer.from([6, 0]), keys: [w3(a.set), r3(deriveRoot(prog)[0]), r3(a.signer, true)] });
}
function cancelFeed(prog, a) {
  return new TransactionInstruction3({ programId: prog, data: Buffer.from([6, 1]), keys: [w3(a.feed), r3(a.set), r3(deriveRoot(prog)[0]), r3(a.signer, true)] });
}
function removeKey(prog, a) {
  const d = Buffer.from([7, 0]);
  u83(d, 1, a.idx);
  return new TransactionInstruction3({ programId: prog, data: d, keys: [w3(a.set), r3(deriveRoot(prog)[0]), r3(a.signer, true)] });
}
function tighten(prog, a) {
  const d = Buffer.alloc(56);
  d[0] = 8;
  writeParams(d, 8, a.params);
  return new TransactionInstruction3({ programId: prog, data: d, keys: [w3(a.set), r3(deriveRoot(prog)[0]), r3(a.admin, true)] });
}
function revertTighten(prog, a) {
  return new TransactionInstruction3({ programId: prog, data: Buffer.from([9]), keys: [w3(a.set), r3(deriveRoot(prog)[0]), r3(a.guardian, true)] });
}
function setPause(prog, a) {
  return new TransactionInstruction3({
    programId: prog,
    data: Buffer.from([10, a.on ? 1 : 0]),
    keys: [w3(deriveRoot(prog)[0]), r3(a.signer, true), ...a.feeds.map((f) => w3(f))]
  });
}
function setPausers(prog, a) {
  const d = Buffer.alloc(72);
  d[0] = 11;
  a.pauser0.toBuffer().copy(d, 8);
  a.pauser1.toBuffer().copy(d, 40);
  return new TransactionInstruction3({ programId: prog, data: d, keys: [w3(deriveRoot(prog)[0]), r3(a.guardian, true)] });
}
var pk4 = (b, off) => new PublicKey4(b.subarray(off, off + 32));
var MARK = { root: 1414678096, set: 1413829456, feed: 844252752, feed2: 1094993488 };
var expect = (ok, what) => {
  if (!ok) throw new Error(`not a PushFeed ${what}`);
};
function parseRoot(b) {
  expect(b.length === ROOT_SIZE2 && b.readUInt32LE(0) === MARK.root, "root");
  return {
    magic: b.readUInt32LE(0),
    version: b[4],
    bump: b[5],
    admin: pk4(b, 8),
    guardian: pk4(b, 40),
    pauser0: pk4(b, 72),
    pauser1: pk4(b, 104),
    armed0: b[136] === 1,
    armed1: b[137] === 1,
    addDelaySlots: b.readBigUInt64LE(144),
    setCount: b.readBigUInt64LE(152),
    feedCount: b.readBigUInt64LE(160)
  };
}
function parseSet(b) {
  expect(b.length === SET_SIZE && b.readUInt32LE(0) === MARK.set, "pusher set");
  const keys = [];
  for (let i = 0; i < KEYS_MAX; i++) {
    const o = 200 + 48 * i;
    keys.push({ key: pk4(b, o), activeFrom: b.readBigUInt64LE(o + 32), gen: b.readUInt32LE(o + 40), live: b[o + 44] === 1 });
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
function parseFeed2(b) {
  expect(b.length === FEED_SIZE2 && b.readUInt32LE(0) === MARK.feed && b.readUInt32LE(32) === MARK.feed2, "feed");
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
    set: pk4(b, 40),
    policyHash: Buffer.from(b.subarray(72, 104)),
    lastAggSlot: b.readBigUInt64LE(104),
    aggCount: b.readBigUInt64LE(112),
    posts,
    pending: { kind: b[440], proposeSlot: b.readBigUInt64LE(448), effectiveSlot: b.readBigUInt64LE(456), policy: Buffer.from(b.subarray(464, 496)), capUsd: b.readBigUInt64LE(496) },
    /** the price that the mark follows (0 = none yet), the slot its limit counts from, the cap */
    limPrice: b.readBigUInt64LE(512),
    limSlot: b.readBigUInt64LE(520),
    capUsd: b.readBigUInt64LE(528),
    /** the clock (unix s) when the pushers last agreed */
    aggTime: b.readBigUInt64LE(536)
  };
}
function countsPost(p, nowSlot, nowTs, k, s3) {
  return k.live && k.activeFrom <= nowSlot && s3.gen === k.gen && s3.postSlot <= nowSlot && nowSlot - s3.postSlot <= p.maxAgeSlots && (nowTs <= s3.pubTime || nowTs - s3.pubTime <= p.maxAgeSecs) && s3.price > 0n && s3.price <= MAX_PRICE2 && s3.conf <= s3.price * p.confCapBps / 10000n;
}
var LIMIT = { bps: 1000n, slots: 150n, div: 1500n, firstMin: 10000n, least: 10n };
function limitPrice(lim, raw, dt) {
  if (raw < LIMIT.least) raw = LIMIT.least;
  if (lim === 0n) return raw >= LIMIT.firstMin ? raw : 0n;
  const room = lim * (dt < LIMIT.slots ? dt : LIMIT.slots) / LIMIT.div;
  return raw >= lim ? raw - lim > room ? lim + room : raw : lim - raw > room ? lim - room : raw;
}
function lowerMedian(xs) {
  const need2 = Math.floor((xs.length - 1) / 2) + 1;
  let best = (1n << 64n) - 1n;
  for (const v of xs) if (xs.filter((x) => x <= v).length >= need2 && v < best) best = v;
  return best;
}
var within = (band, m, x) => (x <= m ? m - x : x - m) * 10000n <= band * m;
function aggregate(p, nowSlot, nowTs, keys, posts, prevSlot) {
  const F = posts.filter((s3, i) => countsPost(p, nowSlot, nowTs, keys[i], s3));
  if (p.k === 0n || BigInt(F.length) < p.k) return null;
  const m = lowerMedian(F.map((s3) => s3.price));
  const A = F.filter((s3) => within(p.bandBps, m, s3.price));
  if (BigInt(A.length) < p.k) return null;
  const minS = A.map((s3) => s3.postSlot).sort((a, b) => a < b ? 1 : a > b ? -1 : 0)[Number(p.k) - 1];
  return { price: m, conf: lowerMedian(A.map((s3) => s3.conf)), publishSlot: minS < prevSlot ? prevSlot : minS };
}

// percolator-lean/companions/client/risk.ts
var risk_exports = {};
__export(risk_exports, {
  CFG_SEED: () => CFG_SEED,
  EVT_FILL: () => EVT_FILL,
  EVT_ROUTE: () => EVT_ROUTE,
  FEED_AGE: () => FEED_AGE,
  GAP_MAX_BPS: () => GAP_MAX_BPS,
  MAX_OTHERS: () => MAX_OTHERS,
  MREC: () => MREC,
  NCAP_MAX: () => NCAP_MAX,
  NO_LIMIT: () => NO_LIMIT,
  NSCALE: () => NSCALE,
  PAD_DEFAULT: () => PAD_DEFAULT,
  PAD_MAX: () => PAD_MAX,
  PAD_MIN: () => PAD_MIN,
  PYTH_AGE_SECS: () => PYTH_AGE_SECS,
  RC_CFG_ORDERS: () => RC_CFG_ORDERS,
  RC_CFG_SIZE: () => RC_CFG_SIZE,
  RC_CFG_VERSION: () => RC_CFG_VERSION,
  RC_SEED: () => RC_SEED,
  REC_RENT: () => REC_RENT,
  REC_SEED: () => REC_SEED,
  REC_SIZE: () => REC_SIZE,
  REFUSAL_TEXT: () => REFUSAL_TEXT,
  RERR: () => RERR2,
  U64_MAX: () => U64_MAX,
  USER_MOVE_BPS: () => USER_MOVE_BPS,
  adlDust: () => adlDust,
  assertCfgBound: () => assertCfgBound,
  baseImr: () => baseImr,
  closeCap: () => closeCap,
  crank: () => crank2,
  deriveClosedDex: () => deriveClosedDex,
  deriveRcPda: () => deriveRcPda,
  deriveRiskCfg: () => deriveRiskCfg,
  deriveTakerRec: () => deriveTakerRec,
  dexIsClosed: () => dexIsClosed,
  dynImr: () => dynImr,
  effCeil: () => effCeil,
  feedCheck: () => feedCheck,
  freshEq: () => freshEq,
  freshState: () => freshState,
  gapBps: () => gapBps,
  initRec: () => initRec,
  initRisk: () => initRisk,
  isRecord: () => isRecord,
  isUserMarket: () => isUserMarket,
  lpModel: () => lpModel,
  lpWithdraw: () => lpWithdraw,
  lpWithdrawLocked: () => lpWithdrawLocked,
  makeDexIxs: () => makeDexIxs,
  marginReq: () => marginReq,
  nCap: () => nCap,
  openRefusal: () => openRefusal,
  otherMarkets: () => otherMarkets,
  parseRiskCfg: () => parseRiskCfg,
  parseTakerRec: () => parseTakerRec,
  parseTicket: () => parseTicket,
  pickCanonicalCfg: () => pickCanonicalCfg,
  prepareCfg: () => prepareCfg,
  prepareCfgIxs: () => prepareCfgIxs,
  recordFirst: () => recordFirst,
  report: () => report,
  scaleU: () => scaleU,
  setDials: () => setDials,
  settledEq: () => settledEq,
  stressReq: () => stressReq,
  syncRec: () => syncRec,
  tieOk: () => tieOk,
  tierOf: () => tierOf,
  trade: () => trade,
  utilFee: () => utilFee,
  wGateOk: () => wGateOk,
  wLive: () => wLive,
  wOf: () => wOf
});
import { PublicKey as PublicKey5, TransactionInstruction as TransactionInstruction4, SystemProgram as SystemProgram3 } from "@solana/web3.js";
var w4 = (pubkey, isSigner = false) => ({ pubkey, isSigner, isWritable: true });
var r4 = (pubkey, isSigner = false) => ({ pubkey, isSigner, isWritable: false });
var u645 = (b, o, v) => b.writeBigUInt64LE(v, o);
var RC_CFG_SIZE = 472;
var RC_CFG_VERSION = 7;
var RC_CFG_ORDERS = 8;
var RC_SEED = Buffer.from("plrc");
var REC_SEED = Buffer.from("plrt");
var CFG_SEED = Buffer.from("plrk");
var REC_SIZE = 80;
var MAX_OTHERS = 8;
var U64_MAX = (1n << 64n) - 1n;
var EVT_FILL = 152;
var EVT_ROUTE = 161;
var PAD_MAX = 5000n;
var PAD_MIN = 2000n;
var PAD_DEFAULT = 2000n;
var RERR2 = {
  progMismatch: 1020,
  bindMismatch: 1021,
  badPda: 1022,
  badParams: 1023,
  capacityFull: 1024,
  leverage: 1025,
  tooYoung: 1026,
  limitPrice: 1027,
  unauthorized: 1028,
  oiLock: 1029,
  birthMismatch: 1030,
  lpCapacity: 1031,
  recMismatch: 1032,
  lpLock: 1035,
  /** FeedCheck: not this market's relay account and price account */
  feedProof: 1033,
  /** no opening now: the price is catching up (mark further from the source than the pool's spread, at most 0.3 %), the source is old, unsure or halted, there is no FeedCheck in this slot, or (user market) open interest over the cap; a covered close still works */
  feedGate: 1034,
  /** v8h (option B): LpWithdraw or a SetDials σ lowering while holder records are open (rcLong + rcShort > 0) on an ACTIVE market. docs/risk-spec-2.11.md "The LP lock while records are open" */
  recordsOpen: 1036,
  /** InitRisk (op 0) payer does not control the market's immutable rewardRecipient (directly, or through a Launcher MarketRecord that names it creator) */
  notAuthority: 1039
};
var MREC = { size: 272, magic: 1380797520, splitBump: 4, market: 40, creator: 72, splitSeed: Buffer.from("lspl") };
function deriveRiskCfg(program, market, creator) {
  return PublicKey5.findProgramAddressSync([CFG_SEED, market.toBuffer(), creator.toBuffer()], program);
}
function deriveRcPda(program, cfg) {
  return PublicKey5.findProgramAddressSync([RC_SEED, cfg.toBuffer()], program);
}
function deriveTakerRec(program, cfg, takerPortfolio) {
  return PublicKey5.findProgramAddressSync([REC_SEED, cfg.toBuffer(), takerPortfolio.toBuffer()], program);
}
function prepareCfg(program, a) {
  return new TransactionInstruction4({ programId: program, data: Buffer.from([8]), keys: [w4(deriveRiskCfg(program, a.market, a.creator)[0]), r4(a.market), r4(a.creator), r4(SystemProgram3.programId)] });
}
var deriveClosedDex = (program, percolator, mint) => PublicKey5.findProgramAddressSync([Buffer.from("pldx"), percolator.toBuffer(), mint.toBuffer()], program)[0];
var dexIsClosed = (dexData) => dexData[7] !== 0;
function makeDexIxs(program, a) {
  const dex = deriveClosedDex(program, a.percolator, a.mint), vault = PublicKey5.findProgramAddressSync([Buffer.from("dvlt"), dex.toBuffer()], a.percolator)[0];
  const step = () => new TransactionInstruction4({ programId: program, data: Buffer.from([26]), keys: [w4(dex), w4(a.payer, true), r4(a.percolator), r4(a.mint), w4(vault), r4(a.tokenProgram), r4(SystemProgram3.programId)] });
  return [SystemProgram3.transfer({ fromPubkey: a.payer, toPubkey: dex, lamports: a.lamports }), step(), step(), step()];
}
function prepareCfgIxs(program, a) {
  const step = prepareCfg(program, a);
  return [SystemProgram3.transfer({ fromPubkey: a.payer, toPubkey: step.keys[0].pubkey, lamports: a.lamports }), step, step];
}
function initRisk(program, a) {
  const d = Buffer.alloc(232);
  const x = a.dials;
  d.writeUInt8(0, 0);
  d.writeUInt8(a.bump, 1);
  d.writeUInt8(x.venueMode, 2);
  d.writeUInt8(x.attMaxTier, 3);
  u645(d, 8, x.lambdaBps);
  u645(d, 16, x.kinkBps);
  u645(d, 24, x.utilMaxBps);
  u645(d, 32, x.spreadBps);
  u645(d, 40, x.lLaunch);
  u645(d, 48, x.thr[0]);
  u645(d, 56, x.thr[1]);
  u645(d, 64, x.thr[2]);
  u645(d, 72, x.lev[0]);
  u645(d, 80, x.lev[1]);
  u645(d, 88, x.lev[2]);
  u645(d, 96, x.epochSlots);
  u645(d, 104, x.minAgeSlots);
  u645(d, 112, x.reportTtl);
  u645(d, 120, x.nFloorAtoms);
  x.riskAuth.toBuffer().copy(d, 128);
  x.lpAuth.toBuffer().copy(d, 160);
  x.riskKey.toBuffer().copy(d, 192);
  u645(d, 224, x.padBps ?? 0n);
  return new TransactionInstruction4({
    programId: program,
    data: d,
    keys: [
      w4(a.cfg),
      r4(a.payer, true),
      r4(a.percolator),
      r4(a.dex),
      r4(a.market),
      w4(a.lpPortfolio, true),
      r4(a.rcPda),
      ...a.launcherRecord ? [r4(a.launcherRecord)] : []
    ]
  });
}
function otherMarkets(market, marketId, held) {
  const o = held.filter((h) => !h.market.equals(market)).sort((a, b) => a.marketId < b.marketId ? -1 : a.marketId > b.marketId ? 1 : 0);
  if (o.length > MAX_OTHERS) throw new RangeError(`trade: ${o.length} other markets, at most ${MAX_OTHERS}`);
  if (o.some((h, i) => h.marketId === marketId || i > 0 && h.marketId === o[i - 1].marketId)) throw new Error("trade: two markets with one number: read the accounts again");
  return { others: o.map((h) => h.market), pos: o.filter((h) => h.marketId < marketId).length };
}
var NO_LIMIT = "none";
var USER_MOVE_BPS = 90n;
var FEED_AGE = 100n;
var PYTH_AGE_SECS = 40n;
var GAP_MAX_BPS = 30n;
function feedCheck(program, a) {
  return new TransactionInstruction4({ programId: program, data: Buffer.from([9]), keys: [w4(a.cfg), r4(a.market), r4(a.relayCfg), r4(a.feed)] });
}
var parseTicket = (lastTarget) => lastTarget >> 27n === 0n ? null : { slot: lastTarget >> 28n, stepped: (lastTarget >> 27n & 1n) === 1n, capUsd: (lastTarget & 0x7ffffffn) * 1000000n };
var isUserMarket = (m) => m.maxMoveBps === USER_MOVE_BPS;
var gapBps = (spreadBps) => spreadBps < GAP_MAX_BPS ? spreadBps : GAP_MAX_BPS;
var REFUSAL_TEXT = {
  far: "The price is catching up. New positions open again when it has arrived: seconds, after a big jump minutes. This does not stop you from closing.",
  old: "No fresh price right now. You can close, not open.",
  "no-price": "No price right now. You can close, not open.",
  halted: "This market is paused for new positions. You can close.",
  cap: "This market is full.",
  ended: "This market is ending. You can close, not open.",
  asleep: "This market's price has not been updated for a while. New positions open again with the next update. This does not stop you from closing."
};
function openRefusal(s3, mark, spreadBps, oi = 0n) {
  if (s3.halted) return "halted";
  if (s3.old) return "old";
  if (s3.price === 0n) return "no-price";
  if ((mark >= s3.price ? mark - s3.price : s3.price - mark) > mark * gapBps(spreadBps) / BPS) return "far";
  return s3.capUsd !== void 0 && (oi * mark + 999999n) / 1000000n > s3.capUsd / 1000000n * 1000000n ? "cap" : null;
}
function limitWord(limitPx, reduceOnly) {
  if (limitPx === NO_LIMIT) return 0n;
  if (limitPx === void 0) {
    if (reduceOnly) return 0n;
    throw new Error("trade: an order that is not reduce-only needs limitPx, the worst price taken (NO_LIMIT to take any price)");
  }
  if (limitPx <= 0n) throw new RangeError(`trade: limitPx must be above 0, got ${limitPx} (NO_LIMIT to take any price)`);
  return limitPx;
}
function trade(program, a) {
  const { others, pos } = otherMarkets(a.market, a.marketId, a.held);
  const flags = a.flags ?? (a.reduceOnly ? 1 : 0);
  const d = Buffer.alloc(24);
  d.writeUInt8(1, 0);
  d.writeUInt8(a.takerBuys ? 1 : 0, 1);
  d.writeUInt8(pos, 2);
  d.writeUInt8(flags, 3);
  u645(d, 8, a.qty);
  u645(d, 16, limitWord(a.limitPx, (flags & 1) !== 0));
  const rec = a.takerRec ?? deriveTakerRec(program, a.cfg, a.takerPortfolio)[0];
  return new TransactionInstruction4({ programId: program, data: d, keys: [
    w4(a.cfg),
    r4(a.percolator),
    r4(a.dex),
    w4(a.market),
    w4(a.lpPortfolio),
    r4(a.rcPda),
    w4(a.takerPortfolio),
    w4(a.takerOwner, true),
    w4(rec),
    r4(SystemProgram3.programId),
    ...others.map((m) => w4(m))
  ] });
}
var cdivN = (a, b) => (a + b - 1n) / b;
var marginReq = (eff, mark, bps) => eff === 0n ? 0n : cdivN(cdivN(eff * mark, 1000000n) * bps, 10000n);
var adlDust = (eff, oi, raw) => raw === 0n || oi >= raw || eff === 0n ? 0n : (eff - 1n) / 2000000n + 1n;
var settledEq = (eq, loss, posPnl) => {
  const net = loss > posPnl ? loss - posPnl : 0n;
  return net >= eq ? 0n : eq - net;
};
function freshState(m, f, market) {
  const eq = f.capital + f.totalLockedMm;
  const l = f.legs.find((x) => x.market.equals(market) && x.sideName !== "flat" && x.rawBasis > 0n);
  if (!l) return { eq, debt: 0n };
  const k = l.sideName === "long" ? m.kLong : m.kShort;
  if (l.entryK <= k) return { eq, debt: 0n };
  const loss = cdivN(l.rawBasis * (l.entryK - k), 1000000n * 10000n);
  const net = loss > l.posPnl ? loss - l.posPnl : 0n;
  return { eq: settledEq(eq, loss, l.posPnl), debt: net > eq ? net - eq : 0n };
}
var freshEq = (m, f, market) => freshState(m, f, market).eq;
var effLeg = (m, f, market) => {
  const l = f.legs.find((x) => x.market.equals(market) && x.sideName !== "flat" && x.rawBasis > 0n);
  if (!l) return { long: false, eff: 0n, raw: 0n };
  const long = l.sideName === "long";
  return { long, raw: l.rawBasis, eff: effCeil(l.rawBasis, long ? m.oiLong : m.oiShort, long ? m.rawBasisLong : m.rawBasisShort) };
};
function stressReq(m, w8, sigma, l = w8) {
  if (w8 === 0n) return 0n;
  const up = cdivN(m.markPrice * sigma, 10000n), pS = m.markPrice + up;
  const notional = cdivN(w8 * pS, 1000000n);
  let imW = cdivN(notional * m.imBps, 10000n) + ((w8 - 1n) / 2000000n + 1n);
  if (imW < m.minMm) imW = m.minMm;
  return imW + cdivN(notional * m.tradeFeeBps, 10000n) + cdivN(l * up, 1000000n);
}
function lpModel(m, c, lp, market) {
  const s3 = effLeg(m, lp, market);
  const aL = effCeil(c.rcLong, m.oiLong, m.rawBasisLong), aS = effCeil(c.rcShort, m.oiShort, m.rawBasisShort);
  const wL = s3.long ? s3.eff + aL : aL >= s3.eff ? aL - s3.eff : 0n, wS = s3.long ? aS >= s3.eff ? aS - s3.eff : 0n : aS + s3.eff;
  const f = freshState(m, lp, market), W = wL > wS ? wL : wS, lL = wL + aL, lS = wS + aS, L = lL > lS ? lL : lS;
  const req = stressReq(m, W, c.padBps, L);
  return { long: s3.long, eff: s3.eff, wL, wS, W, L, eq: f.eq, debt: f.debt, req, ok: req <= f.eq, free: lp.capital };
}
function syncRec(program, a) {
  const rec = a.takerRec ?? deriveTakerRec(program, a.cfg, a.takerPortfolio)[0];
  return new TransactionInstruction4({ programId: program, data: Buffer.from([6]), keys: [w4(a.cfg), w4(rec), r4(a.takerPortfolio), r4(a.market)] });
}
function initRec(program, a) {
  const rec = a.takerRec ?? deriveTakerRec(program, a.cfg, a.takerPortfolio)[0];
  return new TransactionInstruction4({ programId: program, data: Buffer.from([7]), keys: [r4(a.cfg), w4(a.payer, true), r4(a.takerPortfolio), w4(rec), r4(SystemProgram3.programId)] });
}
var REC_RENT = 1447680n;
function recordFirst(program, a, rec) {
  if (!rec || rec.owner.equals(program) || BigInt(rec.lamports) === 0n) return [];
  const missing = REC_RENT - BigInt(rec.lamports), make3 = initRec(program, a);
  return [...missing > 0n ? [SystemProgram3.transfer({ fromPubkey: a.payer, toPubkey: deriveTakerRec(program, a.cfg, a.takerPortfolio)[0], lamports: missing })] : [], make3, make3];
}
var isRecord = (program, rec) => !!rec && rec.owner.equals(program);
function parseTakerRec(b) {
  if (b.length !== REC_SIZE || b.readUInt32LE(0) !== 1414679632) throw new Error("not a TakerRec");
  return { bump: b.readUInt8(4), isLong: b.readUInt8(5) === 1, version: b.readUInt8(6), mag: b.readBigUInt64LE(8), cfg: new PublicKey5(b.subarray(16, 48)), portfolio: new PublicKey5(b.subarray(48, 80)) };
}
function crank2(program, a) {
  return new TransactionInstruction4({ programId: program, data: Buffer.from([2]), keys: [w4(a.cfg), r4(a.market), r4(a.lpPortfolio)] });
}
function report(program, a) {
  const d = Buffer.alloc(32);
  d.writeUInt8(3, 0);
  u645(d, 8, a.lCapX100);
  u645(d, 16, a.nMultBps);
  u645(d, 24, a.attestedDepth);
  return new TransactionInstruction4({ programId: program, data: d, keys: [w4(a.cfg), r4(a.riskKey, true)] });
}
function setDials(program, a) {
  const d = Buffer.alloc(a.padBps !== void 0 ? 88 : 80);
  d.writeUInt8(4, 0);
  if (a.padBps !== void 0) u645(d, 80, a.padBps);
  u645(d, 8, a.lambdaBps);
  u645(d, 16, a.kinkBps);
  u645(d, 24, a.utilMaxBps);
  u645(d, 32, a.thr[0]);
  u645(d, 40, a.thr[1]);
  u645(d, 48, a.thr[2]);
  u645(d, 56, a.lev[0]);
  u645(d, 64, a.lev[1]);
  u645(d, 72, a.lev[2]);
  return new TransactionInstruction4({ programId: program, data: d, keys: [
    w4(a.cfg),
    r4(a.riskAuth, true),
    r4(a.market),
    ...a.lpPortfolio ? [r4(a.lpPortfolio)] : []
  ] });
}
function lpWithdraw(program, a) {
  const d = Buffer.alloc(16);
  d.writeUInt8(5, 0);
  u645(d, 8, a.amount);
  return new TransactionInstruction4({ programId: program, data: d, keys: [
    r4(a.cfg),
    r4(a.percolator),
    r4(a.dex),
    w4(a.lpPortfolio),
    r4(a.rcPda),
    r4(a.lpAuth, true),
    w4(a.destTok),
    r4(a.mint),
    w4(a.vault),
    r4(a.tokenProgram),
    r4(a.market)
  ] });
}
function lpWithdrawLocked(rcfg, mktStatus) {
  const c = parseRiskCfg(rcfg);
  return (c.rcLong !== 0n || c.rcShort !== 0n) && mktStatus === 0;
}
function parseRiskCfg(b) {
  if (b.length !== RC_CFG_SIZE || b.readUInt32LE(0) !== 1129466960 || b.readUInt8(7) !== RC_CFG_VERSION && b.readUInt8(7) !== RC_CFG_ORDERS) throw new Error("not a RiskCfg of this version");
  const pk5 = (o) => new PublicKey5(b.subarray(o, o + 32));
  const q = (o) => b.readBigUInt64LE(o);
  return {
    bump: b.readUInt8(4),
    venueMode: b.readUInt8(5),
    attMaxTier: b.readUInt8(6),
    version: b.readUInt8(7),
    percolator: pk5(8),
    dex: pk5(40),
    market: pk5(72),
    lpPortfolio: pk5(104),
    riskAuth: pk5(136),
    lpAuth: pk5(168),
    riskKey: pk5(200),
    marketId: q(232),
    lambdaBps: q(240),
    kinkBps: q(248),
    utilMaxBps: q(256),
    spreadBps: q(264),
    lLaunch: q(272),
    lTier: q(280),
    thr: [q(288), q(296), q(304)],
    lev: [q(312), q(320), q(328)],
    epochSlots: q(336),
    minAgeSlots: q(344),
    t0Slot: q(352),
    ceilX100: q(360),
    ceilSlot: q(368),
    bufferSeen: q(376),
    badDebtSlot: q(384),
    repLCap: q(392),
    repNMult: q(400),
    repDepth: q(408),
    repSlot: q(416),
    reportTtl: q(424),
    nFloorAtoms: q(432),
    rcLong: q(440),
    rcShort: q(448),
    lastTarget: q(456),
    padBps: q(464)
  };
}
var BPS = 10000n;
var cdiv = (a, b) => (a + b - 1n) / b;
var NCAP_MAX = 1000000000000000000n;
var NSCALE = 1000000000000000n;
var nCap = (c, lam, price) => {
  if (price === 0n || lam === 0n) return 0n;
  const l = lam < 100000n ? lam : 100000n;
  const v = c * l * 100n / price;
  return v < NCAP_MAX ? v : NCAP_MAX;
};
function scaleU(users, n) {
  const u = users < n ? users : n;
  if (n <= NSCALE) return [u, n];
  const s3 = n / NSCALE + 1n;
  return [u / s3, n / s3];
}
var effCeil = (rawB, oi, raw) => raw === 0n ? 0n : oi >= raw ? rawB : (rawB * oi + raw - 1n) / raw;
var closeCap = (rawB, oi, raw) => {
  if (raw === 0n || oi === 0n) return 0n;
  if (oi >= raw) return rawB < oi ? rawB : oi;
  const q = rawB * oi / raw;
  return q < oi ? q : oi;
};
var wLive = (m, lpLong, lpEff, rcL, rcS, rawRecords = true) => wOf(lpLong, lpEff, rawRecords ? effCeil(rcL, m.oiLong, m.rawBasisLong) : rcL, rawRecords ? effCeil(rcS, m.oiShort, m.rawBasisShort) : rcS);
var tieOk = (lam, im, fee) => lam <= 100000n && im <= BPS && fee <= BPS && lam * (im + fee) <= 100000000n;
var wOf = (lpLong, m, rcL, rcS) => {
  const s3 = lpLong ? m : -m;
  const x = s3 + rcL, y = rcS - s3;
  return x > y ? x : y;
};
var wGateOk = (wb, wa, n, active, handoff) => wa <= wb || !handoff && active && wa <= n;
function assertCfgBound(c, want) {
  if (!want.dex || !want.market || typeof want.marketId !== "bigint") throw new Error("assertCfgBound: name percolator, dex, market and marketId");
  if (!c.percolator.equals(want.percolator)) throw new Error(`RiskCfg bound to Core ${c.percolator.toBase58()}, expected ${want.percolator.toBase58()}`);
  if (!c.dex.equals(want.dex)) throw new Error(`RiskCfg bound to dex ${c.dex.toBase58()}`);
  if (!c.market.equals(want.market)) throw new Error(`RiskCfg bound to market ${c.market.toBase58()}`);
  if (c.marketId !== want.marketId) throw new Error(`RiskCfg is for market number ${c.marketId}, the market has ${want.marketId}: it was closed and made again`);
}
function pickCanonicalCfg(cands, want) {
  const ok = [];
  for (const c of cands) {
    if (!c.owner.equals(want.rcProgram)) continue;
    let cfg;
    try {
      cfg = parseRiskCfg(c.data);
    } catch {
      continue;
    }
    try {
      assertCfgBound(cfg, want);
    } catch {
      continue;
    }
    ok.push({ key: c.key, cfg });
  }
  if (ok.length === 0) throw new Error(`no RiskCfg owned by the pinned RC ${want.rcProgram.toBase58()} for market ${want.market.toBase58()}`);
  if (ok.length > 1) throw new Error(`ambiguous: ${ok.length} RiskCfgs of the pinned RC for market ${want.market.toBase58()} (${ok.map((x) => x.key.toBase58()).join(", ")})`);
  return ok[0];
}
var baseImr = (engineImr, l) => {
  const x = cdiv(1000000n, l);
  return x < engineImr ? engineImr : x;
};
function dynImr(users0, n0, base, kink) {
  const [users, n] = scaleU(users0, n0);
  const lhs = users * BPS, rhs = kink * n;
  if (lhs <= rhs) return base;
  const v = base + cdiv((BPS - base) * (lhs - rhs), n * (BPS - kink));
  return v < BPS ? v : BPS;
}
function utilFee(users0, n0, kink, max2) {
  if (n0 === 0n || max2 === 0n) return 0n;
  const [users, n] = scaleU(users0, n0);
  const lhs = users * BPS, rhs = kink * n;
  if (lhs <= rhs) return 0n;
  const f = cdiv(max2 * (lhs - rhs), n * (BPS - kink));
  return f < max2 ? f : max2;
}
var tierOf = (d, t) => d === 0n ? 0 : d >= t[2] ? 3 : d >= t[1] ? 2 : d >= t[0] ? 1 : 0;

// percolator-lean/companions/client/orders.ts
var orders_exports = {};
__export(orders_exports, {
  ALL: () => ALL,
  ASK_DELAY: () => ASK_DELAY,
  ASK_LIFE: () => ASK_LIFE,
  FRESH_SLOTS: () => FRESH_SLOTS,
  KEYS: () => KEYS,
  MAX_PRICE: () => MAX_PRICE4,
  MOST_SLOTS: () => MOST_SLOTS,
  OERR: () => OERR2,
  ORDER_GAP: () => ORDER_GAP,
  ORDER_SIZE: () => ORDER_SIZE,
  ORDER_TAG: () => ORDER_TAG,
  PUSH_AGE: () => PUSH_AGE,
  PUSH_DELAY: () => PUSH_DELAY,
  PUSH_LIFE: () => PUSH_LIFE,
  REST_BIT: () => REST_BIT,
  SEAT_MAGIC: () => SEAT_MAGIC,
  SEAT_SEED: () => SEAT_SEED,
  SEAT_SIZE: () => SEAT_SIZE,
  UNDER: () => UNDER,
  askClose: () => askClose,
  cancelResting: () => cancelResting,
  closeLineBps: () => closeLineBps,
  closeSeat: () => closeSeat,
  closeTwo: () => closeTwo,
  closeUnder: () => closeUnder,
  closeWinner: () => closeWinner,
  contractsOf: () => contractsOf,
  deriveSeat: () => deriveSeat,
  dropClose: () => dropClose,
  fastFill: () => fastFill,
  fillEvent: () => fillEvent,
  fresh: () => fresh,
  look: () => look,
  lossBook: () => lossBook,
  markWaits: () => markWaits,
  mayTrade: () => mayTrade,
  needsLook: () => needsLook,
  openSeat: () => openSeat,
  orderIx: () => orderIx,
  orderMessage: () => orderMessage,
  parseOrder: () => parseOrder,
  parseSeat: () => parseSeat,
  prepareSeatIxs: () => prepareSeatIxs,
  restFree: () => restFree,
  restOpen: () => restOpen,
  seatFields: () => seatFields,
  seatRecord: () => seatRecord,
  seatWithdraw: () => seatWithdraw,
  setKey: () => setKey,
  settleClose: () => settleClose,
  sideOver: () => sideOver,
  signOrderIx: () => signOrderIx,
  wishSlot: () => wishSlot
});
import { Ed25519Program, PublicKey as PublicKey8, SYSVAR_INSTRUCTIONS_PUBKEY as SYSVAR_INSTRUCTIONS_PUBKEY2, SystemProgram as SystemProgram5, TransactionInstruction as TransactionInstruction6 } from "@solana/web3.js";

// percolator-lean/companions/core2/ix.ts
import { SystemProgram as SystemProgram4, TransactionInstruction as TransactionInstruction5, SYSVAR_INSTRUCTIONS_PUBKEY } from "@solana/web3.js";
import { TOKEN_PROGRAM_ID } from "@solana/spl-token";

// percolator-lean/companions/core2/constants.ts
var POS_SCALE = 1000000n;
var ADL_ONE = 1000000000n;
var ADL_MIN = 1000000n;
var K_SCALE2 = 10000n;
var BPS_DEN = 10000n;
var K_ZERO = 1n << 62n;
var PREM_ZERO = 1n << 62n;
var MAX_PRICE3 = 1000000000000n;
var MAX_OI = 10000000000000n;
var MAX_MKT_NOTIONAL = 100000000000000000n;
var MAX_RAW = 10000000000000000n;
var MAX_STALENESS = 1512000n;
var MAX_LEGS = 8;
var MAX_PASSED_MARKETS = 2 * MAX_LEGS;
var SLOTS_PER_8H = 72000n;
var FUND_DEN_K2 = 7200000n;
var MAX_FUND_8H_BPS = 1000n;
var MAX_PREM_WEIGHT_E6 = 250000n;
var U64_MAX2 = (1n << 64n) - 1n;
var STATUS = { ACTIVE: 0, WINDDOWN: 1, RESOLVED: 2, TOMBSTONED: 3 };
var STATUS_NAMES = ["Active", "WindDown", "Resolved", "Tombstoned"];
var SIDE = { FLAT: 0, LONG: 1, SHORT: 2 };
var SIDE_NAMES = ["flat", "long", "short"];
var MAGIC = {
  DEX: 1480934480,
  MARKET: 1347701581,
  PORTFOLIO: 1330398800,
  CLOSED: 1145389380,
  MRET: 1413829197,
  ADAPTER: 1346650447,
  FEED: 1145390406,
  INS_POOL: 1347636809,
  INS_RECEIPT: 1381191241
};
var IX = {
  InitDex: 0,
  CreateMarket: 2,
  UpdateOracle: 4,
  InitPortfolio: 5,
  DepositCollateral: 6,
  WithdrawCollateral: 7,
  DepositInsurance: 8,
  WithdrawInsurance: 9,
  RefreshPortfolio: 10,
  Trade: 11,
  Liquidate: 12,
  ClearDeadLeg: 13,
  StartWindDown: 14,
  Takeover: 15,
  ResolveMarket: 16,
  ClaimResolved: 17,
  CloseAccount: 19,
  ClaimReward: 21,
  SetPortfolioMatcher: 22,
  TradeWithMatcher: 23,
  DepositBuffer: 24,
  WithdrawBuffer: 25,
  CloseMarket: 26
};
var DEX_SIZE = 80;
var MARKET_SIZE2 = 424;
var PORTFOLIO_HEADER_SIZE = 136;
var LEG_SIZE = 96;
var PORTFOLIO_SIZE = PORTFOLIO_HEADER_SIZE + MAX_LEGS * LEG_SIZE;
var ADAPTER_CFG_SIZE = 472;
var FEED_SIZE3 = 32;
var INS_POOL_SIZE = 168;
var MODULE_INS_RECEIPT_SIZE = 128;
var PROPAMM_CTX_SIZE = 272;
var MINT_SIZE = 82;
var DexOff = { vaultBump: 4, decimals: 5, allowFreeze: 6, quoteMint: 8, vaultPda: 40, nextMarketId: 72 };
var MktOff = {
  magic: 0,
  status: 4,
  maxFrontBps: 6,
  marketId: 8,
  dex: 16,
  oracleAuth: 48,
  rewardRecipient: 80,
  insuranceAuth: 112,
  bufferAuth: 144,
  rentTo: 176,
  imBps: 208,
  mmBps: 216,
  liqFeeBps: 224,
  tradeFeeBps: 232,
  maxMoveBps: 240,
  maxOi: 248,
  minMm: 256,
  maxStaleness: 264,
  fundingCfg: 272,
  markPrice: 280,
  lastOracleSlot: 288,
  premiumEwma: 296,
  kLong: 304,
  kShort: 312,
  oiLong: 320,
  oiShort: 328,
  rawBasisLong: 336,
  rawBasisShort: 344,
  activeLegs: 352,
  realizedPool: 360,
  insurance: 368,
  totalPosPnl: 376,
  insFronted: 384,
  buffer: 392,
  rewardAccrued: 400,
  resolvedNum: 408,
  resolvedDen: 416
};
var PflOff = {
  magic: 0,
  dex: 8,
  owner: 40,
  matcherCtx: 72,
  capital: 104,
  totalLockedMm: 112,
  totalMm: 120,
  totalIm: 128,
  headerSize: PORTFOLIO_HEADER_SIZE,
  legStride: LEG_SIZE
};
var LegOff = {
  active: 0,
  side: 1,
  marketId: 8,
  market: 16,
  rawBasis: 48,
  entryK: 56,
  posPnl: 64,
  cachedMm: 72,
  cachedIm: 80,
  lockedMm: 88
};
var AdapterOff = {
  pdaBump: 4,
  feedType: 5,
  quoteFeedType: 6,
  flags: 7,
  percProg: 8,
  market: 40,
  feedAccount: 72,
  maxFeedAge: 104,
  maxConfBps: 112,
  fundingBps: 120,
  feedOwner: 128,
  feedId: 160,
  quoteFeed: 192,
  quoteFeedOwner: 224,
  quoteFeedId: 256,
  ewmaAlphaBps: 288,
  average: 296,
  ewmaMaxDevBps: 304,
  movedAt: 312,
  baseSeen: 320,
  baseLive: 328,
  baseId: 336,
  basePrice: 344,
  baseConf: 352,
  baseTime: 360,
  baseLookedAt: 368,
  quoteSeen: 376,
  quoteLive: 384,
  quoteId: 392,
  quotePrice: 400,
  quoteConf: 408,
  quoteTime: 416,
  quoteLookedAt: 424,
  dex: 432,
  marketId: 464
};
var FEED_TYPE2 = { CUSTOM: 0, PYTH_V2: 1, CHAINLINK: 2, SWITCHBOARD: 3 };
var CORE_RULES = ["rewrite-v1"];
function parseCoreRules(v, where = "coreRules") {
  if (v === "rewrite-v1") return v;
  throw new Error(`${where}: this SDK speaks only "rewrite-v1", got "${String(v ?? "(missing)")}"`);
}

// percolator-lean/companions/core2/pda.ts
import { PublicKey as PublicKey6 } from "@solana/web3.js";
var tag = (s3) => new TextEncoder().encode(s3);
var deriveDexVault = (core, dex) => PublicKey6.findProgramAddressSync([tag("dvlt"), dex.toBytes()], core);
var deriveOracleAuth = (adapterProgram, adapterCfg) => PublicKey6.findProgramAddressSync([tag("orac"), adapterCfg.toBytes()], adapterProgram);
function deriveInsPool(module, market, cooldownSlots, withdrawDelaySlots = 0n, poolKind = 0) {
  return PublicKey6.findProgramAddressSync(
    [tag(poolKind === 1 ? "bufp" : "insp"), market.toBytes(), pack({ u64: cooldownSlots }), pack({ u64: withdrawDelaySlots })],
    module
  );
}

// percolator-lean/companions/core2/ix.ts
var r5 = (pubkey) => ({ pubkey, isSigner: false, isWritable: false });
var w5 = (pubkey) => ({ pubkey, isSigner: false, isWritable: true });
var s = (pubkey) => ({ pubkey, isSigner: true, isWritable: false });
var sw = (pubkey) => ({ pubkey, isSigner: true, isWritable: true });
var make = (programId, keys, ...data) => new TransactionInstruction5({ programId, keys, data: pack(...data) });
var initDex = (core, a) => make(
  core,
  [sw(a.dex), sw(a.payer), r5(a.mint), w5(deriveDexVault(core, a.dex)[0]), r5(TOKEN_PROGRAM_ID), r5(SystemProgram4.programId)],
  { u8: IX.InitDex },
  { u8: a.allowFreeze ? 1 : 0 }
);
var fundingCfg = (capBpsPer8h, premiumDecaySlots = 0n) => {
  if (capBpsPer8h < 0n || capBpsPer8h > MAX_FUND_8H_BPS) throw new RangeError(`fundingCfg: the cap is 0 to ${MAX_FUND_8H_BPS} bps in 8 h, got ${capBpsPer8h}`);
  if (premiumDecaySlots < 0n || premiumDecaySlots > 0xffffn) throw new RangeError(`fundingCfg: the premium decays in 0 to 65535 slots, got ${premiumDecaySlots}`);
  if (capBpsPer8h === 0n && premiumDecaySlots !== 0n) throw new RangeError("fundingCfg: a premium without funding (cap 0) does nothing");
  return premiumDecaySlots << 48n | capBpsPer8h << 32n;
};
var createMarket = (core, a) => {
  const t = a.terms;
  return make(
    core,
    [w5(a.dex), sw(a.market), r5(a.mint), r5(a.oracleAuth)],
    { u8: IX.CreateMarket },
    { u64: t.imBps },
    { u64: t.mmBps },
    { u64: t.liqFeeBps },
    { u64: t.tradeFeeBps },
    { u64: t.maxMoveBps },
    { u64: t.maxOi },
    { u64: t.maxStaleness },
    { u64: t.minMm },
    { u64: t.fundingCfg },
    { u64: t.maxFrontBps },
    { key: t.rewardRecipient },
    { key: t.insuranceAuth },
    { key: t.bufferAuth },
    { key: t.rentTo }
  );
};
var updateOracle = (core, a) => make(core, [w5(a.market), s(a.oracle)], { u8: IX.UpdateOracle }, { u64: a.price }, { u8: a.side ?? 0 }, { u64: a.funding ?? 0n });
var initPortfolio = (core, a) => make(core, [r5(a.dex), sw(a.portfolio), s(a.owner)], { u8: IX.InitPortfolio });
var payIn = (op) => (core, a) => make(core, [r5(a.dex), w5(a.goal), s(a.payer), w5(a.source), r5(a.mint), w5(a.vault), r5(TOKEN_PROGRAM_ID)], { u8: op }, { u64: a.amount });
var depositCollateral = (core, a) => payIn(IX.DepositCollateral)(core, { ...a, goal: a.portfolio, payer: a.depositor, source: a.sourceToken });
var depositInsurance = (core, a) => payIn(IX.DepositInsurance)(core, { ...a, goal: a.market, payer: a.depositor, source: a.sourceToken });
var depositBuffer = (core, a) => payIn(IX.DepositBuffer)(core, { ...a, goal: a.market, payer: a.depositor, source: a.sourceToken });
var withdrawCollateral = (core, a) => make(
  core,
  [r5(a.dex), w5(a.portfolio), s(a.owner), w5(a.destToken), r5(a.mint), w5(a.vault), r5(TOKEN_PROGRAM_ID), ...(a.markets ?? []).map(r5)],
  { u8: IX.WithdrawCollateral },
  { u64: a.amount }
);
var potOut = (op) => (core, a) => make(core, [r5(a.dex), w5(a.market), s(a.auth), w5(a.destToken), r5(a.mint), w5(a.vault), r5(TOKEN_PROGRAM_ID)], { u8: op }, { u64: a.amount });
var withdrawInsurance = potOut(IX.WithdrawInsurance);
var withdrawBuffer = potOut(IX.WithdrawBuffer);
var whole = (op) => (core, a) => make(core, [r5(a.dex), w5(a.portfolio), ...a.markets.map(w5)], { u8: op });
var refreshPortfolio = whole(IX.RefreshPortfolio);
var liquidatePortfolio = whole(IX.Liquidate);
var trade2 = (core, a) => make(
  core,
  [r5(a.dex), w5(a.buyerPortfolio), w5(a.sellerPortfolio), s(a.buyer), s(a.seller), ...a.orders.map((o) => w5(o.market))],
  { u8: IX.Trade },
  ...a.orders.flatMap((o) => [
    { u8: o.buyerOnlyReduces ? 1 : 0 },
    { u8: o.sellerOnlyReduces ? 1 : 0 },
    { u64: o.qty },
    { u64: o.price ?? 0n }
  ])
);
var tradeWithMatcher = (core, a) => make(
  core,
  [r5(a.dex), w5(a.takerPortfolio), s(a.taker), w5(a.makerPortfolio), r5(a.matcherProgram), w5(a.matcherCtx), r5(SYSVAR_INSTRUCTIONS_PUBKEY), ...a.orders.map((o) => w5(o.market))],
  { u8: IX.TradeWithMatcher },
  ...a.orders.flatMap((o) => {
    if (o.qty > 0n && !(o.limit && o.limit > 0n)) throw new RangeError("tradeWithMatcher: a traded market needs a limit price above 0");
    return [{ u8: o.onlyReduce ? 1 : 0 }, { u8: o.buy ? 1 : 0 }, { u64: o.qty }, { u64: o.limit ?? 0n }];
  })
);
var takeover = (core, a) => {
  if (a.contracts <= 0n) throw new RangeError("takeover: contracts must be above 0");
  if (!a.markets.some((m) => m.equals(a.market))) throw new Error("takeover: the market asked for is not in the list");
  if (new Set(a.markets.map((m) => m.toBase58())).size !== a.markets.length) throw new Error("takeover: a market is in the list twice");
  return make(
    core,
    [r5(a.dex), w5(a.loserPortfolio), w5(a.takerPortfolio), s(a.taker), ...a.markets.map(w5)],
    { u8: IX.Takeover },
    ...a.markets.map((m) => ({ u64: m.equals(a.market) ? a.contracts : 0n }))
  );
};
var clearDeadLeg = (core, a) => make(core, [w5(a.market), w5(a.portfolio)], { u8: IX.ClearDeadLeg });
var startWindDown = (core, a) => make(core, [w5(a.market)], { u8: IX.StartWindDown });
var resolveMarket = (core, a) => make(core, [w5(a.market)], { u8: IX.ResolveMarket });
var claimResolved = (core, a) => {
  if (!(a.place >= 0 && a.place < MAX_LEGS)) throw new RangeError(`claimResolved: place ${a.place}`);
  return make(core, [w5(a.market), w5(a.portfolio)], { u8: IX.ClaimResolved }, { u8: a.place });
};
var closeAccount = (core, a) => make(core, [w5(a.portfolio), sw(a.owner)], { u8: IX.CloseAccount });
var closeMarket = (core, a) => make(core, [w5(a.market), w5(a.rentTo)], { u8: IX.CloseMarket });
var claimReward = (core, a) => make(core, [r5(a.dex), w5(a.market), s(a.auth), r5(a.mint), w5(a.vault), w5(a.destToken), r5(TOKEN_PROGRAM_ID)], { u8: IX.ClaimReward }, { u64: a.amount ?? 0n });
var setPortfolioMatcher = (core, a) => make(core, [w5(a.portfolio), s(a.owner), r5(a.matcherCtx ?? SystemProgram4.programId)], { u8: IX.SetPortfolioMatcher });

// percolator-lean/companions/client/orders.ts
var w6 = (pubkey, isSigner = false) => ({ pubkey, isSigner, isWritable: true });
var r6 = (pubkey, isSigner = false) => ({ pubkey, isSigner, isWritable: false });
var words = (...x) => {
  const b = Buffer.alloc(8 * x.length);
  x.forEach((v, i) => b.writeBigUInt64LE(v, 8 * i));
  return b;
};
var head = (op, rest = Buffer.alloc(0)) => {
  const b = Buffer.alloc(8);
  b[0] = op;
  return Buffer.concat([b, rest]);
};
var SEAT_MAGIC = 1414745168;
var SEAT_SIZE = 320;
var KEYS = 4;
var SEAT_SEED = Buffer.from("seat");
var ORDER_SIZE = 96;
var ORDER_TAG = Buffer.from("PLORDER1");
var FRESH_SLOTS = 10n;
var ASK_DELAY = 12n;
var ASK_LIFE = 20n;
var PUSH_DELAY = 15n;
var PUSH_AGE = 60n;
var PUSH_LIFE = 150n;
var ORDER_GAP = 100n;
var OERR2 = { ordersOnly: 1040, badSeat: 1041, busy: 1042, badOrder: 1043, notTrader: 1044, usedUp: 1045, expired: 1046, badQuote: 1047, apart: 1048, worstPrice: 1049, far: 1050, full: 1051, notYet: 1052, notOrders: 1053, notHit: 1054, calm: 1055 };
var deriveSeat = (program, rcfg, wallet) => PublicKey8.findProgramAddressSync([SEAT_SEED, rcfg.toBuffer(), wallet.toBuffer()], program);
var ALL = (1n << 64n) - 1n;
var MAX_PRICE4 = 1000000000000n;
var MOST_SLOTS = 50n;
var REST_BIT = 1n << 63n;
function orderMessage(o) {
  const bad = (why) => {
    throw new RangeError(`order: ${why}`);
  };
  if (o.worst <= 0n) bad("say the worst price");
  if (o.qty <= 0n || o.qty > ALL) bad("quantity");
  if (o.qty === ALL && !o.reduceOnly) bad('"all of it" is for reduce-only orders');
  if (o.madeSlot < 0n || o.lastSlot < o.madeSlot) bad("it ends before it begins");
  if (!o.resting && o.lastSlot - o.madeSlot > MOST_SLOTS) bad("it lives longer than 50 slots: no server takes it");
  const t = o.trigger ?? 0n;
  if (t < 0n || t > MAX_PRICE4) bad("trigger");
  if (o.above && t === 0n) bad("a direction without a trigger");
  if ((o.seq & REST_BIT) !== 0n !== !!o.resting) bad("this number is for the other kind of order");
  return Buffer.concat([ORDER_TAG, o.seat.toBuffer(), words(o.seq, o.qty, o.worst, (o.buys ? 1n : 0n) | (o.reduceOnly ? 2n : 0n) | (o.resting ? 4n : 0n) | (o.above ? 8n : 0n), o.madeSlot, o.lastSlot, t)]);
}
function parseOrder(b) {
  if (b.length !== ORDER_SIZE || !b.subarray(0, 8).equals(ORDER_TAG)) throw new Error("order: not one of ours");
  const u = (i) => b.readBigUInt64LE(i), f = u(64);
  if (f > 15n) throw new Error("order: flags");
  return { seat: new PublicKey8(b.subarray(8, 40)), seq: u(40), qty: u(48), worst: u(56), buys: (f & 1n) === 1n, reduceOnly: (f & 2n) === 2n, madeSlot: u(72), lastSlot: u(80), ...f & 4n ? { resting: true } : {}, ...u(88) ? { trigger: u(88), above: (f & 8n) !== 0n } : {} };
}
var orderIx = (key2, signature, o) => Ed25519Program.createInstructionWithPublicKey({ publicKey: key2.toBytes(), message: orderMessage(o), signature });
var signOrderIx = (key2, o) => Ed25519Program.createInstructionWithPrivateKey({ privateKey: key2.secretKey, message: orderMessage(o) });
function prepareSeatIxs(p, a) {
  const [seat] = deriveSeat(p.program, p.cfg, a.wallet);
  const step = () => new TransactionInstruction6({ programId: p.program, data: Buffer.from([10]), keys: [w6(seat), r6(p.cfg), r6(a.wallet), r6(SystemProgram5.programId)] });
  return [SystemProgram5.transfer({ fromPubkey: a.payer, toPubkey: seat, lamports: a.lamports }), step(), step()];
}
var keyWords = (a) => {
  if (!a.key !== !a.keyEnd) throw new RangeError("`key` and `keyEnd`, its last slot, belong together");
  return Buffer.concat([words(a.keyEnd ?? 0n), (a.key ?? PublicKey8.default).toBuffer()]);
};
var openSeat = (p, a) => new TransactionInstruction6({
  programId: p.program,
  data: head(11, keyWords(a)),
  keys: [w6(deriveSeat(p.program, p.cfg, a.wallet)[0]), r6(p.cfg), r6(a.wallet, true), r6(p.percolator), r6(p.dex), w6(a.portfolio, true)]
});
var seatRecord = (p, a) => initRec(p.program, { cfg: p.cfg, payer: a.payer, takerPortfolio: a.portfolio });
var setKey = (p, a) => {
  const data = head(12, keyWords(a));
  if (!Number.isInteger(a.place) || a.place < 0 || a.place >= KEYS) throw new RangeError("setKey: place");
  data[1] = a.place;
  return new TransactionInstruction6({ programId: p.program, data, keys: [w6(deriveSeat(p.program, p.cfg, a.wallet)[0]), r6(p.cfg), r6(a.wallet, true)] });
};
function seatWithdraw(p, a) {
  if (a.amount <= 0n) throw new RangeError("withdraw: amount");
  return [...a.holds ? [fresh(p, a.portfolio)] : [], new TransactionInstruction6({
    programId: p.program,
    data: head(13, words(a.amount)),
    keys: [r6(p.cfg), w6(deriveSeat(p.program, p.cfg, a.wallet)[0]), r6(a.wallet, true), r6(p.percolator), r6(p.dex), w6(a.portfolio), w6(a.dest), r6(a.mint), w6(a.vault), r6(a.tokenProgram), r6(p.market)]
  })];
}
var fresh = (p, portfolio) => refreshPortfolio(p.percolator, { dex: p.dex, portfolio, markets: [p.market] });
var fillKeys = (p, seat, portfolio) => [w6(p.cfg), r6(p.percolator), r6(p.dex), w6(p.market), w6(p.lpPortfolio), r6(p.rcPda), w6(portfolio), w6(seat), w6(deriveTakerRec(p.program, p.cfg, portfolio)[0])];
function fastFill(p, a) {
  if (a.quotes.length < 2 || a.quotes.length > 3) throw new RangeError("fill: two or three prices");
  a.quotes.forEach((q, i) => {
    if (!Number.isInteger(q.keyIdx) || q.keyIdx < 0 || q.keyIdx > 255 || i > 0 && q.keyIdx <= a.quotes[i - 1].keyIdx) throw new RangeError("fill: keys in rising order");
  });
  const d = Buffer.alloc(48);
  d[0] = 14;
  a.quotes.forEach((q, i) => {
    d[1 + i] = q.keyIdx;
    d.writeBigUInt64LE(q.price, 8 + 8 * i);
  });
  d.writeUInt32LE(a.time, 4);
  d.writeBigUInt64LE(a.capUsd, 32);
  d.writeBigUInt64LE(a.seenSlot, 40);
  return new TransactionInstruction6({ programId: p.program, data: d, keys: [...fillKeys(p, a.seat, a.portfolio), r6(a.relayCfg), r6(a.relayRoot), r6(a.pusherSet), r6(SYSVAR_INSTRUCTIONS_PUBKEY2), r6(a.source), ...a.quotes.map((q) => r6(q.key, true))] });
}
function askClose(p, a) {
  if (a.worst !== void 0 && a.worst <= 0n) throw new RangeError("askClose: a worst price is above 0; leave it out for any price");
  return new TransactionInstruction6({ programId: p.program, data: head(15, words(a.qty, a.worst ?? 0n)), keys: [w6(a.seat), r6(p.cfg), r6(a.signer, true)] });
}
var settleClose = (p, a) => new TransactionInstruction6({ programId: p.program, data: Buffer.from(a.poolPart ? [16, 1] : [16]), keys: [...fillKeys(p, a.seat, a.portfolio), r6(a.relayCfg), r6(a.price)] });
var dropClose = (p, a) => new TransactionInstruction6({ programId: p.program, data: Buffer.from([17]), keys: [w6(a.seat), r6(p.cfg), r6(a.signer, true)] });
var closeWinner = (p, a) => new TransactionInstruction6({ programId: p.program, data: Buffer.from([21]), keys: [w6(p.cfg), r6(p.market), r6(p.lpPortfolio), w6(a.seat), r6(a.portfolio), w6(deriveTakerRec(p.program, p.cfg, a.portfolio)[0])] });
var look = (p) => new TransactionInstruction6({ programId: p.program, data: Buffer.from([21]), keys: [w6(p.cfg), r6(p.market), r6(p.lpPortfolio)] });
var contractsOf = (units, oi, raw) => raw <= oi ? units : units * oi / raw;
var heldThen = (cfg) => {
  const v = Buffer.from(cfg).readBigUInt64LE(416), m = v & (1n << 62n) - 1n;
  return v === 0n ? null : v >> 63n ? m : -m;
};
var size = (v) => v < 0n ? -v : v;
function lossBook(cfg, x) {
  if (parseRiskCfg(Buffer.from(cfg)).version !== RC_CFG_ORDERS || !isUserMarket(x)) return null;
  const q = (o) => Buffer.from(cfg).readBigUInt64LE(o), P = 1000000n, max0 = (v) => v > 0n ? v : 0n, dt = max0(x.slot - q(408));
  const gone = (heldThen(cfg) ?? x.position) * (q(400) - x.mark), fade = x.equity / 10n * (dt < 78840000n ? dt : 78840000n) / 216000n, was = max0(q(392) - fade), all = x.equity + (x.owed ?? 0n);
  const loss = gone > 0n ? was + (gone + P - 1n) / P : max0(was - -gone / P);
  return { loss, room: 2n * max0(x.equity / 10n - loss), closeWinners: loss > all / 5n || (size(x.position) * x.mark + P - 1n) / P > all / 2n };
}
function needsLook(cfg, x) {
  const then = heldThen(cfg);
  return lossBook(cfg, x) !== null && then !== null && size(x.position) < size(then);
}
function markWaits(cfg, x) {
  if (x.position === 0n || !lossBook(cfg, x)?.closeWinners) return null;
  return x.position < 0n ? "up" : "down";
}
var closeLineBps = (x) => x.mmBps + (x.book && x.imBps > x.mmBps ? (x.imBps - x.mmBps) / 4n : 0n);
var closeUnder = (p, a) => {
  if (a.seats.length < 1 || a.seats.length > 8) throw new Error("1 to 8 seats");
  return overSeats(p, 22, a);
};
var overSeats = (p, op, a) => new TransactionInstruction6({ programId: p.program, data: Buffer.from([op]), keys: [
  w6(p.cfg),
  r6(p.percolator),
  r6(p.dex),
  w6(p.market),
  w6(p.lpPortfolio),
  r6(p.rcPda),
  r6(a.relayCfg),
  r6(a.source),
  ...a.seats.flatMap((s3) => [w6(s3.portfolio), w6(s3.seat), w6(deriveTakerRec(p.program, p.cfg, s3.portfolio)[0])])
] });
var closeTwo = (p, a) => overSeats(p, 23, { ...a, seats: [a.long, a.short] });
function sideOver(cfg, x) {
  if (parseRiskCfg(Buffer.from(cfg)).version !== RC_CFG_ORDERS || !isUserMarket(x) || x.markPrice === 0n) return 0n;
  const rec = (o) => Buffer.from(cfg).readBigUInt64LE(o), max0 = (v) => v > 0n ? v : 0n, least = (a, b) => a < b ? a : b, most = (x.equity + (x.owed ?? 0n)) / 2n * 1000000n / x.markPrice;
  const held = (units, oi, raw, pool) => least(raw <= oi ? units : units * oi / raw, max0(oi - max0(pool)));
  const l = held(rec(440), x.oiLong, x.rawBasisLong, x.position), s3 = held(rec(448), x.oiShort, x.rawBasisShort, -x.position);
  return max0((l < s3 ? s3 : l) - most);
}
var UNDER = { event: 172n, closed: 1n, broke: 2n, two: 3n };
var closeSeat = (p, a) => new TransactionInstruction6({ programId: p.program, data: Buffer.from([19]), keys: [w6(deriveSeat(p.program, p.cfg, a.wallet)[0]), r6(p.cfg), w6(a.wallet, true), r6(p.percolator), w6(a.portfolio)] });
var wishSlot = (at2, late) => at2 + BigInt(late <= 150 ? late : late <= 210 ? 150 - late : 360 - 2 * late);
function parseSeat(p, wallet, address, a) {
  const s3 = seatFields(p.program, a);
  if (!s3.wallet.equals(wallet) || !s3.rcfg.equals(p.cfg) || !address.equals(deriveSeat(p.program, p.cfg, wallet)[0])) throw new Error("this seat belongs to another wallet or pool");
  return s3;
}
function seatFields(program, a) {
  const b = Buffer.from(a.data);
  if (!a.owner.equals(program) || b.length !== SEAT_SIZE || b.readUInt32LE(0) !== SEAT_MAGIC || b[5] !== 1 || b[6] > 2) throw new Error("not a seat");
  const k = (i) => new PublicKey8(b.subarray(i, i + 32)), u = (i) => b.readBigUInt64LE(i);
  return {
    bump: b[4],
    asked: b[6] !== 0,
    forced: b[6] === 2,
    seq: u(8),
    wallet: k(16),
    rcfg: k(48),
    portfolio: k(80),
    askQty: u(112),
    askWorst: u(120),
    askSlot: u(128),
    ownSlot: b[6] === 2 ? wishSlot(u(128), b[7]) : u(128),
    near: b[6] === 1 && b[7] !== 0,
    askTime: u(136),
    restBase: u(304),
    restUsed: u(312),
    keys: [0, 1, 2, 3].map((i) => ({ place: i, key: k(144 + 40 * i), end: u(176 + 40 * i) })).filter((x) => !x.key.equals(PublicKey8.default))
  };
}
var restFree = (s3, mine = []) => Array.from({ length: 64 }, (_, i) => s3.restBase + BigInt(i)).filter((n, i) => !(s3.restUsed >> BigInt(i) & 1n) && !mine.includes(n));
var restOpen = (s3, n) => n >= s3.restBase && n < s3.restBase + 64n && !(s3.restUsed >> n - s3.restBase & 1n);
function cancelResting(p, a) {
  let m = ALL;
  if (a.which !== "all") {
    m = 0n;
    for (const n of a.which) {
      if (n < a.restBase || n >= a.restBase + 64n) throw new RangeError("cancel: this number is over");
      m |= 1n << n - a.restBase;
    }
    if (m === 0n || m === ALL) throw new RangeError('cancel: none, or say "all"');
  }
  return new TransactionInstruction6({ programId: p.program, data: head(20, words(m)), keys: [w6(a.seat), r6(p.cfg), r6(a.signer, true)] });
}
var mayTrade = (s3, key2, slot) => s3.wallet.equals(key2) || s3.keys.some((x) => x.key.equals(key2) && slot <= x.end);
function fillEvent(logs) {
  for (const l of logs) {
    const m = /^Program log: 0xaa, (0x[0-9a-f]+), (0x[0-9a-f]+), (0x[0-9a-f]+), (0x[0-9a-f]+)$/.exec(l);
    if (m) return { seq: BigInt(m[1]), px: BigInt(m[2]), qty: BigInt(m[3]), exit: BigInt(m[4]) === 1n };
  }
  return null;
}

// percolator-lean/companions/core2/index.ts
var core2_exports = {};
__export(core2_exports, {
  ADAPTER_CFG_SIZE: () => ADAPTER_CFG_SIZE,
  ADAPTER_ERRORS: () => ADAPTER_ERRORS,
  ADAPTER_IX: () => ADAPTER_IX,
  ADAPTER_MAX_FEED_AGE: () => ADAPTER_MAX_FEED_AGE,
  ADL_MIN: () => ADL_MIN,
  ADL_ONE: () => ADL_ONE,
  AdapterOff: () => AdapterOff,
  BPS_DEN: () => BPS_DEN,
  CORE_RULES: () => CORE_RULES,
  DEAD_INS_SHARES: () => DEAD_INS_SHARES,
  DEX_SIZE: () => DEX_SIZE,
  DexOff: () => DexOff,
  FEED_SIZE: () => FEED_SIZE3,
  FEED_TYPE: () => FEED_TYPE2,
  FUND_DEN_K: () => FUND_DEN_K2,
  INS_MAX_COOLDOWN_SLOTS: () => INS_MAX_COOLDOWN_SLOTS,
  INS_MODULE_ERRORS: () => INS_MODULE_ERRORS,
  INS_MODULE_IX: () => INS_MODULE_IX,
  INS_POOL_SIZE: () => INS_POOL_SIZE,
  IX: () => IX,
  K_SCALE: () => K_SCALE2,
  K_ZERO: () => K_ZERO,
  LEAN_ERRORS: () => LEAN_ERRORS,
  LEG_SIZE: () => LEG_SIZE,
  LegOff: () => LegOff,
  MAGIC: () => MAGIC,
  MARKET_SIZE: () => MARKET_SIZE2,
  MAX_FUND_8H_BPS: () => MAX_FUND_8H_BPS,
  MAX_LEGS: () => MAX_LEGS,
  MAX_MKT_NOTIONAL: () => MAX_MKT_NOTIONAL,
  MAX_OI: () => MAX_OI,
  MAX_ONE_READ: () => MAX_ONE_READ,
  MAX_PASSED_MARKETS: () => MAX_PASSED_MARKETS,
  MAX_PREM_WEIGHT_E6: () => MAX_PREM_WEIGHT_E6,
  MAX_PRICE: () => MAX_PRICE3,
  MAX_RAW: () => MAX_RAW,
  MAX_STALENESS: () => MAX_STALENESS,
  MINT_SIZE: () => MINT_SIZE,
  MODULE_INS_RECEIPT_SIZE: () => MODULE_INS_RECEIPT_SIZE,
  MktOff: () => MktOff,
  PORTFOLIO_HEADER_SIZE: () => PORTFOLIO_HEADER_SIZE,
  PORTFOLIO_SIZE: () => PORTFOLIO_SIZE,
  POS_SCALE: () => POS_SCALE,
  PREM_ZERO: () => PREM_ZERO,
  PROPAMM_CTX_SIZE: () => PROPAMM_CTX_SIZE,
  PROPAMM_IX: () => PROPAMM_IX,
  PflOff: () => PflOff,
  Refused: () => Refused,
  SIDE: () => SIDE,
  SIDE_NAMES: () => SIDE_NAMES,
  SLOTS_PER_8H: () => SLOTS_PER_8H,
  STATUS: () => STATUS,
  STATUS_NAMES: () => STATUS_NAMES,
  U64_MAX: () => U64_MAX2,
  adapterCrankRecorded: () => adapterCrankRecorded,
  adapterInit: () => adapterInit,
  adapterRecord: () => adapterRecord,
  adapterRecordAndCrank: () => adapterRecordAndCrank,
  applyPrice: () => applyPrice,
  attempt: () => attempt,
  canClearPosition: () => canClearPosition,
  checkUpToDate: () => checkUpToDate,
  checkedMarket: () => checkedMarket,
  checkedPortfolio: () => checkedPortfolio,
  claimResolved: () => claimResolved,
  claimReward: () => claimReward,
  claimable: () => claimable,
  clearDeadLeg: () => clearDeadLeg,
  closeAccount: () => closeAccount,
  closeMarket: () => closeMarket,
  contradiction: () => contradiction,
  createAdapterAccount: () => createAdapterAccount,
  createDexIxs: () => createDexIxs,
  createInsReceiptAccount: () => createInsReceiptAccount,
  createMarket: () => createMarket,
  createMarketIxs: () => createMarketIxs,
  createPortfolioIxs: () => createPortfolioIxs,
  createProgramAccount: () => createProgramAccount,
  createPropAmmAccount: () => createPropAmmAccount,
  customErrorCode: () => customErrorCode,
  depositBuffer: () => depositBuffer,
  depositCollateral: () => depositCollateral,
  depositInsurance: () => depositInsurance,
  deriveDexVault: () => deriveDexVault,
  deriveInsPool: () => deriveInsPool,
  deriveOracleAuth: () => deriveOracleAuth,
  discoverPortfolios: () => discoverPortfolios,
  discoverReceipts: () => discoverReceipts,
  errorHelp: () => errorHelp,
  explainLeanError: () => explainLeanError,
  fundingCfg: () => fundingCfg,
  fundingIndexUnits: () => fundingIndexUnits,
  indexToPriceUnits: () => indexToPriceUnits,
  initDex: () => initDex,
  initPortfolio: () => initPortfolio,
  insCancelWithdraw: () => insCancelWithdraw,
  insCloseReceipt: () => insCloseReceipt,
  insDeposit: () => insDeposit,
  insForfeit: () => insForfeit,
  insInitPool: () => insInitPool,
  insRequestWithdraw: () => insRequestWithdraw,
  insWithdraw: () => insWithdraw,
  isEmpty: () => isEmpty,
  keepsUnpaid: () => keepsUnpaid,
  leanErrorName: () => leanErrorName,
  legCloseCapU64: () => legCloseCapU64,
  legEffQty: () => legEffQty,
  legNotional: () => legNotional,
  liquidatePortfolio: () => liquidatePortfolio,
  liquidationPrice: () => liquidationPrice,
  listAccounts: () => listAccounts,
  loadMarkets: () => loadMarkets,
  marketActions: () => marketActions,
  marketOrWhy: () => marketOrWhy,
  marketsOf: () => marketsOf,
  math: () => math_exports,
  maxPriceOf: () => maxPriceOf,
  moveCounters: () => moveCounters,
  noOlderThan: () => noOlderThan,
  openLegs: () => openLegs,
  openMarketsOf: () => openMarketsOf,
  ownedData: () => ownedData,
  parseAdapterConfig: () => parseAdapterConfig,
  parseCoreRules: () => parseCoreRules,
  parseDex: () => parseDex,
  parseFeed: () => parseFeed3,
  parseInsPool: () => parseInsPool,
  parseLeg: () => parseLeg,
  parseMarket: () => parseMarket,
  parseModuleInsReceipt: () => parseModuleInsReceipt,
  parsePortfolio: () => parsePortfolio,
  parsePropAmmCtx: () => parsePropAmmCtx,
  passedMarkets: () => passedMarkets,
  portfolioHealth: () => portfolioHealth,
  priceBounds: () => priceBounds,
  propAmmInit: () => propAmmInit,
  propAmmQuote: () => propAmmQuote,
  propAmmUpdate: () => propAmmUpdate,
  readSnapshot: () => readSnapshot,
  readTogether: () => readTogether,
  refreshPortfolio: () => refreshPortfolio,
  rentExempt: () => rentExempt,
  resolveMarket: () => resolveMarket,
  setPortfolioMatcher: () => setPortfolioMatcher,
  sideOfMarket: () => sideOfMarket,
  simulateLiquidate: () => simulateLiquidate,
  simulateRefresh: () => simulateRefresh,
  simulateTakeover: () => simulateTakeover,
  simulateTrade: () => simulateTrade,
  simulateTradeWithPropAmm: () => simulateTradeWithPropAmm,
  sortMarkets: () => sortMarkets,
  startWindDown: () => startWindDown,
  takeover: () => takeover,
  termsOf: () => termsOf,
  trade: () => trade2,
  tradeWithMatcher: () => tradeWithMatcher,
  unsettledPnl: () => unsettledPnl,
  updateOracle: () => updateOracle,
  withdrawBuffer: () => withdrawBuffer,
  withdrawCollateral: () => withdrawCollateral,
  withdrawInsurance: () => withdrawInsurance,
  withdrawable: () => withdrawable
});

// percolator-lean/companions/core2/errors.ts
var LEAN_ERRORS = {
  100: "invalidMagic",
  101: "invalidStatus",
  102: "unauthorized",
  103: "invalidParams",
  104: "oracleClamp",
  105: "oracleNotStale",
  106: "oracleStale",
  107: "insufficientMargin",
  108: "insufficientFunds",
  109: "aliasedAccounts",
  110: "marketMismatch",
  111: "ownerMismatch",
  112: "mintMismatch",
  113: "vaultMismatch",
  114: "oiLimitExceeded",
  116: "positionHealthy",
  118: "nonzeroOi",
  119: "nonzeroState",
  120: "invalidTokenProg",
  121: "invalidSide",
  122: "stalePortfolioLeg",
  123: "invalidInstruction",
  125: "legNotFound",
  126: "oracleSameSlot",
  127: "dexMismatch",
  130: "execPriceClamp",
  200: "propAmmPaused",
  201: "propAmmMarketNotAllowed"
};
var INS_MODULE_ERRORS = {
  500: "progMismatch",
  501: "dexMismatch",
  502: "mktMismatch",
  503: "mintMismatch",
  504: "poolMismatch",
  505: "cooldownActive",
  506: "authMismatch",
  507: "pdaMismatch",
  508: "poolWipedOut",
  509: "sharesNonzero",
  510: "minSharesNotMet",
  511: "withdrawNotRequested",
  512: "withdrawExceedsRequest",
  513: "withdrawTimerActive",
  514: "withdrawAlreadyPending",
  515: "minPayoutNotMet",
  516: "sharesWorthSomething"
};
var ADAPTER_ERRORS = {
  300: "feedStale",
  301: "feedWideConf",
  302: "feedMismatch",
  303: "progMismatch",
  304: "badFeedFormat",
  305: "badFeedId"
};
var ALL2 = { ...LEAN_ERRORS, ...ADAPTER_ERRORS, ...INS_MODULE_ERRORS };
var leanErrorName = (code) => ALL2[code] ?? `custom:${code}`;
var HELP = {
  101: "the market is in another state than this needs (it runs, winds down or is resolved)",
  103: "a number in this call is out of its range, or there is nothing it could do",
  104: "the price moved further than one update may move it",
  105: "the price is not too old: only a market without a new price for its longest time can be wound down",
  106: "a market in this transaction has no young price: the one asked for, or another one in which the account has a position. Crank its price and retry, or wind that market down, which ends it for everybody",
  107: "not enough margin",
  108: "not enough money",
  116: "the position is healthy: nothing to take over or close",
  119: "it is not empty yet: take out all money (anybody can pay some in) and leave all markets first",
  122: "a position is not settled at the newest price (or a market of the account was not passed): refresh the portfolio and retry",
  126: "the price was already updated in this slot: retry",
  130: "the price is too far from the mark for a trade that opens or hands over",
  200: "the maker takes no orders now",
  201: "the maker does not trade this market",
  505: "the last deposit has to stay for the pool's waiting time",
  508: "the pool has lost everything: nothing can be put in",
  509: "the receipt still holds shares",
  510: "a share costs more now than when the deposit was quoted: ask for a new quote",
  511: "a withdrawal from this pool has to be asked for first",
  512: "that is more than was asked for",
  513: "the waiting time of the withdrawal is not over",
  514: "a withdrawal is asked for already",
  515: "the shares pay less now than when the payout was quoted: ask for a new quote",
  516: "the shares are worth something: withdraw them"
};
var errorHelp = (code) => HELP[code] ?? "";
var TRADE_HELP = {
  106: "a market in this trade has no young price: the one traded, or another one in which you or the maker have a position. Crank its price and retry, or wind that market down, which ends it for everybody",
  107: "one side of the trade, you or the maker, has not enough margin: try a smaller size, or preview the trade to see whose",
  108: "one side of the trade, you or the maker, has not enough money: try a smaller size, or preview the trade to see whose"
};
var TRADE_NO_NUMBER = "the price moved past your limit, the order would do more than reduce, or the maker does not take it: look at the price and order again";
function customErrorCode(e) {
  const parts = [], json = (x) => {
    try {
      return JSON.stringify(x, (_, v) => typeof v === "bigint" ? v.toString() : v) ?? "";
    } catch {
      return "";
    }
  };
  if (e && typeof e === "object") {
    const o = e;
    if (Array.isArray(o.logs)) parts.push(...o.logs.map(String));
    if (typeof o.message === "string") parts.push(o.message);
    if (o.err) parts.push(json(o.err));
    if (!parts.length) parts.push(json(e));
  } else if (e !== void 0 && e !== null) parts.push(String(e));
  const text = parts.join("\n");
  const hex = /^Program \w+ failed: custom program error: 0x([0-9a-f]+)$/im.exec(text) ?? /custom program error: 0x([0-9a-f]+)/i.exec(text);
  if (hex) return parseInt(hex[1], 16);
  const n = /"Custom"\s*:\s*(\d+)/.exec(text);
  return n ? Number(n[1]) : null;
}
var WELL_KNOWN = {
  TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA: "token",
  ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL: "ata",
  "11111111111111111111111111111111": "system"
};
var BY_KIND = {
  // the programs around Core use its numbers too
  core: LEAN_ERRORS,
  adapter: { ...LEAN_ERRORS, ...ADAPTER_ERRORS },
  insurance: { ...LEAN_ERRORS, ...INS_MODULE_ERRORS },
  matcher: LEAN_ERRORS
};
function explainLeanError(programs, logs, err) {
  const kinds = { ...WELL_KNOWN, ...programs };
  let program = null, code = null, raw = "", matched = false;
  for (const l of logs ?? []) {
    const call = /^Program (\w+) (invoke|success)/.exec(l);
    if (call && kinds[call[1]] === "matcher") matched = true;
    const m = /^Program (\w+) failed: (.*)$/.exec(l);
    if (m) {
      program = m[1];
      raw = m[2];
      const c = /custom program error: 0x([0-9a-fA-F]+)/.exec(m[2]);
      code = c ? parseInt(c[1], 16) : null;
      break;
    }
  }
  if (code === null && !raw && err !== void 0) {
    code = customErrorCode(err);
    raw = typeof err === "string" ? err : err?.message ?? "";
  }
  const kind = program ? kinds[program] ?? null : null;
  const known = code === null ? void 0 : program === null ? ALL2[code] : kind ? BY_KIND[kind]?.[code] : void 0;
  const name = code === null ? raw.replace(/\s+/g, " ").slice(0, 120) : known ?? `custom ${code}`;
  const ours = known !== void 0 || code === null && kind === "core";
  const help = !ours ? "" : code === null ? matched && /invalid (program )?argument/i.test(raw) ? TRADE_NO_NUMBER : "" : (matched ? TRADE_HELP[code] : void 0) ?? HELP[code] ?? "";
  const who = kind ?? (program ? `${program.slice(0, 8)}\u2026` : "transaction");
  return { program, kind, code, name, help, line: `${who} refused: ${name}${code !== null ? ` (${code})` : ""}${help ? `: ${help}` : ""}` };
}

// percolator-lean/companions/core2/accounts.ts
function parseDex(b) {
  expectAccount(b, MAGIC.DEX, DEX_SIZE, "Dex");
  return {
    vaultBump: u82(b, DexOff.vaultBump),
    decimals: u82(b, DexOff.decimals),
    allowFreeze: u82(b, DexOff.allowFreeze),
    quoteMint: pk2(b, DexOff.quoteMint),
    vault: pk2(b, DexOff.vaultPda),
    nextMarketId: u642(b, DexOff.nextMarketId)
  };
}
function parseMarket(b) {
  expectAccount(b, MAGIC.MARKET, MARKET_SIZE2, "Market");
  const O = MktOff, status = u82(b, O.status), fundingCfg2 = u642(b, O.fundingCfg);
  const w8 = (o) => u642(b, o);
  return {
    status,
    statusName: STATUS_NAMES[status] ?? `?${status}`,
    reserved: u82(b, 5),
    maxFrontBps: BigInt(u16(b, O.maxFrontBps)),
    marketId: w8(O.marketId),
    dex: pk2(b, O.dex),
    oracleAuth: pk2(b, O.oracleAuth),
    rewardRecipient: pk2(b, O.rewardRecipient),
    insuranceAuth: isZero(b, O.insuranceAuth) ? null : pk2(b, O.insuranceAuth),
    bufferAuth: isZero(b, O.bufferAuth) ? null : pk2(b, O.bufferAuth),
    rentTo: pk2(b, O.rentTo),
    imBps: w8(O.imBps),
    mmBps: w8(O.mmBps),
    liqFeeBps: w8(O.liqFeeBps),
    tradeFeeBps: w8(O.tradeFeeBps),
    maxMoveBps: w8(O.maxMoveBps),
    maxOi: w8(O.maxOi),
    minMm: w8(O.minMm),
    maxStaleness: w8(O.maxStaleness),
    fundingCfg: fundingCfg2,
    maxFund8hBps: Number(fundingCfg2 >> 32n & 0xffffn),
    premiumDecaySlots: fundingCfg2 >> 48n & 0xffffn,
    markPrice: w8(O.markPrice),
    lastOracleSlot: w8(O.lastOracleSlot),
    premiumEwma: w8(O.premiumEwma),
    kLong: w8(O.kLong),
    kShort: w8(O.kShort),
    oiLong: w8(O.oiLong),
    oiShort: w8(O.oiShort),
    rawBasisLong: w8(O.rawBasisLong),
    rawBasisShort: w8(O.rawBasisShort),
    activeLegs: w8(O.activeLegs),
    realizedPool: w8(O.realizedPool),
    insurance: w8(O.insurance),
    totalPosPnl: w8(O.totalPosPnl),
    insFronted: w8(O.insFronted),
    buffer: w8(O.buffer),
    rewardAccrued: w8(O.rewardAccrued),
    resolvedNum: w8(O.resolvedNum),
    resolvedDen: w8(O.resolvedDen)
  };
}
function parseLeg(b, index) {
  if (!Number.isInteger(index) || index < 0 || index >= MAX_LEGS) throw new RangeError(`a portfolio has no place ${index}`);
  const at2 = PORTFOLIO_HEADER_SIZE + index * LEG_SIZE, side = u82(b, at2 + LegOff.side);
  if (side >= SIDE_NAMES.length) throw new Error(`Portfolio: place ${index} has side ${side}`);
  return {
    index,
    side,
    sideName: SIDE_NAMES[side],
    marketId: u642(b, at2 + LegOff.marketId),
    market: pk2(b, at2 + LegOff.market),
    rawBasis: u642(b, at2 + LegOff.rawBasis),
    entryK: u642(b, at2 + LegOff.entryK),
    posPnl: u642(b, at2 + LegOff.posPnl),
    cachedMm: u642(b, at2 + LegOff.cachedMm),
    cachedIm: u642(b, at2 + LegOff.cachedIm),
    lockedMm: u642(b, at2 + LegOff.lockedMm)
  };
}
function parsePortfolio(b) {
  expectAccount(b, MAGIC.PORTFOLIO, PORTFOLIO_SIZE, "Portfolio");
  const legs = [];
  for (let i = 0; i < MAX_LEGS; i++) if (u82(b, PORTFOLIO_HEADER_SIZE + i * LEG_SIZE + LegOff.active) !== 0) legs.push(parseLeg(b, i));
  return {
    dex: pk2(b, PflOff.dex),
    owner: pk2(b, PflOff.owner),
    matcherCtx: pk2(b, PflOff.matcherCtx),
    capital: u642(b, PflOff.capital),
    totalLockedMm: u642(b, PflOff.totalLockedMm),
    totalMm: u642(b, PflOff.totalMm),
    totalIm: u642(b, PflOff.totalIm),
    legs
  };
}
var openLegs = (p) => p.legs.filter((l) => l.side !== 0);
function parseAdapterConfig(b) {
  expectAccount(b, MAGIC.ADAPTER, ADAPTER_CFG_SIZE, "AdapterConfig");
  const O = AdapterOff, flags = u82(b, O.flags), hasQuote = (flags & 1) !== 0;
  const side = (at2) => ({
    seen: u642(b, at2),
    live: u642(b, at2 + 8) !== 0n,
    id: u642(b, at2 + 16),
    price: u642(b, at2 + 24),
    conf: u642(b, at2 + 32),
    time: u642(b, at2 + 40),
    lookedAt: u642(b, at2 + 48)
  });
  return {
    pdaBump: u82(b, O.pdaBump),
    feedType: u82(b, O.feedType),
    quoteFeedType: u82(b, O.quoteFeedType),
    flags,
    percolator: pk2(b, O.percProg),
    market: pk2(b, O.market),
    feed: pk2(b, O.feedAccount),
    feedOwner: pk2(b, O.feedOwner),
    feedId: b.slice(O.feedId, O.feedId + 32),
    maxFeedAge: u642(b, O.maxFeedAge),
    maxConfBps: u642(b, O.maxConfBps),
    fundingBps: u642(b, O.fundingBps),
    hasQuote,
    quoteFeed: hasQuote ? pk2(b, O.quoteFeed) : null,
    quoteFeedOwner: hasQuote ? pk2(b, O.quoteFeedOwner) : null,
    quoteFeedId: hasQuote ? b.slice(O.quoteFeedId, O.quoteFeedId + 32) : null,
    hybridAfterHours: (flags & 8) !== 0,
    ewmaAlphaBps: u642(b, O.ewmaAlphaBps),
    ewmaMaxDevBps: u642(b, O.ewmaMaxDevBps),
    average: u642(b, O.average),
    movedAt: u642(b, O.movedAt),
    base: side(O.baseSeen),
    quote: side(O.quoteSeen),
    dex: pk2(b, O.dex),
    marketId: u642(b, O.marketId)
  };
}
function parseFeed3(b) {
  if (b.length < FEED_SIZE3 || u32(b, 0) !== MAGIC.FEED) throw new Error("Feed: not a custom feed account");
  return { price: u642(b, 8), conf: u642(b, 16), publishSlot: u642(b, 24) };
}
function parseInsPool(b) {
  expectAccount(b, MAGIC.INS_POOL, INS_POOL_SIZE, "InsPool");
  return {
    bump: u82(b, 4),
    poolKind: u82(b, 5),
    cooldownSlots: u642(b, 8),
    totalShares: u642(b, 16),
    percolator: pk2(b, 24),
    dex: pk2(b, 56),
    market: pk2(b, 88),
    quoteMint: pk2(b, 120),
    withdrawDelaySlots: u642(b, 152),
    marketId: u642(b, 160)
  };
}
function parseModuleInsReceipt(b) {
  expectAccount(b, MAGIC.INS_RECEIPT, MODULE_INS_RECEIPT_SIZE, "InsReceipt");
  return {
    shares: u642(b, 8),
    pool: pk2(b, 16),
    owner: pk2(b, 48),
    lastDepositSlot: u642(b, 80),
    pendingWithdrawShares: u642(b, 88),
    withdrawUnlockSlot: u642(b, 96),
    startSlot: u642(b, 104),
    exitCapPayout: u642(b, 112),
    minShares: u642(b, 120)
  };
}
function parsePropAmmCtx(b) {
  expectAccount(b, MAGIC.MRET, PROPAMM_CTX_SIZE, "PropAmm context");
  return {
    seq: u642(b, 8),
    owner: pk2(b, 144),
    halfSpreadBps: u642(b, 176),
    impactBps: u642(b, 184),
    maxFillQty: u642(b, 192),
    paused: u82(b, 200) !== 0,
    markets: Array.from({ length: Math.min(u82(b, 201), 8) }, (_, i) => u642(b, 208 + 8 * i))
  };
}

// percolator-lean/companions/core2/markets.ts
var marketsOf = (p) => sortMarkets(p.legs);
var openMarketsOf = (p) => sortMarkets(p.legs.filter((l) => l.side !== 0));
function sortMarkets(list) {
  const seen2 = /* @__PURE__ */ new Map();
  for (const x of list) {
    const k = x.market.toBase58(), had = seen2.get(k);
    if (x.marketId <= 0n) throw new RangeError(`market ${k}: number ${x.marketId}; numbers start at 1`);
    if (had && had.marketId !== x.marketId) throw new Error(`market ${k}: two different market numbers (${had.marketId}, ${x.marketId}); read the accounts again`);
    seen2.set(k, { market: x.market, marketId: x.marketId });
  }
  const out = [...seen2.values()].sort((a, b) => a.marketId < b.marketId ? -1 : a.marketId > b.marketId ? 1 : 0);
  for (let i = 1; i < out.length; i++) if (out[i].marketId === out[i - 1].marketId) throw new Error(`two markets with number ${out[i].marketId}: they are not of one Dex`);
  return out;
}
function passedMarkets(portfolios, extra = []) {
  const all = sortMarkets([...portfolios.flatMap((p) => p.legs), ...extra]);
  if (all.length > MAX_PASSED_MARKETS) throw new Error(`${all.length} markets: one call takes at most ${MAX_PASSED_MARKETS}`);
  return all;
}

// percolator-lean/companions/core2/programs.ts
import { SystemProgram as SystemProgram6, TransactionInstruction as TransactionInstruction7 } from "@solana/web3.js";
import { TOKEN_PROGRAM_ID as TOKEN_PROGRAM_ID2 } from "@solana/spl-token";
var r7 = (pubkey) => ({ pubkey, isSigner: false, isWritable: false });
var w7 = (pubkey) => ({ pubkey, isSigner: false, isWritable: true });
var s2 = (pubkey) => ({ pubkey, isSigner: true, isWritable: false });
var sw2 = (pubkey) => ({ pubkey, isSigner: true, isWritable: true });
var make2 = (programId, keys, ...data) => new TransactionInstruction7({ programId, keys, data: pack(...data) });
var INS_MODULE_IX = { InitPool: 0, Deposit: 1, Withdraw: 2, CloseReceipt: 3, RequestWithdraw: 4, CancelWithdraw: 5, Forfeit: 6, InitBufferPool: 7, WithdrawBuffer: 8 };
var DEAD_INS_SHARES = 1000n;
var INS_MAX_COOLDOWN_SLOTS = 1512000n;
function insInitPool(module, a) {
  const kind = a.poolKind ?? 0, delay = a.withdrawDelaySlots ?? 0n;
  const [pool] = deriveInsPool(module, a.market, a.cooldownSlots, delay, kind);
  return make2(
    module,
    [w7(pool), sw2(a.payer), r7(a.market), r7(a.dex), r7(a.quoteMint), r7(a.percolatorProgram), r7(SystemProgram6.programId)],
    { u8: kind === 1 ? INS_MODULE_IX.InitBufferPool : INS_MODULE_IX.InitPool },
    { u64: a.cooldownSlots },
    { u64: delay }
  );
}
var insDeposit = (module, a) => {
  if (typeof a.minShares !== "bigint") throw new Error("insDeposit: name minShares, the fewest shares accepted (0n = any)");
  return make2(
    module,
    [w7(a.pool), a.freshReceipt ? sw2(a.receipt) : w7(a.receipt), s2(a.owner), w7(a.dex), w7(a.market), w7(a.sourceToken), r7(a.mint), w7(a.vault), r7(TOKEN_PROGRAM_ID2), r7(a.percolatorProgram)],
    { u8: INS_MODULE_IX.Deposit },
    { u64: a.amount },
    { u64: a.minShares }
  );
};
var insWithdraw = (module, a) => {
  if (typeof a.minPayout !== "bigint" || a.minPayout < 1n) throw new RangeError(`insWithdraw: minPayout must be at least 1 (the program refuses 0), got ${a.minPayout}`);
  return make2(
    module,
    [w7(a.pool), w7(a.receipt), s2(a.owner), r7(a.dex), w7(a.market), w7(a.destToken), r7(a.mint), w7(a.vault), r7(TOKEN_PROGRAM_ID2), r7(a.percolatorProgram)],
    { u8: a.poolKind === 1 ? INS_MODULE_IX.WithdrawBuffer : INS_MODULE_IX.Withdraw },
    { u64: a.shares },
    { u64: a.minPayout }
  );
};
var insCloseReceipt = (module, a) => make2(module, [w7(a.receipt), sw2(a.owner)], { u8: INS_MODULE_IX.CloseReceipt });
var insRequestWithdraw = (module, a) => make2(module, [r7(a.pool), w7(a.receipt), s2(a.owner), r7(a.market)], { u8: INS_MODULE_IX.RequestWithdraw }, { u64: a.shares });
var insCancelWithdraw = (module, a) => make2(module, [w7(a.receipt), s2(a.owner)], { u8: INS_MODULE_IX.CancelWithdraw });
var insForfeit = (module, a) => make2(module, [w7(a.pool), w7(a.receipt), s2(a.owner), r7(a.market)], { u8: INS_MODULE_IX.Forfeit });
var ADAPTER_IX = { Init: 0, Crank: 1, Record: 2 };
var ADAPTER_MAX_FEED_AGE = 9000n;
function adapterInit(adapter, a) {
  if (a.maxFeedAge > ADAPTER_MAX_FEED_AGE) throw new RangeError(`adapterInit: maxFeedAge ${a.maxFeedAge} > ${ADAPTER_MAX_FEED_AGE}`);
  for (const id of [a.feedId, a.quoteFeedId]) if (id && id.length !== 32) throw new Error("a feed id is 32 bytes");
  if (a.quoteFeedId && !a.quoteFeed) throw new Error("adapterInit: quoteFeedId requires quoteFeed");
  const keys = [sw2(a.cfg), r7(deriveOracleAuth(adapter, a.cfg)[0]), r7(a.percolator), r7(a.market), r7(a.feed)];
  if (a.quoteFeed) keys.push(r7(a.quoteFeed));
  return make2(
    adapter,
    keys,
    { u8: ADAPTER_IX.Init },
    { u8: a.quoteFeed ? 1 : 0 },
    { u8: a.feedType },
    { u8: a.quoteFeedType ?? 0 },
    { u64: a.maxFeedAge },
    { u64: a.maxConfBps },
    { u64: a.fundingBpsPerStep },
    { bytes: a.feedId ?? new Uint8Array(32) },
    { bytes: a.quoteFeedId ?? new Uint8Array(32) },
    { u8: a.hybridAfterHours ? 1 : 0 },
    { u64: a.ewmaAlphaBps ?? 0n },
    { u64: a.ewmaMaxDevBps ?? 0n }
  );
}
var adapterRecord = (adapter, a) => {
  if (!Number.isInteger(a.feedType) || a.feedType < 0 || a.feedType > 3) throw new RangeError(`adapterRecord: feedType 0 to 3, got ${a.feedType}`);
  return make2(adapter, [w7(a.cfg), r7(a.feed)], { u8: ADAPTER_IX.Record }, { u8: a.feedType + (a.quote ? 4 : 0) });
};
var adapterCrankRecorded = (adapter, a) => make2(adapter, [r7(a.cfg), w7(a.market), r7(deriveOracleAuth(adapter, a.cfg)[0]), r7(a.percolator)], { u8: ADAPTER_IX.Crank });
function adapterRecordAndCrank(adapter, a) {
  const out = [adapterRecord(adapter, a)];
  if (a.quoteFeed) out.push(adapterRecord(adapter, { cfg: a.cfg, feed: a.quoteFeed, feedType: a.quoteFeedType ?? 0, quote: true }));
  out.push(adapterCrankRecorded(adapter, a));
  return out;
}
var PROPAMM_IX = { Init: 0, Update: 1, Quote: 2 };
function propAmmInit(propAmm, a) {
  if (a.marketIds.length < 1 || a.marketIds.length > 8 || a.marketIds.some((m) => m <= 0n)) throw new RangeError("propAmmInit: 1 to 8 market numbers above 0");
  return make2(
    propAmm,
    [sw2(a.ctx), s2(a.owner)],
    { u8: PROPAMM_IX.Init },
    { u8: a.paused ? 1 : 0 },
    { u8: a.marketIds.length },
    { u8: 0 },
    { u64: a.halfSpreadBps },
    { u64: a.impactBps },
    { u64: a.maxFillQty },
    ...Array.from({ length: 8 }, (_, i) => ({ u64: a.marketIds[i] ?? 0n }))
  );
}
var propAmmUpdate = (propAmm, a) => {
  if (typeof a.paused !== "boolean") throw new Error("propAmmUpdate: name paused (true or false)");
  return make2(
    propAmm,
    [w7(a.ctx), s2(a.owner)],
    { u8: PROPAMM_IX.Update },
    { u8: a.paused ? 1 : 0 },
    { u8: 0 },
    { u8: 0 },
    { u64: a.halfSpreadBps },
    { u64: a.impactBps },
    { u64: a.maxFillQty }
  );
};

// percolator-lean/companions/core2/create.ts
import { SystemProgram as SystemProgram7 } from "@solana/web3.js";
var rentExempt = (size2) => (128 + size2) * 6960;
var createProgramAccount = (a) => SystemProgram7.createAccount({ fromPubkey: a.payer, newAccountPubkey: a.account, lamports: a.lamports ?? rentExempt(a.space), space: a.space, programId: a.programId });
var createDexIxs = (core, a) => [createProgramAccount({ payer: a.payer, account: a.dex, programId: core, space: DEX_SIZE, lamports: a.lamports }), initDex(core, a)];
var createMarketIxs = (core, a) => [createProgramAccount({ payer: a.payer, account: a.market, programId: core, space: MARKET_SIZE2, lamports: a.lamports }), createMarket(core, a)];
var createPortfolioIxs = (core, a) => [createProgramAccount({ payer: a.payer ?? a.owner, account: a.portfolio, programId: core, space: PORTFOLIO_SIZE, lamports: a.lamports }), initPortfolio(core, a)];
var createAdapterAccount = (adapter, a) => createProgramAccount({ payer: a.payer, account: a.cfg, programId: adapter, space: ADAPTER_CFG_SIZE, lamports: a.lamports });
var createInsReceiptAccount = (module, a) => createProgramAccount({ payer: a.payer, account: a.receipt, programId: module, space: MODULE_INS_RECEIPT_SIZE, lamports: a.lamports });
var createPropAmmAccount = (propAmm, a) => createProgramAccount({ payer: a.payer, account: a.ctx, programId: propAmm, space: PROPAMM_CTX_SIZE, lamports: a.lamports });

// percolator-lean/companions/core2/snapshot.ts
import { SYSVAR_CLOCK_PUBKEY, SystemProgram as SystemProgram8 } from "@solana/web3.js";
var MAX_ONE_READ = 99;
var TRIES = 4;
var PAUSE_MS = 250;
var LAG_TRIES = 40;
var pause = () => new Promise((done) => setTimeout(done, PAUSE_MS));
var floors = /* @__PURE__ */ new WeakMap();
function noOlderThan(conn, slot) {
  if (slot > (floors.get(conn) ?? 0n)) floors.set(conn, slot);
}
async function readTogether(conn, keys) {
  for (let i = 1; ; i++) {
    const r8 = await readOnce(conn, keys), floor = floors.get(conn) ?? 0n;
    if (r8.slot >= floor) return r8;
    if (i === LAG_TRIES) throw new Error(`the node is behind: it answers for slot ${r8.slot}, the last transaction is in slot ${floor}. Read again later`);
    await pause();
  }
}
async function listAccounts(conn, program, filters) {
  for (let i = 1; ; i++) {
    const floor = floors.get(conn);
    try {
      return await conn.getProgramAccounts(program, { commitment: "confirmed", filters, ...floor ? { minContextSlot: Number(floor) } : {} });
    } catch (e) {
      const behind = e?.code === -32016 || /minimum context slot/i.test(String(e?.message));
      if (!floor || !behind || i === LAG_TRIES) throw e;
    }
    await pause();
  }
}
async function readOnce(conn, keys) {
  const list = [...new Map(keys.map((k) => [k.toBase58(), k])).values()];
  if (list.length > MAX_ONE_READ) throw new RangeError(`${list.length} accounts: one read takes at most ${MAX_ONE_READ}`);
  const infos = await conn.getMultipleAccountsInfo([...list, SYSVAR_CLOCK_PUBKEY], "confirmed");
  if (!Array.isArray(infos) || infos.length !== list.length + 1) throw new Error(`the node answered ${infos?.length ?? 0} of ${list.length + 1} accounts: read again`);
  const clock = infos[list.length];
  if (!clock || clock.data.length < 40) throw new Error("the node did not give the clock: read again");
  const got = new Map(list.map((address, i) => {
    const a = infos[i];
    return [address.toBase58(), a ? { address, owner: a.owner, lamports: a.lamports, data: Buffer.from(a.data) } : null];
  }));
  return {
    slot: u642(clock.data, 0),
    unixTime: i642(clock.data, 32),
    account(k) {
      const a = got.get(k.toBase58());
      if (a === void 0) throw new Error(`account ${k.toBase58()} was not read`);
      return a;
    }
  };
}
function ownedData(a, address, program, what, whose = "Core") {
  if (!a) throw new Error(`${what} ${address.toBase58()}: account not found`);
  if (!a.owner.equals(program)) throw new Error(`${what} ${address.toBase58()} is not an account of this deployment's ${whose}`);
  return a.data;
}
function sameDex(got, dex, what, address) {
  if (!got.equals(dex)) throw new Error(`${what} ${address.toBase58()} belongs to another dex (${got.toBase58()})`);
}
function checkedPortfolio(a, address, k, what = "portfolio") {
  const p = parsePortfolio(ownedData(a, address, k.core, what));
  sameDex(p.dex, k.dex, what, address);
  return p;
}
function checkedMarket(a, w8, k) {
  const what = w8.name ? `market ${w8.name}` : "market", m = parseMarket(ownedData(a, w8.market, k.core, what));
  sameDex(m.dex, k.dex, what, w8.market);
  if (w8.marketId !== void 0 && m.marketId !== w8.marketId)
    throw new Error(`${what} at ${w8.market.toBase58()} has number ${m.marketId}, not ${w8.marketId}: it was closed and made again`);
  return m;
}
var isEmpty = (a) => !a || a.owner.equals(SystemProgram8.programId);
function marketOrWhy(a, w8, k) {
  if (isEmpty(a)) return "the market is closed";
  try {
    return checkedMarket(a, w8, k);
  } catch (e) {
    return e.message;
  }
}
function contradiction(p, markets) {
  for (const l of p.legs) {
    const k = l.market.toBase58(), m = markets.get(k);
    if (!m) return `market ${k}: account not found, but the portfolio has a place in it`;
    if (m.marketId !== l.marketId) return `market ${k} has number ${m.marketId}, the portfolio's place says ${l.marketId}`;
    if (l.side === SIDE.FLAT) continue;
    if (m.status > STATUS.WINDDOWN) return `market ${k} is ${m.statusName}, but the portfolio has a position in it`;
    if ((l.side === SIDE.LONG ? m.rawBasisLong : m.rawBasisShort) < l.rawBasis) return `market ${k} does not hold the portfolio's position yet`;
  }
  return null;
}
async function readSnapshot(conn, k, a) {
  const portfolios = a.portfolios ?? [], named = a.markets ?? [];
  const wanted = new Map(named.map((m) => [m.market.toBase58(), m.market]));
  let why = "";
  for (let i = 0; i < TRIES; i++) {
    const r8 = await readTogether(conn, [...portfolios, ...wanted.values(), ...a.also ?? []]);
    const pfls = new Map(portfolios.map((x) => [x.toBase58(), checkedPortfolio(r8.account(x), x, k)]));
    const more = [...pfls.values()].flatMap((p) => p.legs).filter((l) => !wanted.has(l.market.toBase58()));
    if (more.length) {
      for (const l of more) wanted.set(l.market.toBase58(), l.market);
      why = "the portfolio's markets change";
      continue;
    }
    const markets = /* @__PURE__ */ new Map();
    for (const w8 of named) markets.set(w8.market.toBase58(), checkedMarket(r8.account(w8.market), w8, k));
    for (const [id, market] of wanted) if (!markets.has(id) && r8.account(market)) markets.set(id, checkedMarket(r8.account(market), { market }, k));
    why = [...pfls.values()].map((p) => contradiction(p, markets)).find((x) => x !== null) ?? "";
    if (!why) return {
      ...r8,
      markets,
      portfolio(x) {
        const p = pfls.get(x.toBase58());
        if (!p) throw new Error(`portfolio ${x.toBase58()} was not read`);
        return p;
      },
      market(x) {
        const m = markets.get(x.toBase58());
        if (!m) throw new Error(`market ${x.toBase58()} was not read`);
        return m;
      }
    };
    if (i + 1 < TRIES) await pause();
  }
  throw new Error(`the node's answers do not fit together (${why}): read again`);
}

// percolator-lean/companions/core2/reads.ts
var B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
var magicFilter = (magic) => {
  let n = BigInt(((magic & 255) << 24 | (magic & 65280) << 8 | magic >>> 8 & 65280 | magic >>> 24) >>> 0), bytes = "";
  for (; n > 0n; n /= 58n) bytes = B58[Number(n % 58n)] + bytes;
  return { memcmp: { offset: 0, bytes } };
};
var at = (offset, key2) => ({ memcmp: { offset, bytes: key2.toBase58() } });
async function scan(conn, program, whose, size2, magic, extra, parse, check) {
  const rows = await listAccounts(conn, program, [{ dataSize: size2 }, magicFilter(magic), ...extra]);
  return rows.map(({ pubkey: address, account: { data, owner } }) => {
    const x = parse(ownedData({ data, owner }, address, program, "account", whose));
    check(x, address);
    return { address, data: x };
  });
}
var same = (got, want, what, address) => {
  if (want && !got.equals(want)) throw new Error(`the node's list has ${address.toBase58()}, which belongs to another ${what} (${got.toBase58()})`);
};
var discoverPortfolios = (conn, core, o = {}) => scan(conn, core, "Core", PORTFOLIO_SIZE, MAGIC.PORTFOLIO, [...o.dex ? [at(8, o.dex)] : [], ...o.owner ? [at(40, o.owner)] : []], parsePortfolio, (p, k) => {
  same(p.dex, o.dex, "dex", k);
  same(p.owner, o.owner, "owner", k);
});
var discoverReceipts = (conn, insuranceModule, o) => scan(conn, insuranceModule, "InsuranceModule", MODULE_INS_RECEIPT_SIZE, MAGIC.INS_RECEIPT, [...o.pool ? [at(16, o.pool)] : [], ...o.owner ? [at(48, o.owner)] : []], parseModuleInsReceipt, (x, k) => {
  same(x.pool, o.pool, "pool", k);
  same(x.owner, o.owner, "owner", k);
});
async function loadMarkets(conn, k, wanted, skipped) {
  const out = /* @__PURE__ */ new Map();
  for (let i = 0; i < wanted.length; i += MAX_ONE_READ) {
    const part = wanted.slice(i, i + MAX_ONE_READ), r8 = await readTogether(conn, part.map((w8) => w8.market));
    for (const w8 of part) {
      const m = marketOrWhy(r8.account(w8.market), w8, k);
      if (typeof m === "string") skipped?.(w8, m);
      else out.set(w8.market.toBase58(), m);
    }
  }
  return out;
}

// percolator-lean/companions/core2/u64.ts
var Refused = class extends Error {
  constructor(code, reason = code === null ? "refused" : leanErrorName(code)) {
    super(`the program would refuse: ${reason}${code === null ? "" : ` (${code})`}`);
    this.code = code;
    this.reason = reason;
    this.name = "Refused";
  }
  code;
  reason;
};
function need(ok, code, reason) {
  if (!ok) throw new Refused(code, reason);
}
var MOST = U64_MAX2;
var fits = (x) => {
  need(x >= 0n && x <= U64_MAX2, null, "arithmeticOverflow");
  return x;
};
var add = (a, b) => fits(a + b);
var sub = (a, b, code = null) => {
  need(a >= b, code, code === null ? "arithmeticOverflow" : void 0);
  return a - b;
};
var mul = (a, b) => fits(a * b);
var min = (a, b) => a <= b ? a : b;
var max = (a, b) => a <= b ? b : a;
var excess = (a, b) => b <= a ? a - b : 0n;
var plus = (a, b) => a + min(b, MOST - a);
var mulDivFloor = (a, b, d) => {
  need(d > 0n, null, "divideByZero");
  return fits(a * b / d);
};
var mulDivCeil = (a, b, d) => {
  need(d > 0n, null, "divideByZero");
  return fits((a * b + d - 1n) / d);
};
var shareDown = (a, b, d) => d === 0n ? MOST : min(a * b / d, MOST);
var shareUp = (a, b, d) => {
  const q = shareDown(a, b, d);
  return q === MOST || q * d === a * b ? q : q + 1n;
};

// percolator-lean/companions/core2/oracle.ts
var nobody = (m) => m.oiLong === 0n && m.oiShort === 0n && m.rawBasisLong === 0n && m.rawBasisShort === 0n;
function maxPriceOf(m) {
  const most = m.oiLong > m.oiShort ? m.oiLong : m.oiShort;
  return most === 0n ? MAX_PRICE3 : max(m.markPrice, min(MAX_PRICE3, MAX_MKT_NOTIONAL * POS_SCALE / most));
}
function priceBounds(m, price, slot) {
  if (nobody(m)) return { minPrice: 1n, maxPrice: MAX_PRICE3, maxFunding: 0n };
  const step = slot === m.lastOracleSlot + 1n && m.maxMoveBps > 1n ? m.maxMoveBps >> 1n : m.maxMoveBps;
  const budget = mulDivFloor(m.markPrice, step, BPS_DEN);
  const diff = price >= m.markPrice ? price - m.markPrice : m.markPrice - price;
  let maxFunding = 0n;
  if (m.fundingCfg !== 0n && diff <= budget && slot > m.lastOracleSlot) {
    const left = (budget - diff) * K_SCALE2, dt = slot - m.lastOracleSlot;
    const counted = min(dt, SLOTS_PER_8H * 10n);
    const cap = mulDivFloor(m.markPrice, (m.fundingCfg >> 32n & 0xffffn) * 100n * counted, FUND_DEN_K2);
    maxFunding = min(cap, left);
  }
  return {
    minPrice: m.markPrice > budget ? m.markPrice - budget : 1n,
    maxPrice: min(m.markPrice + budget, maxPriceOf(m)),
    maxFunding
  };
}
var fundingIndexUnits = (price, bpsPer8h, dt) => price * bpsPer8h * 100n * dt / FUND_DEN_K2;
var indexToPriceUnits = (funding) => funding / K_SCALE2;
function premium(empty, cfg, dt, stored) {
  const slots = cfg >> 48n & 0xffffn;
  if (empty) return PREM_ZERO;
  if (slots === 0n || dt === 0n) return stored;
  if (dt >= slots || stored === 0n) return PREM_ZERO;
  return stored >= PREM_ZERO ? PREM_ZERO + (stored - PREM_ZERO) * (slots - dt) / slots : PREM_ZERO - (PREM_ZERO - stored) * (slots - dt) / slots;
}
function moveCounters(m, price, shortsPay, funding) {
  const rises = price >= m.markPrice;
  const change = mul(rises ? price - m.markPrice : m.markPrice - price, K_SCALE2);
  const longsWin = rises === shortsPay ? rises : rises ? change >= funding : funding > change;
  const step = rises === shortsPay ? change + funding : change >= funding ? change - funding : funding - change;
  const up = (oi, raw) => raw === 0n || oi >= raw ? step : mulDivFloor(oi, step, raw);
  const down = (oi, raw) => raw === 0n ? step : mulDivCeil(oi, step, raw);
  return longsWin ? { kLong: add(m.kLong, up(m.oiLong, m.rawBasisLong)), kShort: sub(m.kShort, down(m.oiShort, m.rawBasisShort)) } : { kLong: sub(m.kLong, down(m.oiLong, m.rawBasisLong)), kShort: add(m.kShort, up(m.oiShort, m.rawBasisShort)) };
}
function applyPrice(m, a, slot) {
  const price = a.price, side = a.side ?? 0, funding = a.funding ?? 0n;
  need(m.status === STATUS.ACTIVE, 101);
  need(slot > m.lastOracleSlot, 126);
  need(price > 0n && price <= MAX_PRICE3, 103);
  const diff = price >= m.markPrice ? price - m.markPrice : m.markPrice - price;
  if (nobody(m)) need(side === 0 && funding === 0n, 104);
  else {
    const b = priceBounds(m, price, slot);
    const step = slot === m.lastOracleSlot + 1n && m.maxMoveBps > 1n ? m.maxMoveBps >> 1n : m.maxMoveBps;
    need(diff <= mulDivFloor(m.markPrice, step, BPS_DEN), 104);
    if (m.fundingCfg === 0n) need(side === 0 && funding === 0n, 104);
    else need(funding <= b.maxFunding, 104);
  }
  need(mulDivCeil(m.oiLong > m.oiShort ? m.oiLong : m.oiShort, price, POS_SCALE) <= MAX_MKT_NOTIONAL, 114);
  const k = moveCounters(m, price, side !== 0, funding);
  return { ...m, ...k, premiumEwma: premium(nobody(m), m.fundingCfg, slot - m.lastOracleSlot, m.premiumEwma), markPrice: price, lastOracleSlot: slot };
}

// percolator-lean/companions/core2/simulate.ts
import { PublicKey as PublicKey12 } from "@solana/web3.js";

// percolator-lean/companions/core2/math.ts
var math_exports = {};
__export(math_exports, {
  MOST: () => MOST,
  collect: () => collect,
  contractsFor: () => contractsFor,
  contractsOf: () => contractsOf2,
  credit: () => credit,
  enoughFor: () => enoughFor,
  feeFor: () => feeFor,
  fill: () => fill,
  fillTaker: () => fillTaker,
  floorOf: () => floorOf,
  marginFor: () => marginFor,
  movePremium: () => movePremium,
  needed: () => needed,
  noTally: () => noTally,
  payGains: () => payGains,
  plus: () => plus,
  poolFunds: () => poolFunds,
  purseAdd: () => purseAdd,
  purseCheck: () => purseCheck,
  purseSettled: () => purseSettled,
  refreshOne: () => refreshOne,
  setMargins: () => setMargins,
  settle: () => settle,
  shareOfValue: () => shareOfValue,
  smallestPiece: () => smallestPiece,
  split: () => split,
  taken: () => taken,
  takeoverAllowed: () => takeoverAllowed,
  topUp: () => topUp,
  worth: () => worth,
  young: () => young
});
var PNL_DEN = POS_SCALE * K_SCALE2;
function collect(p, money) {
  const repaid = min(money, p.lent);
  return { ...p, insurance: add(p.insurance, repaid), cash: add(p.cash, money - repaid), lent: p.lent - repaid };
}
function settle(k, p, x) {
  const won0 = shareDown(x.units, excess(k, x.entryK), PNL_DEN);
  const lost = shareUp(x.units, excess(x.entryK, k), PNL_DEN);
  const won = min(won0, MOST - max(p.owed, x.unpaid));
  const gains = x.unpaid + won;
  const fromGains = min(lost, gains);
  const fromCash = min(lost - fromGains, x.cash);
  const owed = sub(p.owed + won, fromGains);
  const pool = collect({ ...p, owed }, fromCash);
  return { pool, trader: { ...x, cash: x.cash - fromCash, entryK: k, unpaid: gains - fromGains }, unpayable: lost - fromGains - fromCash };
}
function poolFunds(t, p) {
  const all = p.insurance + min(p.lent, MOST - p.insurance);
  const limit = mulDivFloor(all, t.lendBps, BPS_DEN);
  return add(p.cash, min(p.insurance, excess(limit, p.lent)));
}
var credit = (_unpaid) => 0n;
function payGains(t, p, x) {
  const money = poolFunds(t, p);
  const paid = t.active && p.owed <= money ? x.unpaid : 0n;
  const fromPool = min(paid, p.cash);
  const lent = paid - fromPool;
  const insurance = sub(p.insurance, lent);
  const owed = sub(p.owed, paid);
  return { pool: { owed, cash: p.cash - fromPool, insurance, lent: p.lent + lent }, trader: { ...x, cash: add(x.cash, paid), unpaid: x.unpaid - paid } };
}
var shareOfValue = (mark, contracts, bps) => mulDivCeil(mulDivCeil(contracts, mark, POS_SCALE), bps, BPS_DEN);
var contractsOf2 = (s3, units) => s3.units <= s3.contracts ? units : mulDivCeil(units, s3.contracts, s3.units);
var worth = (s3, units) => s3.units <= s3.contracts ? units : mulDivFloor(units, s3.contracts, s3.units);
function marginFor(t, s3, units, contracts, bps) {
  const share = shareOfValue(t.mark, contracts, bps);
  const extra = s3.units <= s3.contracts || contracts === 0n ? 0n : (contracts - 1n) / 2000000n + 1n;
  const margin = add(share, extra);
  return units === 0n ? 0n : max(margin, t.minMargin);
}
function setMargins(t, s3, x) {
  const contracts = contractsOf2(s3, x.units);
  const mm = marginFor(t, s3, x.units, contracts, t.mmBps);
  const im = marginFor(t, s3, x.units, contracts, t.imBps);
  return { ...x, mm, im };
}
function refreshOne(t, s3, p, x) {
  const a = settle(s3.k, p, x);
  const b = payGains(t, a.pool, a.trader);
  return { pool: b.pool, trader: setMargins(t, s3, b.trader), unpayable: a.unpayable };
}
var young = (mark, slot, last, maxAge) => mark !== 0n && excess(slot, last) <= maxAge;
var noTally = () => ({ debt: 0n, freed: 0n, gets: 0n, pays: 0n, needsInitial: false });
var PREM_ZERO2 = 1n << 62n;
var MAX_PREM_WEIGHT = 250000n;
function movePremium(t, qty, contracts, price, old) {
  const gap = excess(price, t.mark) + excess(t.mark, price);
  const distance = min(gap * POS_SCALE / t.mark, t.maxMoveBps * 100n);
  const target = t.mark <= price ? PREM_ZERO2 + distance : PREM_ZERO2 - distance;
  const weight = min(qty * POS_SCALE / contracts, MAX_PREM_WEIGHT);
  if (t.feeBps === 0n || !t.premium) return old;
  return old <= target ? old + (target - old) * weight / POS_SCALE : old - (old - target) * weight / POS_SCALE;
}
function split(qty, buyerShort, sellerLong) {
  const closes = min(qty, min(buyerShort, sellerLong));
  const over = min(qty - closes, max(buyerShort, sellerLong) - closes);
  return { closes, over, opens: qty - closes - over, buyerTakes: closes < sellerLong };
}
var charged = (s3, buyer) => s3.opens + (buyer === s3.buyerTakes ? s3.over : 0n);
var takenOff = (s3, buyer) => s3.closes + (buyer === s3.buyerTakes ? 0n : s3.over);
function moveSide(s3, had, held, removes, adds) {
  const added = adds === 0n || s3.units === s3.contracts ? adds : mulDivFloor(adds, s3.units, s3.contracts);
  const taken2 = removes === held ? had : mulDivCeil(removes, s3.units, s3.contracts);
  const contracts = add(s3.contracts - removes, adds);
  const units = add(s3.units - taken2, added);
  need(units <= 10000000000000000n, 114);
  return { side: { ...s3, contracts, units }, taken: taken2, added };
}
function bookOne(k, p, x) {
  const a = settle(k, p, x);
  return { pool: collect(a.pool, a.unpayable), trader: a.trader, debt: a.unpayable };
}
function bookBoth(t, kA, kB, p, a, b) {
  const x = bookOne(kA, p, a);
  const y = bookOne(kB, x.pool, b);
  const gains = add(x.trader.unpaid, y.trader.unpaid);
  const paid = payGains(t, y.pool, { cash: 0n, units: 0n, entryK: 0n, unpaid: gains, im: 0n, mm: 0n });
  const toA = min(x.trader.unpaid, paid.trader.cash), toB = paid.trader.cash - toA;
  return {
    pool: paid.pool,
    debtA: x.debt,
    debtB: y.debt,
    a: { ...x.trader, cash: add(x.trader.cash, toA), unpaid: x.trader.unpaid - toA },
    b: { ...y.trader, cash: add(y.trader.cash, toB), unpaid: y.trader.unpaid - toB }
  };
}
function place(t, b, lock, money, unpaid, long, short) {
  const side = long !== 0n ? b.long : { k: short !== 0n ? b.short.k : 0n, contracts: b.short.contracts, units: b.short.units };
  const y = setMargins(t, side, { cash: 0n, units: long + short, entryK: 0n, unpaid: 0n, im: 0n, mm: 0n });
  const locked = min(min(lock, money), y.mm);
  return { pos: { long, short, entryK: side.k, unpaid, mm: y.mm, im: y.im, lock: locked }, freed: money - locked };
}
function fill(t, order, m, a, b) {
  const price = order.price !== 0n ? order.price : t.mark;
  const heldShort = worth(m.short, a.short), heldLong = worth(m.long, b.long);
  need(order.qty > 0n, 103);
  const s3 = split(order.qty, heldShort, heldLong);
  const maxGap = mulDivFloor(t.mark, sub(t.imBps, t.mmBps), BPS_DEN);
  const near = excess(price, t.mark) + excess(t.mark, price) <= maxGap;
  need(s3.closes === order.qty || near, 130);
  need(s3.opens === 0n || t.active, 101);
  const booked = bookBoth(
    t,
    a.long !== 0n ? m.long.k : m.short.k,
    b.long !== 0n ? m.long.k : m.short.k,
    m.pool,
    { cash: a.lock, units: a.long + a.short, entryK: a.entryK, unpaid: a.unpaid, im: 0n, mm: 0n },
    { cash: b.lock, units: b.long + b.short, entryK: b.entryK, unpaid: b.unpaid, im: 0n, mm: 0n }
  );
  const L = moveSide(m.long, b.long, heldLong, takenOff(s3, false), charged(s3, true));
  const S = moveSide(m.short, a.short, heldShort, takenOff(s3, true), charged(s3, false));
  const contracts = max(L.side.contracts, S.side.contracts);
  const value = mulDivCeil(contracts, t.mark, POS_SCALE);
  need(s3.opens === 0n || contracts <= t.maxContracts && contracts <= 10000000000000n && value <= 100000000000000000n, 114);
  const diff = mulDivCeil(order.qty, excess(price, t.mark) + excess(t.mark, price), POS_SCALE);
  const buyerPaysDiff = t.mark <= price ? diff : 0n, sellerPaysDiff = diff - buyerPaysDiff;
  const buyerFee = shareOfValue(t.mark, charged(s3, true), t.feeBps), sellerFee = shareOfValue(t.mark, charged(s3, false), t.feeBps);
  const buyerAll = add(buyerPaysDiff, buyerFee), sellerAll = add(sellerPaysDiff, sellerFee);
  const fees = add(m.fees, add(buyerFee, sellerFee));
  const moved = s3.over + s3.opens;
  const premium2 = moved === 0n ? m.premium : movePremium(t, moved, contracts, price, m.premium);
  const count = (n) => n === 0n ? 0n : 1n;
  const sold = L.taken, bought = L.added, covered = S.taken, shorted = S.added;
  const fewer = sub(m.openLegs, count(a.long + a.short) + count(b.long + b.short));
  const openLegs2 = add(fewer, count(a.long + bought + (a.short - covered)) + count(b.long - sold + (b.short + shorted)));
  const book = { long: L.side, short: S.side, pool: booked.pool, openLegs: openLegs2, fees, premium: premium2 };
  const A = place(t, book, a.lock, booked.a.cash, booked.a.unpaid, a.long + bought, a.short - covered);
  const B = place(t, book, b.lock, booked.b.cash, booked.b.unpaid, b.long - sold, b.short + shorted);
  const needsA = charged(s3, true) !== 0n || !(near || buyerAll <= sellerPaysDiff);
  const needsB = charged(s3, false) !== 0n || !(near || sellerAll <= buyerPaysDiff);
  return {
    book,
    a: A.pos,
    aTally: { debt: booked.debtA, freed: A.freed, gets: sellerPaysDiff, pays: buyerAll, needsInitial: needsA },
    b: B.pos,
    bTally: { debt: booked.debtB, freed: B.freed, gets: buyerPaysDiff, pays: sellerAll, needsInitial: needsB }
  };
}
function fillTaker(buys, t, order, m, x, y) {
  if (buys) return fill(t, order, m, x, y);
  const f = fill(t, order, m, y, x);
  return { book: f.book, a: f.b, aTally: f.bTally, b: f.a, bTally: f.aTally };
}
function purseAdd(p, x, y, n) {
  return {
    free: p.free,
    locked: add(p.locked - x.lock, y.lock),
    allMm: add(p.allMm - x.mm, y.mm),
    allIm: add(p.allIm - x.im, y.im),
    sum: {
      debt: add(p.sum.debt, n.debt),
      freed: add(p.sum.freed, n.freed),
      gets: add(p.sum.gets, n.gets),
      pays: add(p.sum.pays, n.pays),
      needsInitial: p.sum.needsInitial || n.needsInitial
    }
  };
}
function purseSettled(free, sum) {
  let f = sub(free, sum.debt, 107);
  f = add(add(f, sum.freed), sum.gets);
  return sub(f, sum.pays, 108);
}
function topUp(p, x) {
  const more = min(sub(x.mm, x.lock), p.free);
  return { purse: { ...p, free: p.free - more, locked: p.locked + more }, pos: { ...x, lock: x.lock + more } };
}
function purseCheck(p, youngAll, creditSum) {
  const free = !(p.sum.needsInitial || p.sum.gets < p.sum.pays);
  const money = add(p.free, p.locked);
  need(free || youngAll, 106);
  need(free || p.locked === p.allMm, 107);
  need(!p.sum.needsInitial || excess(p.allIm, money) <= creditSum, 107);
}
var contractsFor = (mark, money) => shareUp(money, POS_SCALE, mark);
var rounding = (mark, s3) => s3.units <= s3.contracts ? 6n : 6n + 2n * (mark / POS_SCALE);
function enoughFor(t, feeBps, s3, short) {
  const money = add(short, rounding(t.mark, s3));
  return contractsFor(t.mark, shareUp(money, BPS_DEN, excess(t.mmBps, feeBps)));
}
function smallestPiece(t, feeBps, s3) {
  const priced = contractsFor(t.mark, shareUp(t.minMargin, BPS_DEN, t.mmBps));
  const helps = enoughFor(t, feeBps, s3, 0n);
  return t.mmBps <= feeBps ? MOST : max(1n, max(priced, helps));
}
function needed(t, feeBps, s3, held, short, smallest) {
  const enough = max(smallest, enoughFor(t, feeBps, s3, short));
  return excess(held, enough) <= smallest ? held : enough;
}
function taken(held, asks, want, smallest) {
  const qty = min(asks, want);
  need(qty === want || smallest <= qty && smallest <= (held - qty) / 2n, 103);
  return qty;
}
function feeFor(t, feeBps, s3, had, held, lock, qty) {
  const fee = mulDivFloor(mulDivFloor(qty, t.mark, POS_SCALE), feeBps, BPS_DEN);
  const units = qty === held ? had : mulDivCeil(qty, s3.units, s3.contracts);
  return min(fee, mulDivFloor(lock, units, had));
}
var floorOf = (mm) => mulDivFloor(mm, 3n, 5n);
function takeoverAllowed(free, locked, allMm, x, gains) {
  const all = add(free, locked), reach = add(free, x.lock);
  const own = reach + min(x.unpaid, MOST - reach);
  return x.lock < x.mm && (all + min(gains, MOST - all) < allMm || own < floorOf(x.mm));
}

// percolator-lean/companions/core2/simulate.ts
function attempt(f, at2) {
  try {
    return { ok: true, ...f() };
  } catch (e) {
    if (e instanceof Refused) return { ok: false, code: e.code, reason: e.reason, market: at2?.() };
    throw e;
  }
}
var key = (k) => k.toBase58();
var get = (markets, k) => {
  const m = markets.get(key(k));
  if (!m) throw new Error(`market ${key(k)} was not given`);
  return m;
};
var termsOf = (m) => ({
  mark: m.markPrice,
  imBps: m.imBps,
  mmBps: m.mmBps,
  minMargin: m.minMm,
  lendBps: m.maxFrontBps,
  active: m.status === STATUS.ACTIVE,
  feeBps: m.tradeFeeBps,
  maxContracts: m.maxOi,
  maxMoveBps: m.maxMoveBps,
  premium: m.tradeFeeBps !== 0n
});
var poolOf = (m) => ({ cash: m.realizedPool, insurance: m.insurance, owed: m.totalPosPnl, lent: m.insFronted });
var bookOf = (m) => ({
  long: { k: m.kLong, contracts: m.oiLong, units: m.rawBasisLong },
  short: { k: m.kShort, contracts: m.oiShort, units: m.rawBasisShort },
  pool: poolOf(m),
  openLegs: m.activeLegs,
  fees: m.rewardAccrued,
  premium: m.premiumEwma
});
var withPool = (m, p) => ({ ...m, realizedPool: p.cash, insurance: p.insurance, totalPosPnl: p.owed, insFronted: p.lent });
var withBook = (m, b) => ({
  ...withPool(m, b.pool),
  oiLong: b.long.contracts,
  rawBasisLong: b.long.units,
  oiShort: b.short.contracts,
  rawBasisShort: b.short.units,
  activeLegs: b.openLegs,
  rewardAccrued: b.fees,
  premiumEwma: b.premium
});
var sideOfMarket = (m, side) => side === SIDE.LONG ? { k: m.kLong, contracts: m.oiLong, units: m.rawBasisLong } : { k: m.kShort, contracts: m.oiShort, units: m.rawBasisShort };
var youngAt = (m, slot) => young(m.markPrice, slot, m.lastOracleSlot, m.maxStaleness);
var sortedLegs = (p) => [...p.legs].sort((a, b) => a.marketId < b.marketId ? -1 : 1);
var header = (p, capital, legs) => {
  const sum = (f) => legs.reduce((s3, l) => add(s3, f(l)), 0n);
  return { ...p, capital, legs: [...legs].sort((a, b) => a.index - b.index), totalLockedMm: sum((l) => l.lockedMm), totalMm: sum((l) => l.cachedMm), totalIm: sum((l) => l.cachedIm) };
};
var seen = (l, m) => {
  const s3 = sideOfMarket(m, l.side);
  return {
    terms: termsOf(m),
    side: l.side === SIDE.FLAT ? { ...s3, k: l.entryK } : s3,
    pool: poolOf(m),
    trader: { cash: l.lockedMm, units: l.rawBasis, entryK: l.entryK, unpaid: l.posPnl, im: 0n, mm: 0n },
    debt: 0n
  };
};
function settleOne(free, debtSum, q) {
  const a = settle(q.side.k, q.pool, q.trader);
  const x = setMargins(q.terms, q.side, a.trader);
  const lock = min(x.cash, x.mm);
  const paid = payGains(q.terms, a.pool, { ...x, cash: 0n });
  return {
    free: add(add(free, x.cash - lock), paid.trader.cash),
    debtSum: plus(debtSum, a.unpayable),
    q: { ...q, pool: paid.pool, trader: { ...paid.trader, cash: lock }, debt: a.unpayable }
  };
}
var keepsUnpaid = (l, m) => settleOne(0n, 0n, seen(l, m)).q.trader.unpaid !== 0n;
var cutTooFar = (contracts, units) => contracts === 0n ? units !== 0n : contracts * 1000n < units;
function walk(p, markets, slot, closing) {
  const legs = sortedLegs(p);
  for (const l of legs) {
    const m = get(markets, l.market);
    need(m.dex.equals(p.dex), null, "the market is of another dex");
    need(m.marketId === l.marketId, 125);
  }
  let free = p.capital, debt = 0n;
  for (const l of legs) ({ free, debtSum: debt } = settleOne(free, debt, seen(l, get(markets, l.market))));
  let spare = excess(free, debt);
  if (closing) need(free < debt, 116);
  else need(debt <= free && debt !== MOST, 107);
  const out = new Map(markets), after = [], closed = [], found = free, owedBeyond = debt;
  for (const l of legs) {
    const m = get(markets, l.market);
    let { q } = settleOne(0n, 0n, seen(l, m));
    const pay = min(free, q.debt);
    q = { ...q, pool: collect(q.pool, pay), debt: q.debt - pay };
    free -= pay;
    const more = min(spare, excess(q.trader.mm, q.trader.cash));
    spare -= more;
    q = { ...q, trader: { ...q.trader, cash: q.trader.cash + more } };
    if (closing && q.debt !== 0n) {
      const active0 = m.status === STATUS.ACTIVE;
      need(m.status === STATUS.WINDDOWN || active0 && youngAt(m, slot), 106);
      const long = l.side === SIDE.LONG;
      const otherContracts = long ? m.oiShort : m.oiLong, otherUnits = long ? m.rawBasisShort : m.rawBasisLong;
      const fromBuffer = min(q.debt, m.buffer), buffer = m.buffer - fromBuffer;
      const pool = collect(q.pool, fromBuffer);
      const gone = q.side.units <= q.side.contracts ? q.trader.units : mulDivFloor(q.trader.units, q.side.contracts, q.side.units);
      const contracts = sub(q.side.contracts, gone), units = sub(q.side.units, q.trader.units), open = sub(m.activeLegs, 1n);
      const active = active0 && buffer !== 0n && (q.side.contracts === 0n || !cutTooFar(contracts, units) && (contracts === 0n || !cutTooFar(contracts, otherUnits)));
      const others = sub(otherContracts, active ? gone : 0n);
      const next = {
        ...withPool(m, pool),
        buffer,
        activeLegs: open,
        status: active ? STATUS.ACTIVE : STATUS.WINDDOWN,
        statusName: active ? "Active" : "WindDown",
        ...long ? { oiLong: contracts, rawBasisLong: units, oiShort: others } : { oiShort: contracts, rawBasisShort: units, oiLong: others }
      };
      out.set(key(l.market), next);
      closed.push(l.market);
      continue;
    }
    out.set(key(l.market), withPool(m, q.pool));
    if (l.side === SIDE.FLAT && l.rawBasis === 0n && q.trader.unpaid === 0n && q.trader.cash === 0n) continue;
    after.push({ ...l, entryK: q.trader.entryK, posPnl: q.trader.unpaid, cachedMm: q.trader.mm, cachedIm: q.trader.im, lockedMm: q.trader.cash });
  }
  return { portfolio: header(p, spare, after), markets: out, found, debt: owedBeyond, closed };
}
var simulateRefresh = (p, markets, slot) => attempt(() => walk(p, markets, slot, false));
var simulateLiquidate = (p, markets, slot) => attempt(() => walk(p, markets, slot, true));
var tableOf = (p) => {
  const t = Array.from({ length: MAX_LEGS }, () => void 0);
  for (const l of p.legs) t[l.index] = l;
  return t;
};
var find = (t, market) => t.findIndex((l) => l !== void 0 && l.market.equals(market));
var positionOf = (l) => ({
  long: l?.side === SIDE.LONG ? l.rawBasis : 0n,
  short: l?.side === SIDE.SHORT ? l.rawBasis : 0n,
  entryK: l?.entryK ?? 0n,
  unpaid: l?.posPnl ?? 0n,
  mm: l?.cachedMm ?? 0n,
  im: l?.cachedIm ?? 0n,
  lock: l?.lockedMm ?? 0n
});
function put(t, m, x) {
  let j = find(t, m.market);
  if (j < 0) j = t.findIndex((l) => l === void 0);
  need(j >= 0, null, "noFreePlace");
  const side = x.long !== 0n ? SIDE.LONG : x.short !== 0n ? SIDE.SHORT : SIDE.FLAT;
  t[j] = {
    index: j,
    side,
    sideName: SIDE_NAMES[side],
    marketId: m.marketId,
    market: m.market,
    rawBasis: x.long + x.short,
    entryK: x.entryK,
    posPnl: x.unpaid,
    cachedMm: x.mm,
    cachedIm: x.im,
    lockedMm: x.lock
  };
}
var eraseIfEmpty = (t, market) => {
  const j = find(t, market), l = j < 0 ? void 0 : t[j];
  if (l && l.lockedMm === 0n && l.rawBasis === 0n && l.posPnl === 0n) t[j] = void 0;
};
function checkUpToDate(m, l, capital) {
  const p = positionOf(l);
  const side = p.long !== 0n ? sideOfMarket(m, SIDE.LONG) : p.short !== 0n ? sideOfMarket(m, SIDE.SHORT) : { k: 0n, contracts: 0n, units: 0n };
  const units = add(p.long, p.short), contracts = contractsOf2(side, units);
  const mm = marginFor(termsOf(m), side, units, contracts, m.mmBps), im = marginFor(termsOf(m), side, units, contracts, m.imBps);
  need((units === 0n || p.entryK === side.k) && p.mm === mm && p.im === im && p.lock <= p.mm && (capital === 0n || p.lock === p.mm), null, "stalePosition");
}
var staleMarket = (m, slot) => m.status === STATUS.ACTIVE && !youngAt(m, slot);
function propAmmQuote(ctx, rows) {
  need(rows.length >= 1 && rows.length <= 8, null, "badRequest");
  need(!ctx.paused, 200);
  need(ctx.halfSpreadBps <= BPS_DEN && ctx.maxFillQty > 0n && (ctx.impactBps === 0n || ctx.maxFillQty <= (U64_MAX2 - ctx.halfSpreadBps) / ctx.impactBps), 103);
  return rows.map((r8) => {
    need(!r8.oldPrice, 106);
    need(r8.qty > 0n && r8.mark > 0n && r8.mark <= MAX_PRICE3 && r8.bandBps <= 10000n, 103);
    need(ctx.markets.includes(r8.marketId), 201);
    let mine = 0n, other = 0n;
    for (const x of rows) {
      const v = min(x.qty, ctx.maxFillQty) * x.mark;
      if (x.takerBuys === r8.takerBuys) mine += v;
      else other += v;
    }
    const h = ctx.halfSpreadBps;
    const half = mine === 0n || other === 0n ? h : h - (mine <= other ? h / 2n : h / 2n * other / mine);
    const qty = min(r8.qty, ctx.maxFillQty);
    const distance = min(add(half, mulDivFloor(qty, ctx.impactBps, POS_SCALE)), r8.bandBps);
    const delta = mulDivFloor(r8.mark, distance, 10000n);
    const price = r8.takerBuys ? add(r8.mark, delta) : max(1n, r8.mark - delta);
    need(price <= MAX_PRICE3, 103);
    return { price, qty };
  });
}
function tradeRun(pa, pb, markets, slot, orders, matcher, at2) {
  need(!pa.owner.equals(pb.owner), null, "both sides have one owner");
  need(pa.dex.equals(pb.dex), null, "the portfolios are of two dexes");
  need(matcher === null || !pb.matcherCtx.equals(PublicKey12.default), null, "the maker takes no orders");
  need(new Set(orders.map((o) => key(o.market))).size === orders.length, null, "a market is ordered twice");
  need(new Set([...pa.legs, ...pb.legs, ...orders].map((x) => key(x.market))).size <= MAX_PASSED_MARKETS, null, "too many markets for one call");
  const extra = orders.map((o) => ({ market: o.market, marketId: get(markets, o.market).marketId }));
  const passed = passedMarkets([pa, pb], extra);
  const orderOf = (k) => orders.find((o) => o.market.equals(k));
  const A = tableOf(pa), B = tableOf(pb);
  const traded = passed.filter((x) => (orderOf(x.market)?.qty ?? 0n) > 0n);
  need(matcher === null || traded.length <= 8, null, "moreThanEightTradedMarkets");
  let staleA, staleB;
  for (const x of passed) {
    const m = get(markets, x.market), qty = orderOf(x.market)?.qty ?? 0n;
    at2.m = x.market;
    const la = find(A, x.market) < 0 ? void 0 : A[find(A, x.market)], lb = find(B, x.market) < 0 ? void 0 : B[find(B, x.market)];
    if (matcher) checkUpToDate(m, lb, pb.capital);
    if (staleMarket(m, slot)) {
      if (qty > 0n || la && la.side !== SIDE.FLAT) staleA ??= x.market;
      if (qty > 0n || lb && lb.side !== SIDE.FLAT) staleB ??= x.market;
    }
    if (qty === 0n) {
      checkUpToDate(m, la, pa.capital);
      if (!matcher) checkUpToDate(m, lb, pb.capital);
    }
  }
  let quotes = [];
  at2.m = void 0;
  if (matcher) {
    const rows = traded.map((x) => {
      const m = get(markets, x.market), o = orderOf(x.market);
      at2.m = x.market;
      need((o.limit ?? 0n) !== 0n, null, "limitPriceMissing");
      return { marketId: m.marketId, takerBuys: !!o.buy, qty: o.qty, mark: m.markPrice, bandBps: sub(m.imBps, m.mmBps), oldPrice: !(m.status === STATUS.ACTIVE && youngAt(m, slot)) };
    });
    quotes = propAmmQuote(matcher, rows);
  }
  const out = new Map(markets), fills = [];
  let sa = noTally(), sb = noTally();
  const addTally = (s3, n) => ({
    debt: add(s3.debt, n.debt),
    freed: add(s3.freed, n.freed),
    gets: add(s3.gets, n.gets),
    pays: add(s3.pays, n.pays),
    needsInitial: s3.needsInitial || n.needsInitial
  });
  traded.forEach((x, i) => {
    const m = get(markets, x.market), o = orderOf(x.market), t = termsOf(m), book = bookOf(m);
    at2.m = x.market;
    need(t.mark !== 0n && m.status <= 1, null, "noPrice");
    const xa = positionOf(A[find(A, x.market)]), xb = positionOf(B[find(B, x.market)]);
    let f;
    if (matcher) {
      const q = quotes[i], buy = !!o.buy;
      const had = worth(buy ? book.short : book.long, buy ? xa.short : xa.long);
      need(q.qty > 0n && q.qty <= o.qty && q.price > 0n && q.price <= MAX_PRICE3, null, "badQuote");
      need(buy ? q.price <= o.limit : o.limit <= q.price, null, "limitPrice");
      need(!o.onlyReduce || q.qty <= had, null, "onlyReduce");
      f = fillTaker(buy, t, { qty: q.qty, price: q.price }, book, xa, xb);
      fills.push({ market: x.market, price: q.price, qty: q.qty });
    } else {
      const price = o.price ?? 0n;
      need(price <= MAX_PRICE3, null, "badPrice");
      need(!o.buyerOnlyReduces || o.qty <= worth(book.short, xa.short), null, "onlyReduce");
      need(!o.sellerOnlyReduces || o.qty <= worth(book.long, xb.long), null, "onlyReduce");
      f = fill(t, { qty: o.qty, price }, book, xa, xb);
      fills.push({ market: x.market, price: price || t.mark, qty: o.qty });
    }
    put(A, x, f.a);
    put(B, x, f.b);
    out.set(key(x.market), withBook(m, f.book));
    sa = addTally(sa, f.aTally);
    sb = addTally(sb, f.bTally);
  });
  at2.m = void 0;
  let fa = purseSettled(pa.capital, sa), fb = purseSettled(pb.capital, sb);
  const top = (t, free, k) => {
    const j = find(t, k);
    if (j < 0) return free;
    const l = t[j], more = min(sub(l.cachedMm, l.lockedMm), free);
    t[j] = { ...l, lockedMm: l.lockedMm + more };
    eraseIfEmpty(t, k);
    return free - more;
  };
  for (const x of traded) {
    fa = top(A, fa, x.market);
    fb = top(B, fb, x.market);
  }
  const done = (p, t, free) => header(p, free, t.filter((l) => l !== void 0));
  const a = done(pa, A, fa), b = done(pb, B, fb);
  const check = (who, p, old) => {
    try {
      purseCheck(p, !old, 0n);
    } catch (e) {
      if (!(e instanceof Refused)) throw e;
      at2.m = e.code === 106 ? old : void 0;
      throw new Refused(e.code, `${e.reason} (${who})`);
    }
  };
  check(matcher ? "taker" : "buyer", { free: fa, locked: a.totalLockedMm, allMm: a.totalMm, allIm: a.totalIm, sum: sa }, staleA);
  check(matcher ? "maker" : "seller", { free: fb, locked: b.totalLockedMm, allMm: b.totalMm, allIm: b.totalIm, sum: sb }, staleB);
  return { a, b, markets: out, fills };
}
function simulateTrade(a) {
  const at2 = {};
  return attempt(() => tradeRun(a.buyer, a.seller, a.markets, a.slot, a.orders, null, at2), () => at2.m);
}
function simulateTradeWithPropAmm(a) {
  const at2 = {};
  return attempt(() => tradeRun(a.taker, a.maker, a.markets, a.slot, a.orders, a.ctx, at2), () => at2.m);
}
function takeoverRun(loser, taker, markets, slot, market, asks) {
  need(asks > 0n, null, "nothingAsked");
  need(loser !== taker, null, "a portfolio cannot take over itself");
  const m = get(markets, market);
  const passed = passedMarkets([loser, taker]);
  const X = tableOf(loser), Y = tableOf(taker);
  const rec = (t2, k) => find(t2, k) < 0 ? void 0 : t2[find(t2, k)];
  let gains = 0n, staleTaker = false;
  for (const x2 of passed) {
    const mx = get(markets, x2.market), lx = rec(X, x2.market), ly = rec(Y, x2.market);
    checkUpToDate(mx, ly, taker.capital);
    checkUpToDate(mx, lx, loser.capital);
    const unpaid = (lx?.posPnl ?? 0n) | (ly?.posPnl ?? 0n);
    const active = mx.status === STATUS.ACTIVE;
    need(!(active && mx.totalPosPnl <= poolFunds({ lendBps: mx.maxFrontBps }, poolOf(mx)) && unpaid !== 0n), null, "refreshFirst");
    if (active && youngAt(mx, slot)) gains = plus(gains, lx?.posPnl ?? 0n);
    if (active && !youngAt(mx, slot) && ly && ly.side !== SIDE.FLAT) staleTaker = true;
  }
  need(m.status === STATUS.ACTIVE, null, "marketNotActive");
  need(!staleTaker && youngAt(m, slot), 106);
  const t = termsOf(m), book = bookOf(m), x = positionOf(rec(X, market)), y = positionOf(rec(Y, market));
  const purse = (p2) => ({ free: p2.capital, locked: p2.totalLockedMm, allMm: p2.totalMm, allIm: p2.totalIm, sum: noTally() });
  let p = purse(loser), q = purse(taker);
  need(takeoverAllowed(p.free, p.locked, p.allMm, x, gains), 116);
  need((x.long === 0n || y.short === 0n) && (x.short === 0n || y.long === 0n), 103);
  const long = x.long !== 0n;
  const side = long ? { ...book.long, k: 0n } : { ...book.short, k: 0n };
  const units = x.long + x.short, held = worth(side, units);
  need(held > 0n, 103);
  const smallest = smallestPiece(t, m.liqFeeBps, side);
  const qty = taken(held, asks, needed(t, m.liqFeeBps, side, held, sub(x.mm, x.lock), smallest), smallest);
  const fee = feeFor(t, m.liqFeeBps, side, units, held, x.lock, qty);
  const paid = { ...x, lock: x.lock - fee };
  const f = fillTaker(long, { ...t, feeBps: 0n }, { qty, price: 0n }, book, y, paid);
  p = purseAdd(p, x, f.b, f.bTally);
  p = { ...p, free: purseSettled(p.free, p.sum) };
  const takerTally = { ...f.aTally, gets: add(f.aTally.gets, fee) };
  q = purseAdd(q, y, f.a, takerTally);
  q = { ...q, free: purseSettled(q.free, q.sum) };
  const tl = topUp(p, f.b), tt = topUp(q, f.a);
  p = tl.purse;
  q = tt.purse;
  need(q.locked === q.allMm, 107);
  need(excess(q.allIm, add(q.free, q.locked)) <= 0n, 107);
  const key_ = { market, marketId: m.marketId };
  put(X, key_, tl.pos);
  put(Y, key_, tt.pos);
  eraseIfEmpty(X, market);
  eraseIfEmpty(Y, market);
  const done = (pf, table, free) => header(pf, free, table.filter((l) => l !== void 0));
  return { loser: done(loser, X, p.free), taker: done(taker, Y, q.free), markets: new Map(markets).set(key(market), withBook(m, f.book)), contracts: qty, fee };
}
function simulateTakeover(a) {
  return attempt(() => takeoverRun(a.loser, a.taker, a.markets, a.slot, a.market, a.contracts), () => a.market);
}

// percolator-lean/companions/core2/health.ts
var PNL_DEN2 = POS_SCALE * K_SCALE2;
function unsettledPnl(market, leg) {
  if (leg.side === SIDE.FLAT || leg.rawBasis === 0n) return 0n;
  const k = leg.side === SIDE.LONG ? market.kLong : market.kShort;
  return k >= leg.entryK ? leg.rawBasis * (k - leg.entryK) / PNL_DEN2 : -((leg.rawBasis * (leg.entryK - k) + PNL_DEN2 - 1n) / PNL_DEN2);
}
var totals = (m, side) => side === SIDE.LONG ? { contracts: m.oiLong, units: m.rawBasisLong } : { contracts: m.oiShort, units: m.rawBasisShort };
function legEffQty(market, leg) {
  if (leg.side === SIDE.FLAT) return 0n;
  return contractsOf2({ k: 0n, ...totals(market, leg.side) }, leg.rawBasis);
}
var legNotional = (market, leg) => mulDivCeil(legEffQty(market, leg), market.markPrice, POS_SCALE);
function legCloseCapU64(rawBasis, oiSide, rawBasisSide) {
  if (rawBasis === 0n || oiSide === 0n || rawBasisSide === 0n) return 0n;
  return rawBasisSide <= oiSide ? min(rawBasis, oiSide) : min(mulDivFloor(rawBasis, oiSide, rawBasisSide), oiSide);
}
var marketOf = (markets, k) => {
  const m = markets.get(k.toBase58());
  if (!m) throw new Error(`market ${k.toBase58()} was not given`);
  return m;
};
var isYoung = (m, slot) => young(m.markPrice, slot, m.lastOracleSlot, m.maxStaleness);
function portfolioHealth(p, markets, slot) {
  const r8 = simulateRefresh(p, markets, slot);
  const broke = !r8.ok && r8.code === 107;
  if (!r8.ok && !broke) throw new Error(`refresh cannot be simulated: ${r8.reason}`);
  const after = r8.ok ? r8.portfolio : p, mk = r8.ok ? r8.markets : markets;
  const gains = after.legs.reduce((s3, l) => {
    const m = marketOf(mk, l.market);
    return m.status === STATUS.ACTIVE && isYoung(m, slot) ? plus(s3, l.posPnl) : s3;
  }, 0n);
  let equity = p.capital + p.totalLockedMm, mmAll = 0n, imAll = 0n;
  const legs = p.legs.map((l) => {
    const m = marketOf(markets, l.market), side = sideOfMarket(m, l.side);
    const size2 = legEffQty(m, l);
    const set = setMargins(termsOf(m), side, { cash: 0n, units: l.side === SIDE.FLAT ? 0n : l.rawBasis, entryK: 0n, unpaid: 0n, im: 0n, mm: 0n });
    const open = unsettledPnl(m, l), face = open + l.posPnl;
    const pnl = face <= 0n || m.status <= STATUS.WINDDOWN ? face : m.status === STATUS.RESOLVED ? claimable(m, face) : 0n;
    equity += pnl;
    mmAll += set.mm;
    imAll += set.im;
    const now = after.legs.find((x) => x.market.equals(l.market));
    const active = m.status === STATUS.ACTIVE, young2 = isYoung(m, slot);
    const eligible = broke ? false : !!now && now.side !== SIDE.FLAT && active && young2 && worth(side, now.rawBasis) > 0n && takeoverAllowed(after.capital, after.totalLockedMm, after.totalMm, { lock: now.lockedMm, mm: now.cachedMm, unpaid: now.posPnl }, gains);
    return {
      market: l.market,
      marketId: l.marketId,
      side: l.side === SIDE.LONG ? "long" : l.side === SIDE.SHORT ? "short" : "flat",
      size: size2,
      closeSize: l.side === SIDE.FLAT ? 0n : legCloseCapU64(l.rawBasis, totals(m, l.side).contracts, totals(m, l.side).units),
      notional: legNotional(m, l),
      unsettledPnl: open,
      unpaid: now?.posPnl ?? 0n,
      pnl,
      maintenanceMargin: set.mm,
      initialMargin: set.im,
      locked: now?.lockedMm ?? 0n,
      status: m.status,
      priceIsYoung: young2,
      takeoverAllowed: eligible
    };
  });
  const state = broke ? "broke" : legs.some((l) => l.takeoverAllowed) ? "takeover" : after.totalLockedMm + after.capital < after.totalMm ? "belowMaintenance" : "healthy";
  return { legs, equity, maintenanceMargin: mmAll, initialMargin: imAll, free: after.capital, locked: after.totalLockedMm, broke, state };
}
function liquidationPrice(p, markets, slot, market) {
  const m = marketOf(markets, market), leg = p.legs.find((l) => l.market.equals(market));
  if (!leg || leg.side === SIDE.FLAT || m.status !== STATUS.ACTIVE || m.markPrice === 0n) return null;
  const long = leg.side === SIDE.LONG;
  const at2 = (price) => {
    const moved = attempt(() => moveCounters(m, price, false, 0n));
    return moved.ok ? { ...m, kLong: moved.kLong, kShort: moved.kShort, markPrice: price, lastOracleSlot: slot } : null;
  };
  const bad = (price) => {
    const next = at2(price);
    if (!next) return true;
    const all = new Map(markets).set(market.toBase58(), next);
    const r8 = simulateRefresh(p, all, slot);
    if (!r8.ok) return true;
    const now = r8.portfolio.legs.find((x) => x.market.equals(market));
    if (!now || now.side === SIDE.FLAT) return true;
    if (worth(sideOfMarket(next, now.side), now.rawBasis) === 0n) return false;
    const gains = r8.portfolio.legs.reduce((s3, l) => {
      const x = marketOf(r8.markets, l.market);
      return x.status === STATUS.ACTIVE && isYoung(x, slot) ? plus(s3, l.posPnl) : s3;
    }, 0n);
    return takeoverAllowed(r8.portfolio.capital, r8.portfolio.totalLockedMm, r8.portfolio.totalMm, { lock: now.lockedMm, mm: now.cachedMm, unpaid: now.posPnl }, gains);
  };
  if (bad(m.markPrice)) return m.markPrice;
  const first = (f, ok, no) => {
    while ((no > ok ? no - ok : ok - no) > 1n) {
      const mid = (ok + no) / 2n;
      if (f(mid)) no = mid;
      else ok = mid;
    }
    return no;
  };
  const end = long ? 1n : maxPriceOf(m), step = long ? -1n : 1n;
  if (end === m.markPrice) return null;
  const paid = (price) => {
    const x = at2(price);
    return !x || !keepsUnpaid(leg, x);
  };
  let from = m.markPrice;
  if (!paid(from) && paid(end)) {
    const turn = first(paid, from, end), last = turn - step;
    if (last !== from && bad(last)) return first(bad, from, last);
    if (bad(turn)) return turn;
    from = turn;
  }
  return from !== end && bad(end) ? first(bad, from, end) : null;
}
function withdrawable(p, markets, slot) {
  const r8 = simulateRefresh(p, markets, slot);
  if (!r8.ok) return { amount: 0n, reason: r8.code === 107 ? "owes more than it has free" : r8.reason };
  for (const l of r8.portfolio.legs) {
    if (l.side === SIDE.FLAT) continue;
    const m = marketOf(r8.markets, l.market);
    if (m.status === STATUS.ACTIVE && !isYoung(m, slot)) return { amount: 0n, reason: "a price of an open position is too old" };
    if (l.lockedMm < l.cachedMm) return { amount: 0n, reason: "a position does not have its full maintenance margin locked" };
  }
  const q = r8.portfolio;
  const amount = min(q.capital, excess(q.capital + q.totalLockedMm, q.totalIm));
  return { amount, reason: amount === 0n ? "nothing is free above the initial margin" : null };
}
var claimable = (m, gain) => m.resolvedDen === 0n ? 0n : gain * m.resolvedNum / m.resolvedDen;
function marketActions(m, slot) {
  return {
    canStartWindDown: m.status === STATUS.ACTIVE && m.lastOracleSlot <= slot && m.maxStaleness < slot - m.lastOracleSlot,
    canResolve: m.status === STATUS.WINDDOWN && m.oiLong === 0n && m.oiShort === 0n && m.rawBasisLong === 0n && m.rawBasisShort === 0n && m.activeLegs === 0n,
    canClose: m.status === STATUS.RESOLVED && m.activeLegs === 0n && m.totalPosPnl === 0n && m.realizedPool === 0n && m.insurance === 0n && m.buffer === 0n && m.rewardAccrued === 0n
  };
}
function canClearPosition(m, leg) {
  if (m.status > STATUS.WINDDOWN || leg.side === SIDE.FLAT || leg.marketId !== m.marketId) return false;
  const side = sideOfMarket(m, leg.side);
  return leg.entryK === side.k && (m.status === STATUS.WINDDOWN || worth(side, leg.rawBasis) === 0n);
}
export {
  core2_exports as core,
  launcher_exports as launcher,
  orders_exports as orders,
  pushfeed_exports as pushfeed,
  feedrelay_exports as relay,
  risk_exports as risk
};
