/**
 * The plan: every address, number and file of the set-up, fixed before the first transaction. `new` makes it from the settings and fresh keys; after that nobody edits it.
 * Its hash is what an approval names.
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PublicKey } from "@solana/web3.js";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import * as C from "../clients/lean-clients.mjs";
import { EXAMPLE, checkRobots, fillRobots, ruleOf } from "./robots.mjs";
import { need, refuse } from "./words.mjs";

export const SCHEMA = "percolator-mainnet-setup/1";
export const GENESIS = { mainnet: "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d", devnet: "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG", testnet: "4uhcVJyU9pJkvQyS88uRDiswHXSCkY3zQawwpjk2NsNY" };
export const SQUADS = new PublicKey("SQDS4ep65T869zMMBKyuUq6aD6EgTu8psMjkvj52pCf");
/** SPL Memo: the launcher wants some executable program in the place of an oracle adapter. This one owns no accounts and signs for nobody, so no market can ever get a price through it. */
export const MEMO = "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr";
export const ON_MAINNET = { usdc: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", pythPush: "pythWSnswVUd12oZpeFP8e9CVaEqJg25g1Vtc2biRsT", pythReceiver: "rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ" };
export const PROGRAMS = ["percolator", "risk_controller", "feed_relay", "launcher", "push_feed", "insurance_module"];
/** accounts with a key of their own; each key signs only while its account is made or first filled */
export const FRESH = ["set", "feed", "launcherCfg", "registry", "record", "market", "receipt", "relayCfg", "pool", "seatPortfolio"];
const U = 1_000_000n;
/** same terms as a token's market of the app (percolator-launch, token-launch/terms.ts and views/enable.ts) */
export const TERMS = { imBps: 2_000n, mmBps: 1_000n, liqFeeBps: 50n, tradeFeeBps: 10n, maxMoveBps: 90n, maxStaleness: 9_000n, minMm: 1_000n, fundingCfg: C.core.fundingCfg(5n, 3_600n) };
export const BUFFER_WAITS = { cooldown: 150n, delay: 4_500n };
export const MIN_TRADE_FEE = 5n;

const canon = (v) => Array.isArray(v) ? `[${v.map(canon).join(",")}]` : v && typeof v === "object" ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canon(v[k])}`).join(",")}}` : JSON.stringify(v);
export const planHash = (plan) => createHash("sha256").update(canon(plan)).digest("hex");
export const sha256 = (b) => createHash("sha256").update(b).digest("hex");

const key = (s, what) => { try { const k = new PublicKey(s); if (k.toBase58() === s) return k; } catch { /* below */ } return refuse("bad-settings", `${what}: "${s}" is not an address`); };
const whole = (v, lo, hi, what) => need(Number.isInteger(v) && v >= lo && v <= hi, "bad-settings", `${what} must be a whole number from ${lo} to ${hi}, got ${v}`);
const number = (v, lo, hi, what) => need(typeof v === "number" && v >= lo && v <= hi, "bad-settings", `${what} must be from ${lo} to ${hi}, got ${v}`);

