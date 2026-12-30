/**
 * The set-up in order. Each step says `done()` from the chain alone, and `todo()` makes what is missing. A run that was killed anywhere is simply started again.
 * Order: programs -> their bytes on two nodes -> the roots, which name the multisigs from their first transaction -> the programs' own key to the multisig -> only then money.
 */
import { SystemProgram } from "@solana/web3.js";
import { TOKEN_PROGRAM_ID, createAssociatedTokenAccountIdempotentInstruction } from "@solana/spl-token";
import * as C from "../clients/lean-clients.mjs";
import { allocateAt } from "./chain.mjs";
import * as L from "./loader.mjs";
import { BUFFER_WAITS, MIN_TRADE_FEE, PROGRAMS, TERMS, dialsOf, maxOiFor, moneyOf, pushParams } from "./plan.mjs";
import { Desk, messageOf } from "./squads.mjs";
import { wrongIn } from "./verify.mjs";
import { Waiting, need, refuse, sleep, usd } from "./words.mjs";

const U = 1_000_000n, eq = (a, b) => a.equals(b), attempt = (f) => { try { return f(); } catch { return null; } };
export const PROPOSALS = { set: "price-set", market: "market", pool: "pool", seat: "seat-and-cap", leave: "set-up-key-leaves" };

export function buildSteps(x) {
  const { nodes, sender, plan, d, keys, files, rents, log } = x, me = sender.key, m = moneyOf(plan), { P, A, vaults: V } = d, desk = x.desk = new Desk({ nodes, sender, multisig: d.multisig.admin, log, minutes: x.minutes, again: x.again });
  const get = (k) => nodes.get(k), has = async (k) => (await get(k))?.lamports ?? 0, send = (label, ixs, signers) => sender.send(label, ixs, signers), used = (what, k) => refuse("used-name", `${what}: ${k.toBase58()} is taken on this chain by something else. Make new keys (a new state folder with \`new\`) and start again.`);
  /** an empty account of ours: made, or null if it still has to be; anything else there is not ours */
  const emptyOr = (a, owner, space, what, k) => { if (!a || (a.owner.equals(SystemProgram.programId) && a.data.length === 0)) return "missing"; return a.owner.equals(owner) && a.data.length === space ? "made" : used(what, k); };
  const make = async (k, space, owner, what) => { const a = await get(k); return emptyOr(a, owner, space, what, k) === "made" ? [] : allocateAt({ payer: me.publicKey, at: k, space, owner, need: rents.of(space), has: a?.lamports ?? 0 }); };
  const steps = [], add = (id, title, done, todo, rent = 0, txs = 1, there = async () => 0) => steps.push({ id, title, done, todo, txs, rent, /** rent that is still to be paid */ left: async () => Math.max(0, rent - await there()) });
  /** both nodes, final, every field that stays for ever */
  const checks = x.checks = {}; checks.allRight = async (part, what, o) => { const bad = await wrongIn(part, x, o); need(bad.length === 0, "wrong-root", () => `${what}: ${bad.map((r) => `${r.group}, ${r.what}: ${r.got}, wanted ${r.want}`).join("; ").slice(0, 900)}. Nothing more is sent.`); };

  // ---------------------------------------------------------------- 1. the six programs
  for (const n of PROGRAMS) {
    const program = P[n], data = d.programData[n], file = files[n], hash = plan.programs[n].sha256, buffer = keys[`buffer_${n}`];
    add(`program ${n}`, `deploy ${n} (${file.length} bytes)`, async () => {
      const [a, b] = await nodes.many([program, data]);
      if (!a || !a.executable) { if (a || b) { if (a && !(a.owner.equals(SystemProgram.programId) && a.data.length === 0)) used(`program ${n}`, program); if (b) used(`the data account of ${n}`, data); } return false; }
      const p = L.parseProgram(a) ?? used(`program ${n}`, program), pd = L.parseProgramData(b); need(pd && eq(p.programData, data), "used-name", `${n}: no program data`);
      if (L.hashOf(pd.bytes, file.length) !== hash) refuse("used-name", `program ${n}: other code stands at ${program.toBase58()}. Make new keys and start again.`);
      need(pd.authority && (eq(pd.authority, me.publicKey) || eq(pd.authority, V.upgrade)), "wrong-authority", `program ${n}: its upgrade key is ${pd.authority?.toBase58() ?? "nobody"}, neither the set-up key nor the multisig`);
      return true;
    }, async () => {
      const b = await get(buffer.publicKey), size = L.BUFFER_HEAD + file.length, parsed = L.parseBuffer(b);
      if (!parsed) { if (b && !(b.owner.equals(SystemProgram.programId) && b.data.length === 0)) used(`the upload account of ${n}`, buffer.publicKey); await send(`upload account ${n}`, L.makeBuffer({ payer: me.publicKey, buffer: buffer.publicKey, length: file.length, rent: rents.of(size), has: b?.lamports ?? 0 }), [buffer]); }
      else need(parsed.authority && eq(parsed.authority, me.publicKey) && parsed.bytes.length === file.length, "used-name", `the upload account of ${n} is not ours`);
      await L.fillBuffer({ sender, nodes, buffer: buffer.publicKey, file, label: n, log, gapMs: x.gapMs });
      const at = (await get(program))?.lamports ?? 0;
      await send(`deploy ${n}`, [...allocateAt({ payer: me.publicKey, at: program, space: L.PROGRAM_SIZE, owner: L.LOADER, need: rents.of(L.PROGRAM_SIZE), has: at }),
        L.deploy({ payer: me.publicKey, programData: data, program, buffer: buffer.publicKey, authority: me.publicKey, maxLen: file.length })], [keys[`program_${n}`]]);
    }, rents.of(L.PROGRAM_SIZE) + rents.of(L.DATA_HEAD + file.length), 2 + Math.ceil(file.length / L.CHUNK),
    async () => { const b = await get(buffer.publicKey), p = L.parseBuffer(b); return p?.authority && eq(p.authority, me.publicKey) ? b.lamports : 0; }); // an upload that was stopped: its rent is in the account and goes into the program
  }
  /** both nodes, final: the bytes are the reviewed ones and the key is one of `who` */
  const codeOnBoth = async (who) => { const all = await nodes.both(PROGRAMS.map((n) => d.programData[n]), "program data");
    PROGRAMS.forEach((n, i) => { const p = L.parseProgramData(all[i]); need(p && L.hashOf(p.bytes, files[n].length) === plan.programs[n].sha256, "wrong-code", `${n}: the code on the chain is not the reviewed file`);
      need(p.authority && who.some((k) => eq(p.authority, k)), "wrong-authority", `${n}: upgrade key ${p.authority?.toBase58() ?? "nobody"}`); }); };
  let looked = false; add("hashes", "check all six programs on both nodes", async () => looked, async () => { for (let n = 0; ; n++) try { await codeOnBoth([me.publicKey, V.upgrade]); break; } catch (e) { if (n >= 20 || e.code !== "wrong-code") throw e; await sleep(2000); } looked = true; log("all six programs: the same bytes on both nodes, and they are the reviewed files"); }, 0, 0);

  // ---------------------------------------------------------------- 2. the roots, with the roles that nobody can change later
  const REL = C.relay, PF = C.pushfeed, rootWrong = (what) => refuse("wrong-root", `${what} names other keys than the plan. Nothing more is sent: this set of programs cannot be used.`);
  add("relay root", "price relay: registrar = admin multisig, price set named", async () => { const a = await get(d.relayRoot); if (!a || !eq(a.owner, P.feed_relay)) return false; const r = REL.parseRelayRoot(a.data);
    return eq(r.registrar, V.admin) && eq(r.pushProg, P.push_feed) && eq(r.pushSet, A.set) && r.pythPushProg.toBase58() === plan.pyth.push && r.ownerPyth.toBase58() === plan.pyth.receiver ? true : rootWrong("the relay's root"); },
  async () => send("relay root", REL.initRootIxs(P.feed_relay, { authority: me.publicKey, registrar: V.admin, pythPushProg: d.K(plan.pyth.push), ownerPyth: d.K(plan.pyth.receiver), ownerChainlink: P.push_feed, ownerSwitchboard: A.set }, BigInt(await has(d.relayRoot)))), Number(REL.ROOT_RENT));
  add("price root", "price program: admin = admin multisig, guardian = guardian multisig, two pausers", async () => { const a = await get(d.pushRoot); if (!a || !eq(a.owner, P.push_feed)) return false; const r = PF.parseRoot(a.data);
    return eq(r.admin, V.admin) && eq(r.guardian, V.guardian) && r.pauser0.toBase58() === plan.roles.pausers[0] && r.pauser1.toBase58() === plan.roles.pausers[1] && r.addDelaySlots === BigInt(plan.pushSet.addDelaySlots) ? true : rootWrong("the price program's root"); },
  async () => { const a = await get(d.pushRoot), at = a?.lamports ?? 0, rent = rents.of(PF.ROOT_SIZE), ix = PF.initRoot(P.push_feed, { authority: me.publicKey, admin: V.admin, guardian: V.guardian, pauser0: d.K(plan.roles.pausers[0]), pauser1: d.K(plan.roles.pausers[1]), addDelaySlots: BigInt(plan.pushSet.addDelaySlots) });
    // somebody has sent lamports to the address: the program then wants two calls (allocate; assign and write). If they came while our one call was on its way, that call has allocated already
    await send("price root", at === 0 || a.data.length > 0 ? [ix] : [...(at < rent ? [SystemProgram.transfer({ fromPubkey: me.publicKey, toPubkey: d.pushRoot, lamports: rent - at })] : []), ix, ix]); }, rents.of(PF.ROOT_SIZE));
  add("exchange", "the closed exchange for USDC", async () => { const a = await get(d.dex); if (!a || !eq(a.owner, P.percolator) || a.data.readUInt32LE(0) === 0) return false; const x_ = C.core.parseDex(a.data); return C.risk.dexIsClosed(a.data) && eq(x_.quoteMint, d.mint) ? true : used("the exchange", d.dex); },
    async () => { const a = await get(d.dex), rent = rents.of(C.core.DEX_SIZE), ixs = C.risk.makeDexIxs(P.risk_controller, { percolator: P.percolator, mint: d.mint, payer: me.publicKey, tokenProgram: TOKEN_PROGRAM_ID, lamports: Math.max(1, rent - (a?.lamports ?? 0)) });
      // anybody may take the first two of the three steps before us (the account gets its size; it is given to Core); one too many is refused
      const did = a && a.data.length > 0 ? (eq(a.owner, P.percolator) ? 2 : 1) : 0; await send("exchange", [...((a?.lamports ?? 0) < rent ? [ixs[0]] : []), ...ixs.slice(1 + did)]); }, rents.of(C.core.DEX_SIZE) + rents.of(165), 1);
  const FS = C.launcher.FEE_SPLIT;
  add("launcher", "launcher: owner = admin multisig", async () => { const a = await get(A.launcherCfg); if (emptyOr(a, P.launcher, C.launcher.LAUNCHER_CFG_SIZE, "the launcher's settings", A.launcherCfg) === "missing" || a.data.readUInt32LE(0) === 0) return false; const c = C.launcher.parseLauncherCfg(a.data);
    return eq(c.protocolOwner, V.admin) && eq(c.percolator, P.percolator) && eq(c.dex, d.dex) && eq(c.quoteMint, d.mint) && eq(c.insuranceModule, P.insurance_module) && eq(c.feedRelay, P.feed_relay) && eq(c.riskController, P.risk_controller) && eq(c.oracleAdapter, d.adapter)
      && eq(c.feedRegistry, A.registry) && c.protocolBps === FS.protocolBps && c.bufferBps === FS.bufferBps && c.liquidityBps === FS.liquidityBps && c.bufDelay === BUFFER_WAITS.delay && c.bufCooldown === BUFFER_WAITS.cooldown && c.minTradeFeeBps === MIN_TRADE_FEE && c.pythPushProg.toBase58() === plan.pyth.push && c.feedOwners[0].toBase58() === plan.pyth.receiver && [c.feedOwners[1], c.feedOwners[2], c.betaGate].every((k) => eq(k, SystemProgram.programId)) ? true : rootWrong("the launcher"); },
  async () => { await send("launcher", [...await make(A.launcherCfg, C.launcher.LAUNCHER_CFG_SIZE, P.launcher, "the launcher's settings"), ...await make(A.registry, C.launcher.FEED_REGISTRY_SIZE, P.launcher, "the launcher's feed list"),
    C.launcher.initLauncher(P.launcher, { cfg: A.launcherCfg, registry: A.registry, percolator: P.percolator, dex: d.dex, protocolOwner: V.admin, insuranceModule: P.insurance_module, oracleAdapter: d.adapter, protocolBps: FS.protocolBps, bufferBps: FS.bufferBps, minTradeFeeBps: MIN_TRADE_FEE,
      bufCooldown: BUFFER_WAITS.cooldown, bufDelay: BUFFER_WAITS.delay, feedOwners: [d.K(plan.pyth.receiver)], authority: me.publicKey, feedRelay: P.feed_relay, pythPushProg: d.K(plan.pyth.push), liquidity: { bps: FS.liquidityBps, riskController: P.risk_controller } })], [keys.launcherCfg, keys.registry]); },
  rents.of(C.launcher.LAUNCHER_CFG_SIZE) + rents.of(C.launcher.FEED_REGISTRY_SIZE));

  // ---------------------------------------------------------------- 3. the programs' own key goes to the multisig, before any money
  const authorities = async () => (await nodes.many(PROGRAMS.map((n) => d.programData[n]))).map((a) => L.parseProgramData(a)?.authority);
  add("hand over", "upgrade key of all six programs = upgrade multisig (waits 24 h)", async () => (await authorities()).every((k) => k && eq(k, V.upgrade)), async () => {
    const at = await authorities(); await send("hand over", PROGRAMS.filter((_, i) => !eq(at[i], V.upgrade)).map((n) => L.setAuthority(d.programData[n], me.publicKey, V.upgrade))); });
  let handed = false; add("hand over seen", "both nodes show the new upgrade key", async () => handed, async () => { for (let n = 0; ; n++) try { await codeOnBoth([V.upgrade]); break; } catch (e) { if (n >= 20 || e.code !== "wrong-authority") throw e; await sleep(2000); } await checks.allRight("roots", "code and roles"); handed = true; log("the set-up key can no longer change any program; every role that stays for ever is the plan's, on both nodes"); }, 0, 0);

  // ---------------------------------------------------------------- 4. the price: made by the admin multisig, filled by the robots
  const proposal = (name, ixs, signers = []) => { const text = messageOf(V.admin, ixs()), match = (a) => Desk.vaultMessage(a) === text; return { name, propose: () => desk.propose(name, match, desk.vaultTx(ixs())), run: async () => { const p = await desk.approved(name, match); await send(`execute ${name}`, [await desk.executeIx(p.index)], signers); }, approved: () => desk.approved(name, match) }; };
  const PROPOSAL_RENT = rents.of(1_300) + rents.of(420);
  add("price accounts", "empty accounts of the price set, the SOL price and the multisig's USDC", async () => (await nodes.many([A.set, A.feed, d.money])).every((a, i) => i === 2 ? !!a : emptyOr(a, P.push_feed, [PF.SET_SIZE, PF.FEED_SIZE][i], ["the price set", "the price"][i], [A.set, A.feed][i]) === "made"),
    async () => send("price accounts", [...await make(A.set, PF.SET_SIZE, P.push_feed, "the price set"), ...await make(A.feed, PF.FEED_SIZE, P.push_feed, "the price"), createAssociatedTokenAccountIdempotentInstruction(me.publicKey, d.money, V.admin, d.mint)], [keys.set, keys.feed]), rents.of(PF.SET_SIZE) + rents.of(PF.FEED_SIZE) + rents.of(165));
  const setIxs = () => [PF.initSet(P.push_feed, { set: A.set, admin: V.admin, params: pushParams(plan), keys: plan.roles.pushers.map(d.K) }), PF.initFeed(P.push_feed, { feed: A.feed, set: A.set, admin: V.admin, unitExp: plan.feed.unitExp, policyHash: Buffer.from(plan.feed.policyHash, "hex"), capUsd: BigInt(plan.feed.capUsd) * U }),
    REL.setControl(P.feed_relay, { registrar: V.admin, control: P.risk_controller })];
  const setP = proposal(PROPOSALS.set, setIxs);
  add("price set", "SIGNERS: the three price keys, the SOL price, the risk controller named", async () => { const [s, f, r] = await nodes.many([A.set, A.feed, d.relayRoot]); const S = attempt(() => PF.parseSet(s.data)), F = attempt(() => PF.parseFeed(f.data)); if (!S || !F) return false; const R = REL.parseRelayRoot(r.data);
    const p = pushParams(plan); return S.nLive === plan.roles.pushers.length && plan.roles.pushers.every((k, i) => S.keys[i].live && S.keys[i].key.toBase58() === k) && Object.keys(p).every((n) => S.params[n] === p[n]) && eq(F.set, A.set) && F.policyHash.toString("hex") === plan.feed.policyHash && F.unitExp === plan.feed.unitExp && eq(R.control, P.risk_controller) ? true : rootWrong("the price set"); },
  async () => { await setP.propose(); await setP.run(); }, PROPOSAL_RENT, 2);

  const price = async () => { const a = await get(A.feed), f = PF.parseFeed(a.data), slot = BigInt(await nodes.ask(0, "slot", (c) => c.getSlot("confirmed"))); return { f, slot, fresh: f.price > 0n && f.limPrice > 0n && slot - f.publishSlot <= 120n }; };
  const priceOk = ({ f }) => { const p = Number(f.price) / 1e6, q = Number(f.limPrice) / 1e6; for (const v of [p, q]) need(v >= plan.feed.minUsd && v <= plan.feed.maxUsd, "wrong-price", `the price robots say SOL = ${v} USD; the plan allows ${plan.feed.minUsd} to ${plan.feed.maxUsd}. No market is made on it.`); };
  const goodPrice = async () => { const now = await price(); if (!now.fresh) throw new Waiting("first-price", "the SOL price is not fresh. Are the robots running? Then run the same command again."); priceOk(now); return now; };
  let priced = false; add("first price", "ROBOTS: every price key posts, two agree, and the price is inside the plan's limits", async () => priced || (await isMarket())?.mkt.markPrice > 0n, async () => {
    const until = Date.now() + x.minutes * 60_000; let said = "";
    for (;;) { const now = await price(), live = now.f.posts.slice(0, plan.roles.pushers.length).map((p) => p.price > 0n && now.slot - p.postSlot <= 300n), text = `the SOL price waits for the robots: ${live.filter(Boolean).length} of ${live.length} keys post`;
      if (now.fresh && live.every(Boolean)) { priceOk(now); priced = true; log(`SOL price ${usd(now.f.price)} USD, all ${live.length} keys post`); return; }
      if (text !== said) { log(text); said = text; } if (Date.now() > until) throw new Waiting("first-price", `${text}. Start them and run the same command again.`); await sleep(1500); } }, 0, 0);

  // ---------------------------------------------------------------- 5. the market and the money
  const tokens = async () => { const a = await get(d.money); return a ? a.data.readBigUInt64LE(64) : 0n; }, core = P.percolator, vaultAcc = { dex: d.dex, mint: d.mint, vault: d.dexVault };
  const inPortfolio = async (k) => { const a = await get(k); return attempt(() => C.core.parsePortfolio(a.data).capital) ?? null; }, inReceipt = async () => { const a = await get(A.receipt); return attempt(() => C.core.parseModuleInsReceipt(a.data).shares) ?? 0n; };
  add("money there", `${plan.money.poolUsd + plan.money.bufferUsd + plan.money.seatUsd} USDC in the admin multisig`, async () => { const missing = ((await inReceipt()) > 0n ? 0n : m.buffer) + ((await inPortfolio(A.pool)) === null ? m.pool : 0n) + ((await inPortfolio(A.seatPortfolio)) === null ? m.seat : 0n); x.missing = missing; return (await tokens()) >= missing; }, async () => {
    const until = Date.now() + x.minutes * 60_000; log(`waiting for ${usd(x.missing)} USDC at ${d.money.toBase58()} (belongs to the admin multisig's vault ${V.admin.toBase58()})`);
    while ((await tokens()) < x.missing) { if (Date.now() > until) throw new Waiting("money", `${usd(await tokens())} of ${usd(x.missing)} USDC are at ${d.money.toBase58()}. Send the rest and run the same command again.`); await sleep(2000); } }, 0, 0);
  const crank = REL.crank(P.feed_relay, { cfg: A.relayCfg, market: A.market, source: A.feed, relayPda: d.oracleAuth, percolator: core, root: d.relayRoot });
  const isMarket = async () => { const [r, k] = await nodes.many([A.record, A.market]); return attempt(() => ({ rec: C.launcher.parseMarketRecord(r.data), mkt: C.core.parseMarket(k.data) })); };
  add("market accounts", "empty accounts of the market", async () => { const as = await nodes.many([A.record, A.market, A.receipt]); return as.every((a, i) => emptyOr(a, [P.launcher, core, P.insurance_module][i], [C.launcher.MARKET_RECORD_SIZE, C.core.MARKET_SIZE, C.core.MODULE_INS_RECEIPT_SIZE][i], "the market", [A.record, A.market, A.receipt][i]) === "made"); },
    async () => send("market accounts", [...await make(A.record, C.launcher.MARKET_RECORD_SIZE, P.launcher, "the market's record"), ...await make(A.market, C.core.MARKET_SIZE, core, "the market"), ...await make(A.receipt, C.core.MODULE_INS_RECEIPT_SIZE, P.insurance_module, "the buffer's receipt")], [keys.record, keys.market, keys.receipt]),
    rents.of(C.launcher.MARKET_RECORD_SIZE) + rents.of(C.core.MARKET_SIZE) + rents.of(C.core.MODULE_INS_RECEIPT_SIZE));
  // the market, its loss buffer and our deposit in one transaction: nobody can be the first in the buffer before us
  const marketIxs = (maxOi) => [C.launcher.launchMarket(P.launcher, { cfg: A.launcherCfg, record: A.record, creator: V.admin, percolator: core, dex: d.dex, market: A.market, mint: d.mint, oracleAuth: d.oracleAuth, splitPda: d.split, bump: d.splitBump, bufBump: d.bufBump,
      params: { ...TERMS, maxOi, bufferAuth: d.bufPool }, oracleCfg: A.relayCfg, oracleBump: d.oracleBump, oracleClass: C.launcher.ORACLE_CLASS.feedRelay }),
    C.core.insInitPool(P.insurance_module, { payer: me.publicKey, market: A.market, dex: d.dex, quoteMint: d.mint, percolatorProgram: core, cooldownSlots: BUFFER_WAITS.cooldown, withdrawDelaySlots: BUFFER_WAITS.delay, poolKind: 1 }),
    C.core.insDeposit(P.insurance_module, { ...vaultAcc, pool: d.bufPool, receipt: A.receipt, owner: V.admin, market: A.market, percolatorProgram: core, sourceToken: d.money, amount: m.buffer, minShares: m.buffer - 1_000n, freshReceipt: true })];
  /** the cap in contracts is the only number that hangs on the moment; whoever looks at the proposal gets it back out of it and tests it against the price */
  const oiIn = (a) => { const t = Desk.vaultMessage(a); if (!t) return null; const hex = JSON.parse(t)[4]?.[0]?.[2]; if (!hex || hex.length < 112) return null; const oi = Buffer.from(hex, "hex").readBigUInt64LE(48); return oi > 0n && t === messageOf(V.admin, marketIxs(oi)) ? oi : null; };
  x.marketMatch = (lim) => (a) => { const oi = oiIn(a), cap = BigInt(plan.feed.capUsd) * U; return oi !== null && (oi * lim * 102n) / 100n / U <= cap && (oi * lim) / U * 2n >= cap; };
  const poolA = { program: P.risk_controller, cfg: d.riskCfg, percolator: core, dex: d.dex, market: A.market, lpPortfolio: A.pool, rcPda: d.rcPda };
  const poolIxs = () => [C.risk.initRisk(P.risk_controller, { cfg: d.riskCfg, payer: V.admin, percolator: core, dex: d.dex, market: A.market, lpPortfolio: A.pool, rcPda: d.rcPda, bump: d.rcBump, dials: dialsOf(plan, V.admin), launcherRecord: A.record }), C.core.depositCollateral(core, { ...vaultAcc, portfolio: A.pool, depositor: V.admin, sourceToken: d.money, amount: m.pool })];
  const lower = plan.feed.capNowUsd < plan.feed.capUsd, seat = m.seat > 0n;
  const seatIxs = () => [...(seat ? [C.orders.openSeat(poolA, { wallet: V.admin, portfolio: A.seatPortfolio }), C.core.depositCollateral(core, { ...vaultAcc, portfolio: A.seatPortfolio, depositor: V.admin, sourceToken: d.money, amount: m.seat })] : []), ...(lower ? [PF.lowerCap(P.push_feed, { feed: A.feed, set: A.set, signer: V.admin, capUsd: BigInt(plan.feed.capNowUsd) * U })] : [])];
  const poolP = proposal(PROPOSALS.pool, poolIxs, [keys.pool]), seatP = seat || lower ? proposal(PROPOSALS.seat, seatIxs, seat ? [keys.seatPortfolio] : []) : null;
  const poolIn = async () => (await inPortfolio(A.pool)) !== null, seatIn = async () => { if (seat && (await inPortfolio(A.seatPortfolio)) === null) return false; if (!lower) return true; const f = PF.parseFeed((await get(A.feed)).data); return f.capUsd <= BigInt(plan.feed.capNowUsd) * U; };
  const leaveMatch = (a) => { const t = Desk.configActions(a); return !!t && t.length === 1 && t[0].__kind === "RemoveMember" && eq(t[0].oldMember, me.publicKey); }, member = async () => (await desk.read()).members.some((k) => eq(k.key, me.publicKey));

  // A market that has a price and then hears none for TERMS.maxStaleness slots (about an hour) may be ended by anybody, for good. So all signatures come first, and from the market on nobody is waited for.
  const leaveP = async () => { await desk.propose(PROPOSALS.leave, leaveMatch, desk.removeMember(me.publicKey)); };
  add("market", "SIGNERS: all that is left (market, pool, seat and cap, the set-up key leaves); then the SOL market with its loss buffer filled", async () => { const k = await isMarket(); if (!k) return false; need(eq(k.rec.cfg, A.launcherCfg) && eq(k.rec.creator, V.admin) && eq(k.rec.market, A.market) && eq(k.mkt.dex, d.dex), "used-name", "the market's address holds another market"); return (await inReceipt()) > 0n; }, async () => {
    const cap = ({ f }) => need(f.capUsd >= BigInt(plan.feed.capUsd) * U, "cap-lowered", `the price's cap is ${usd(f.capUsd)} USD and not ${plan.feed.capUsd} any more: a market made now could never get a price. The admin multisig can raise it again (that waits).`);
    const now = await goodPrice(); cap(now); await checks.allRight("price", "the price and its keys"); const match = x.marketMatch(now.f.limPrice);
    await desk.propose(PROPOSALS.market, match, desk.vaultTx(marketIxs(maxOiFor(plan.feed.capUsd, now.f.limPrice)))); await poolP.propose(); if (seatP) await seatP.propose(); await leaveP();
    const p = await desk.approved(PROPOSALS.market, match); await poolP.approved(); if (seatP) await seatP.approved(); await desk.approved(PROPOSALS.leave, leaveMatch);
    // the signers may have taken hours: the price of now decides whether the cap still fits
    const then = await goodPrice(); cap(then); await checks.allRight("price", "the price and its keys"); if (!x.marketMatch(then.f.limPrice)(p.account)) { log("the price has moved since the market was proposed, its cap does not fit any more: a new proposal"); return; }
    need(!sender.until || sender.until - Date.now() > 20 * 60_000, "approval-other-day", "less than 20 minutes are left of the approved day. The market is not begun now: run again with an approval for tomorrow; what is signed stays signed.");
    await send(`execute ${PROPOSALS.market}`, [await desk.executeIx(p.index)], [keys.record, keys.market, keys.receipt]); }, rents.of(C.core.INS_POOL_SIZE) + PROPOSAL_RENT * (seatP ? 3 : 2), 5);
  checks.alive = async () => { const k = await isMarket(); need(k?.mkt.statusName === "Active", "market-ended", "the market heard no price for about an hour and was ended. The buffer's USDC comes back through the admin multisig; for a new market make a new plan."); return k; };
  add("market price", "the market follows the SOL price; only the admin multisig can halt it", async () => { const [a, k] = [await get(A.relayCfg), await isMarket()], r = attempt(() => REL.parseRelayCfg(a.data)); if (!r || a.data.readUInt32LE(0) === 0) return false; need(eq(r.guardian, V.admin) && eq(r.market, A.market) && eq(r.sourceAccount, A.feed), "wrong-root", "the market's relay is not the plan's"); return k.mkt.markPrice > 0n; }, async () => {
    await checks.alive(); await goodPrice(); const a = await get(A.relayCfg), ready = a && eq(a.owner, P.feed_relay) && a.data.readUInt32LE(0) !== 0;
    await send("market price", [...(ready ? [] : [...await make(A.relayCfg, REL.RELAY_CFG_SIZE, P.feed_relay, "the market's relay"), REL.initRelay(P.feed_relay, { cfg: A.relayCfg, percolator: core, source: A.feed, guardian: V.admin, feedOrMarket: A.market, root: d.relayRoot,
      params: { ...REL.USER_MARKET.relay, rootIdx: 0, multBps: 10_000n, minFundDt: 25n, feedId: A.set.toBuffer(), pdaBump: d.oracleBump } })]), crank], ready ? [] : [keys.relayCfg]); }, rents.of(REL.RELAY_CFG_SIZE));
  // while anybody is waited for after all (a run that was stopped in between), the market goes on hearing its price
  let asked = 0; desk.idle = async () => { if (Date.now() - asked < 60_000) return; asked = Date.now(); const k = await isMarket(); if (!k || k.mkt.markPrice === 0n || BigInt(await nodes.ask(0, "slot", (c) => c.getSlot("confirmed"))) - k.mkt.lastOracleSlot < 1_500n) return; await send("price to the market", [crank]).catch((e) => log(`   ${e.message}`)); };
  const cfgState = async () => { const a = await get(d.riskCfg); return a && eq(a.owner, P.risk_controller) && a.data.length === C.risk.RC_CFG_SIZE ? "made" : a?.lamports ?? 0; };
  add("pool accounts", "empty accounts of the pool and the seat", async () => { const as = await nodes.many(seat ? [A.pool, A.seatPortfolio] : [A.pool]); return (await cfgState()) === "made" && as.every((a, i) => emptyOr(a, core, C.core.PORTFOLIO_SIZE, "the pool", [A.pool, A.seatPortfolio][i]) === "made"); }, async () => {
    const c = await cfgState(), rent = rents.of(C.risk.RC_CFG_SIZE), pre = C.risk.prepareCfgIxs(P.risk_controller, { market: A.market, creator: V.admin, payer: me.publicKey, lamports: Math.max(1, rent - (c === "made" ? rent : c)) });
    await send("pool accounts", [...(c === "made" ? [] : c >= rent ? pre.slice(1) : pre), ...await make(A.pool, C.core.PORTFOLIO_SIZE, core, "the pool"), ...(seat ? await make(A.seatPortfolio, C.core.PORTFOLIO_SIZE, core, "the seat") : [])], [keys.pool, ...(seat ? [keys.seatPortfolio] : [])]); }, rents.of(C.risk.RC_CFG_SIZE) + rents.of(C.core.PORTFOLIO_SIZE) * (seat ? 2 : 1));
  add("pool", `SIGNERS: the pool with ${plan.money.poolUsd} USDC`, async () => { if (!(await poolIn())) return false; const c = C.risk.parseRiskCfg((await get(d.riskCfg)).data); need(eq(c.lpPortfolio, A.pool) && eq(c.market, A.market) && eq(c.lpAuth, V.admin) && eq(c.riskAuth, V.admin), "used-name", "the pool is another one"); return true; }, async () => { await checks.alive(); await checks.allRight("market", "the market"); await poolP.propose(); await poolP.run(); });
  if (seatP) {
    const seatAcc = async () => { const a = await get(d.seat); return a && eq(a.owner, P.risk_controller) && a.data.length === C.orders.SEAT_SIZE ? "made" : a?.lamports ?? 0; };
    if (seat) add("seat account", "empty account of our own seat", async () => (await seatAcc()) === "made", async () => { const c = await seatAcc(), rent = rents.of(C.orders.SEAT_SIZE), pre = C.orders.prepareSeatIxs(poolA, { wallet: V.admin, payer: me.publicKey, lamports: Math.max(1, rent - c) }); await send("seat account", c >= rent ? pre.slice(1) : pre); }, rents.of(C.orders.SEAT_SIZE));
    add("seat and cap", `SIGNERS: ${seat ? `our own seat with ${plan.money.seatUsd} USDC, ` : ""}open interest at most ${plan.feed.capNowUsd} USD a side for now`, seatIn, async () => { await checks.alive(); await seatP.propose(); await seatP.run(); });
    if (seat) add("seat record", "the seat's record at the pool", async () => { const [k] = C.risk.deriveTakerRec(P.risk_controller, d.riskCfg, A.seatPortfolio); return C.risk.isRecord(P.risk_controller, await get(k)); }, async () => { const [k] = C.risk.deriveTakerRec(P.risk_controller, d.riskCfg, A.seatPortfolio), a = { cfg: d.riskCfg, payer: me.publicKey, takerPortfolio: A.seatPortfolio }, first = C.risk.recordFirst(P.risk_controller, a, await get(k)); await send("seat record", first.length ? first : [C.risk.initRec(P.risk_controller, a)]); }, Number(C.risk.REC_RENT));
  }
  // ---------------------------------------------------------------- 6. the set-up key leaves
  add("set-up key leaves", "SIGNERS: the set-up key leaves the admin multisig", async () => !(await member()), async () => { await leaveP(); const p = await desk.approved(PROPOSALS.leave, leaveMatch); await send(`execute ${PROPOSALS.leave}`, [desk.executeConfigIx(p.index)]); }, rents.of(300) + rents.of(420) - rents.of(0), 2);
  /** for the signers' own computer: what a proposal on the chain is, by this plan */
  steps.lookAt = async () => {
    // the computer that sends may be in wrong hands: code, upgrade key and the roles that stay for ever come first; and once the market has a relay, that too
    const two = (await nodes.each([A.relayCfg, A.feed], "the relay and the price")), there = (i) => two.some((t) => t[i]?.data.length >= 4 && t[i].data.readUInt32LE(0) !== 0);
    await checks.allRight("roots", "code and roles"); if (there(1)) await checks.allRight("price", "the price and its keys", { first: false }); if (there(0)) await checks.allRight("market", "the market", { first: false }); log("code, upgrade key and every role that stays for ever are the plan's, on both nodes");
    const lims = two.map(([, f]) => attempt(() => PF.parseFeed(f.data).limPrice) ?? 0n); return names((a) => lims.every((l) => Number(l) / 1e6 >= plan.feed.minUsd && Number(l) / 1e6 <= plan.feed.maxUsd && x.marketMatch(l)(a))); };
  const names = (isMarket_) => [[PROPOSALS.set, (a) => Desk.vaultMessage(a) === messageOf(V.admin, setIxs())], [PROPOSALS.market, isMarket_], [PROPOSALS.pool, (a) => Desk.vaultMessage(a) === messageOf(V.admin, poolIxs())],
    ...(seatP ? [[PROPOSALS.seat, (a) => Desk.vaultMessage(a) === messageOf(V.admin, seatIxs())]] : []), [PROPOSALS.leave, leaveMatch]];
  /** is this proposal one of the plan's, whatever the price is now? */
  steps.ours = (a) => names((q) => oiIn(q) !== null).some(([, f]) => f(a));
  return steps;
}