/** Settings by themselves, without a chain. The chain's side (is that multisig what it should be?) is in squads.mjs. */
export function checkSettings(s) {
  need(s && s.schema === SCHEMA, "bad-settings", `the settings must say "schema": "${SCHEMA}"`);
  key(s.genesis, "genesis"); key(s.setupKey, "setupKey"); key(s.mint, "mint"); key(s.adapterStandIn, "adapterStandIn"); key(s.pyth?.push, "pyth.push"); key(s.pyth?.receiver, "pyth.receiver");
  const R = s.roles ?? {};
  for (const n of ["upgrade", "admin", "guardian"]) {
    const m = R[n] ?? refuse("bad-settings", `roles.${n} is missing`); key(m.multisig, `roles.${n}.multisig`);
    need(Array.isArray(m.voters) && m.voters.length >= 1, "bad-settings", `roles.${n}.voters is empty`); m.voters.forEach((v, i) => key(v, `roles.${n}.voters[${i}]`));
    need(new Set(m.voters).size === m.voters.length, "bad-settings", `roles.${n}: one voter stands there twice`);
    whole(m.threshold, 1, m.voters.length, `roles.${n}.threshold`); whole(m.timeLockSeconds, 0, 7_776_000, `roles.${n}.timeLockSeconds`);
    need(!m.voters.includes(s.setupKey), "setup-key-votes", `roles.${n}: the set-up key must not be a voter`);
  }
  need(new Set(["upgrade", "admin", "guardian"].map((n) => R[n].multisig)).size === 3, "bad-settings", "upgrade, admin and guardian need three multisigs: they have different waits and thresholds");
  // floors that hold on every chain; on mainnet nobody can put them right later
  need(R.upgrade.threshold >= 2 && R.admin.threshold >= 2, "weak-multisig", "upgrade and admin need at least 2 signatures");
  if (s.genesis === GENESIS.mainnet) for (const [what, got, want] of [["mint", s.mint, ON_MAINNET.usdc], ["adapterStandIn", s.adapterStandIn, MEMO], ["pyth.push", s.pyth.push, ON_MAINNET.pythPush], ["pyth.receiver", s.pyth.receiver, ON_MAINNET.pythReceiver]]) need(got === want, "wrong-address", `${what} on mainnet is ${want}, the settings say ${got}`);
  if (s.genesis === GENESIS.mainnet) need(R.upgrade.timeLockSeconds >= 86_400, "weak-multisig", "on mainnet an upgrade has to wait at least 24 hours (86400 s)");
  need(R.pausers?.length === 2 && R.pausers[0] !== R.pausers[1], "bad-settings", "two different pausers"); R.pausers.forEach((k, i) => key(k, `pausers[${i}]`));
  need(R.pushers?.length >= 3 && R.pushers.length <= 8 && new Set(R.pushers).size === R.pushers.length, "bad-settings", "3 to 8 different price keys"); R.pushers.forEach((k, i) => key(k, `pushers[${i}]`));
  const people = new Set([...R.upgrade.voters, ...R.admin.voters, ...R.guardian.voters, s.setupKey]);
  for (const k of [...R.pushers, ...R.pausers]) need(!people.has(k), "key-twice", `${k} is a price or pause key and also a voter or the set-up key`);
  need(!R.pushers.some((k) => R.pausers.includes(k)), "key-twice", "a price key is also a pause key");
  const p = s.pushSet ?? {}; const pp = pushParams(s); need(C.pushfeed.paramsCanon(pp), "bad-settings", "pushSet: outside what the program takes");
  need(Number(pp.k) <= R.pushers.length - 1, "bad-settings", "pushSet.k: one price key down must not stop the price"); whole(p.addDelaySlots, 216_000, 2_160_000, "pushSet.addDelaySlots");
  const f = s.feed ?? {}; need(s.robots || (f.policyHash === undefined && f.unitExp === undefined), "bad-settings", "feed.policyHash and feed.unitExp are not typed here: `new` takes them out of the robots' own settings file");
  number(f.minUsd, 0.01, 1e6, "feed.minUsd"); number(f.maxUsd, f.minUsd, 1e6, "feed.maxUsd"); need(f.maxUsd <= f.minUsd * 3, "bad-settings", "feed.minUsd to feed.maxUsd is too wide to catch a wrong price");
  whole(f.capUsd, 1, 1_000_000, "feed.capUsd"); whole(f.capNowUsd, 0, f.capUsd, "feed.capNowUsd");
  const m = s.money ?? {}; whole(m.poolUsd, 100, 1_000_000, "money.poolUsd"); whole(m.bufferUsd, 50, 1_000_000, "money.bufferUsd"); whole(m.seatUsd, 0, 1_000_000, "money.seatUsd");
  // with a seat its key has to sign, which only the set-up has; without one any signer could lower the cap before the market is there, and that market would never get a price
  need(m.seatUsd > 0 || f.capNowUsd === f.capUsd, "bad-settings", "without a seat of our own (money.seatUsd 0) feed.capNowUsd must be feed.capUsd: lower the cap after the set-up");
  // the pool's spread stays for ever, and what it has to be hangs on how late the price is: that is measured before, not guessed
  const l = s.priceLag ?? refuse("no-measurement", "priceLag is missing: how many seconds the price of our robots runs behind the exchanges has to be measured before the pool is made (README.md, \"The spread\")");
  need(typeof l.seconds === "number" && l.seconds > 0, "no-measurement", "priceLag.seconds: the measured number of seconds"); need(typeof l.hours === "number" && l.hours >= 24, "no-measurement", "priceLag.hours: the robots have to be measured for at least 24 hours"); need(/^\d{4}-\d\d-\d\d$/.test(l.day ?? "") && Number.isFinite(Date.parse(l.day)), "no-measurement", "priceLag.day: the last day of the measurement, as 2027-01-31"); need(typeof l.how === "string" && l.how.trim().length >= 20 && !/^PUT/.test(l.how), "no-measurement", "priceLag.how: who measured, with what, and where the numbers lie");
  need(l.seconds <= 10, "price-too-late", `the price runs ${l.seconds} s behind the exchanges. No spread was worked out for more than 10 s: make the robots faster first`);
  whole(s.spreadBps, 100, 300, "spreadBps"); need(l.seconds <= 4 || s.spreadBps >= 200, "spread-too-small", `the price runs ${l.seconds} s behind the exchanges: above 4 s spreadBps has to be 200 or more, it is ${s.spreadBps}, and it can never be changed`); whole(s.microLamports, 0, 5_000_000, "microLamports");
  return s;
}
export const pushParams = (s) => { const p = s.pushSet ?? {}; const b = (n) => { whole(p[n], 0, 100_000, `pushSet.${n}`); return BigInt(p[n]); }; return { k: b("k"), maxAgeSlots: b("maxAgeSlots"), maxAgeSecs: b("maxAgeSecs"), maxFutureSecs: b("maxFutureSecs"), bandBps: b("bandBps"), confCapBps: b("confCapBps") }; };

export function makePlan(settings, freshKeys, programKeys, programs, robots = EXAMPLE()) {
  const plan = { ...structuredClone(checkSettings(settings)), programs: {}, accounts: {} };
  for (const n of PROGRAMS) plan.programs[n] = { id: programKeys[n], bytes: programs[n].bytes, sha256: programs[n].sha256 };
  for (const n of FRESH) plan.accounts[n] = freshKeys[n];
  apart(plan); plan.robots = fillRobots(robots, { genesis: plan.genesis, mainnet: plan.genesis === GENESIS.mainnet, pushers: plan.roles.pushers, program: plan.programs.push_feed.id, set: plan.accounts.set, feed: plan.accounts.feed }); Object.assign(plan.feed, ruleOf(plan.robots));
  return checkPlan(plan);
}
const apart = (plan) => { const all = [...PROGRAMS.map((n) => plan.programs[n].id), ...FRESH.map((n) => plan.accounts[n])]; need(new Set(all).size === all.length, "bad-plan", "one address stands in two places"); };
export function checkPlan(plan) {
  checkSettings(plan);
  for (const n of PROGRAMS) { const p = plan.programs?.[n]; need(p, "bad-plan", `the plan has no program ${n}`); key(p.id, `programs.${n}.id`); need(/^[0-9a-f]{64}$/.test(p.sha256) && Number.isInteger(p.bytes), "bad-plan", `programs.${n}`); }
  for (const n of FRESH) key(plan.accounts?.[n], `accounts.${n}`);
  apart(plan); checkRobots(plan, pushParams(plan), powerOf(plan)); return plan;
}

export const vaultOf = (multisig, index = 0) => PublicKey.findProgramAddressSync([Buffer.from("multisig"), new PublicKey(multisig).toBuffer(), Buffer.from("vault"), Buffer.from([index])], SQUADS)[0];

/** who has a say in the price program: no robot may be one of them */
const powerOf = (plan) => [vaultOf(plan.roles.admin.multisig).toBase58(), vaultOf(plan.roles.guardian.multisig).toBase58(), ...plan.roles.pausers];
/** every address of the set-up, as keys */
export function derive(plan) {
  const K = (s) => new PublicKey(s), P = Object.fromEntries(PROGRAMS.map((n) => [n, K(plan.programs[n].id)])), A = Object.fromEntries(FRESH.map((n) => [n, K(plan.accounts[n])]));
  const mint = K(plan.mint), dex = C.risk.deriveClosedDex(P.risk_controller, P.percolator, mint), vaults = Object.fromEntries(["upgrade", "admin", "guardian"].map((n) => [n, vaultOf(plan.roles[n].multisig)]));
  const creator = vaults.admin, [split, splitBump] = C.launcher.deriveSplitPda(P.launcher, A.record), [bufPool, bufBump] = C.launcher.deriveBufferPool(P.insurance_module, A.market, BUFFER_WAITS.cooldown, BUFFER_WAITS.delay);
  const [oracleAuth, oracleBump] = C.relay.deriveRelayPda(P.feed_relay, A.relayCfg), [riskCfg] = C.risk.deriveRiskCfg(P.risk_controller, A.market, creator), [rcPda, rcBump] = C.risk.deriveRcPda(P.risk_controller, riskCfg);
  return { K, P, A, mint, dex, dexVault: C.core.deriveDexVault(P.percolator, dex)[0], vaults, creator, setupKey: K(plan.setupKey), adapter: K(plan.adapterStandIn),
    programData: Object.fromEntries(PROGRAMS.map((n) => [n, C.relay.programDataOf(P[n])])), relayRoot: C.relay.deriveRelayRoot(P.feed_relay)[0], pushRoot: C.pushfeed.deriveRoot(P.push_feed)[0],
    split, splitBump, bufPool, bufBump, oracleAuth, oracleBump, riskCfg, rcPda, rcBump, seat: C.orders.deriveSeat(P.risk_controller, riskCfg, creator)[0], seatRecord: C.risk.deriveTakerRec(P.risk_controller, riskCfg, A.seatPortfolio)[0], money: getAssociatedTokenAddressSync(mint, creator, true),
    multisig: Object.fromEntries(["upgrade", "admin", "guardian"].map((n) => [n, K(plan.roles[n].multisig)])) };
}
export const moneyOf = (plan) => { const m = plan.money, b = (x) => BigInt(x) * U; return { pool: b(m.poolUsd), buffer: b(m.bufferUsd), seat: b(m.seatUsd), all: b(m.poolUsd + m.bufferUsd + m.seatUsd) }; };
/** contracts of the market's own cap: nine tenths of the feed's cap at the price of that moment, as in the app; the relay refuses a market whose cap is over the feed's */
export const maxOiFor = (capUsd, price) => (((BigInt(capUsd) * U * 9_000n) / 10_000n) * U) / price;
export function dialsOf(plan, who) {
  const l3 = 500n; // 1 / initial margin of 20 %
  return { lambdaBps: 10_000n, kinkBps: 5_000n, utilMaxBps: 200n, spreadBps: BigInt(plan.spreadBps), lLaunch: 200n, thr: [5_000n * U, 20_000n * U, 100_000n * U], lev: [300n, l3, l3],
    epochSlots: 12n, minAgeSlots: 0n, reportTtl: 216_000n, nFloorAtoms: 200n * U, venueMode: 0, attMaxTier: 1, padBps: 2_000n, riskAuth: who, lpAuth: who, riskKey: PublicKey.default /* the program gives a user's pool no report key */ };
}
/** the six files, each with the hash and length of the plan */
export function readPrograms(dir, programs) {
  const out = {};
  for (const n of PROGRAMS) {
    let b; try { b = readFileSync(join(dir, `${n}.so`)); } catch { refuse("wrong-file", `${n}.so is not in ${dir}`); }
    need(b.length === programs[n].bytes && sha256(b) === programs[n].sha256, "wrong-file", () => `${n}.so is not the reviewed file: ${b.length} bytes, sha256 ${sha256(b)}; wanted ${programs[n].bytes} bytes, ${programs[n].sha256}`);
    out[n] = b;
  }
  return out;
}
