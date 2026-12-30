/**
 * The rehearsal: node rehearse/rehearse.mjs DIR [part ...]. Needs PROGRAMS (folder of the six .so), MAINNET (folder made by fetch-mainnet.mjs) and VALIDATOR (a solana-test-validator of mainnet's version).
 * One practice chain, a new set-up with new keys for every case. Parts that do not need each other run at the same time, at most ATONCE (2) of them.
 * A line per check; the last line counts them.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { Keypair, SystemProgram } from "@solana/web3.js";
import { TOKEN_PROGRAM_ID, createAssociatedTokenAccountIdempotentInstruction, createTransferInstruction, getAssociatedTokenAddressSync } from "@solana/spl-token";
import * as C from "../clients/lean-clients.mjs";
import * as L from "../lib/loader.mjs";
import { APPROVES } from "../lib/gate.mjs";
import { PROGRAMS, derive, planHash, sha256 } from "../lib/plan.mjs";
import * as W from "./world.mjs";

const dir = resolve(process.argv[2]), only = process.argv.slice(3), U = 1_000_000n, { sleep } = W; let good = 0; const bad = [], t0 = Date.now();
const here = new AsyncLocalStorage(), print = (s) => { console.log(s); appendFileSync(join(dir, "rehearsal.txt"), `${s}\n`); }, out = (s) => (here.getStore() ? here.getStore().lines.push(s) : print(s)), clock = () => `${((Date.now() - t0) / 1000).toFixed(0)} s`;
const ok = (what, yes, why = "") => { if (yes) good++; else bad.push(what); out(`${yes ? "ok   " : "WRONG"} ${what}${why ? `: ${why}` : ""}`); return yes; };
const said = (r) => r.last.replace(/^\S+\s+/, "").slice(0, 330);
const no = (what, r, code) => ok(what, r.code === 1 && r.text.includes(`REFUSED (${code})`), said(r));
const SOL = 1e9, sol = (x) => (Number(x) / SOL).toFixed(6);
writeFileSync(join(dir, "rehearsal.txt"), ""); const chain = await W.startChain(join(dir, "chain")), node2 = new Proxy({}, { get: (_, k) => here.getStore().node2[k] }), balance = (k) => chain.conn.getBalance(k, "confirmed");
const world = async (name, o) => { const w = await W.makeWorld(chain, join(dir, name), o); w.nodeB = node2.url; const r = await W.newPlan(w); if (r.code !== 0) throw new Error(r.text); w.d = derive(W.planOf(w)); return w; };
const full = async (w, o = {}) => { const r = [W.robots(w), W.signers(w, o)]; w.stop = async () => { await Promise.all(r.map((f) => f())); }; if (o.pay !== false) await W.payUsdcAt(w, 200); };
const parts = [], part = (id, title, f, after = []) => parts.push({ id, title, f, after });
const steps = (r) => r.text.split("\n").filter((l) => l.includes("  -> ")).length;

out(`practice chain ${chain.genesis}: solana-test-validator ${JSON.stringify((await chain.conn.getVersion())["solana-core"])} with the feature set, the Squads program and the USDC of mainnet`);
out(`files: ${PROGRAMS.map((n) => `${n} ${sha256(readFileSync(join(process.env.PROGRAMS, `${n}.so`))).slice(0, 8)}`).join(", ")}`);

let clean = null; const spentBy = [];
part("clean", "from nothing to a market, without a stop", async () => {
  const w = await world("clean", { sol: 4 }), before = await balance(w.setup.publicKey); await full(w); const cost = await W.cli(w, ["cost", "--state", w.state, "--node", w.nodeB, "--node", chain.url]); out(cost.text.split("\n").map((l) => `     ${l}`).join("\n"));
  const r = await W.cli(w, W.runArgs(w)); await w.stop(); out(r.text.split("\n").map((l) => `     ${l}`).join("\n")); if (!ok("clean run ends READY", r.code === 0 && /READY\./.test(r.last), `${r.seconds.toFixed(0)} s`)) return;
  const after = await balance(w.setup.publicKey), sheet = JSON.parse(readFileSync(join(w.state, "sheet.json"))), most = Number(cost.last.match(/up to ([\d.]+) SOL/)[1]);
  ok("the SOL it says is the SOL that is gone", before - after === Number(sheet.spentLamports), `${sol(before - after)} SOL; estimated at most ${most}`); ok("the estimate was not too low", (before - after) / SOL <= most);
  const bytes = {}; for (const n of PROGRAMS) bytes[n] = await balance(w.d.programData[n]) + await balance(w.d.P[n]); const progs = Object.values(bytes).reduce((a, b) => a + b, 0), fees = (await W.feesOf(chain, w)), here = await chain.conn.getMinimumBalanceForRentExemption(1000) / 1128; clean = { w, spent: before - after, progs, fees, here };
  out(`     SOL counted: programs ${sol(progs)}, network fees ${sol(fees)}, all other accounts ${sol(before - after - progs - fees)}; this chain asks ${here} lamports a byte`);
  const v = await W.cli(w, ["verify", "--state", w.state, "--node", chain.url, "--node", node2.url]); ok("verify, by itself, on both nodes", v.code === 0, said(v)); const again = await W.cli(w, W.runArgs(w, { minutes: 0 })); ok("a second run finds nothing to do", again.code === 0 && steps(again) <= 3 && (await balance(w.setup.publicKey)) === after, `${steps(again)} looks, no SOL spent`);
});

part("roles", "who can do what afterwards", async () => {
  const w = clean?.w; if (!w) return ok("needs the clean run", false); const { d } = w, { P, A, vaults: V } = d, me = w.setup, as = (ixs, signers, payer = me) => W.tries(() => W.send(chain, ixs, signers, { payer }));
  const refused = (what, got) => ok(what, got !== "LANDED", got);
  refused("the set-up key cannot take a program back", await as([L.setAuthority(d.programData.percolator, me.publicKey, me.publicKey)], [me])); refused("the set-up key cannot name a controller", await as([C.relay.setControl(P.feed_relay, { registrar: me.publicKey, control: P.percolator })], [me])); refused("the set-up key cannot make a price", await as([C.pushfeed.lowerCap(P.push_feed, { feed: A.feed, set: A.set, signer: me.publicKey, capUsd: 0n })], [me]));
  refused("the set-up key cannot propose in the admin multisig any more", await W.tries(() => W.proposeIxs(chain, w.ms.admin, me, [SystemProgram.transfer({ fromPubkey: V.admin, toPubkey: me.publicKey, lamports: 1 })])));
  const wd = (amount) => C.risk.lpWithdraw(P.risk_controller, { cfg: d.riskCfg, percolator: P.percolator, dex: d.dex, lpPortfolio: A.pool, rcPda: d.rcPda, lpAuth: V.admin, destTok: d.money, mint: d.mint, vault: d.dexVault, tokenProgram: TOKEN_PROGRAM_ID, market: A.market, amount });
  refused("one signer of three cannot take the pool out", await W.tries(() => W.through(chain, w.ms.admin, w.voters, 1, [wd(U)]))); const money = async () => (await chain.conn.getAccountInfo(d.money, "confirmed")).data.readBigUInt64LE(64), m0 = await money(); await W.through(chain, w.ms.admin, w.voters, 2, [wd(5n * U)]); ok("two of three can (5 USDC out of the pool)", (await money()) - m0 === 5n * U);
  const feed = async () => C.pushfeed.parseFeed((await chain.conn.getAccountInfo(A.feed, "confirmed")).data), pause = (on) => C.pushfeed.setPause(P.push_feed, { signer: V.guardian, feeds: [A.feed], on });
  await W.through(chain, w.ms.guardian, w.voters, 1, [pause(true)]); ok("any one of the three pauses the price", (await feed()).paused); await W.through(chain, w.ms.guardian, [w.voters[2]], 1, [pause(false)]); ok("and starts it again", !(await feed()).paused);
  await W.send(chain, [C.pushfeed.setPause(P.push_feed, { signer: w.pausers[0].publicKey, feeds: [A.feed], on: true })], [w.pausers[0]], { payer: w.pausers[0] }); ok("a pause key pauses", (await feed()).paused); refused("and cannot start it again", await as([C.pushfeed.setPause(P.push_feed, { signer: w.pausers[0].publicKey, feeds: [A.feed], on: false })], [w.pausers[0]], w.pausers[0])); await W.through(chain, w.ms.guardian, w.voters, 1, [pause(false)]);
  refused("a pause key pauses once, not twice", await as([C.pushfeed.setPause(P.push_feed, { signer: w.pausers[0].publicKey, feeds: [A.feed], on: true })], [w.pausers[0]], w.pausers[0])); await W.through(chain, w.ms.guardian, w.voters, 1, [C.pushfeed.setPausers(P.push_feed, { guardian: V.guardian, pauser0: w.pausers[0].publicKey, pauser1: w.pausers[1].publicKey })]); const root = C.pushfeed.parseRoot((await chain.conn.getAccountInfo(d.pushRoot, "confirmed")).data); ok("until one of the three arms it again", root.armed0 && root.armed1);
  await W.through(chain, w.ms.admin, w.voters, 2, [C.relay.setHalt(P.feed_relay, { cfg: A.relayCfg, guardian: V.admin, halt: true })]); ok("the admin multisig halts the market", C.relay.parseRelayCfg((await chain.conn.getAccountInfo(A.relayCfg, "confirmed")).data).halt === 1); await W.through(chain, w.ms.admin, w.voters, 2, [C.relay.setHalt(P.feed_relay, { cfg: A.relayCfg, guardian: V.admin, halt: false })]);
}, ["clean"]);

part("trade", "a stranger trades on the market that was made", async () => {
  const w = clean?.w; if (!w) return ok("needs the clean run", false); const { d } = w, { P, A } = d, t = Keypair.generate(), pfl = Keypair.generate(), rent = (n) => chain.conn.getMinimumBalanceForRentExemption(n), pool = { program: P.risk_controller, cfg: d.riskCfg, percolator: P.percolator, dex: d.dex, market: A.market, lpPortfolio: A.pool, rcPda: d.rcPda }, tok = getAssociatedTokenAddressSync(d.mint, t.publicKey);
  await W.send(chain, [SystemProgram.transfer({ fromPubkey: chain.bank.publicKey, toPubkey: t.publicKey, lamports: SOL }), createAssociatedTokenAccountIdempotentInstruction(chain.bank.publicKey, tok, t.publicKey, d.mint), createTransferInstruction(chain.usdc, tok, chain.bank.publicKey, 30n * U)], []);
  await W.send(chain, [...C.orders.prepareSeatIxs(pool, { wallet: t.publicKey, payer: t.publicKey, lamports: await rent(C.orders.SEAT_SIZE) }), C.core.createProgramAccount({ payer: t.publicKey, account: pfl.publicKey, programId: P.percolator, space: C.core.PORTFOLIO_SIZE, lamports: await rent(C.core.PORTFOLIO_SIZE) }), C.orders.openSeat(pool, { wallet: t.publicKey, portfolio: pfl.publicKey, key: t.publicKey, keyEnd: 1n << 60n }), C.orders.seatRecord(pool, { payer: t.publicKey, portfolio: pfl.publicKey })], [pfl], { payer: t });
  await W.send(chain, [C.core.depositCollateral(P.percolator, { dex: d.dex, mint: d.mint, vault: d.dexVault, portfolio: pfl.publicKey, depositor: t.publicKey, sourceToken: tok, amount: 30n * U })], [], { payer: t }); const stop = W.robots(w); await sleep(4000);
  const read = async (k) => (await chain.conn.getAccountInfo(k, "confirmed")).data, seat = C.orders.deriveSeat(P.risk_controller, d.riskCfg, t.publicKey)[0], crank = () => C.relay.crank(P.feed_relay, { cfg: A.relayCfg, market: A.market, source: A.feed, relayPda: d.oracleAuth, percolator: P.percolator, root: d.relayRoot, pool: { cfg: d.riskCfg, lpPortfolio: A.pool } });
  const order = async (buys, qty, reduceOnly) => { const slot = BigInt(await chain.conn.getSlot("confirmed")), s = C.orders.parseSeat(pool, t.publicKey, seat, await chain.conn.getAccountInfo(seat, "confirmed")), px = BigInt(Math.round(w.solUsd * 1e6)), o = { seat, seq: s.seq, qty, worst: buys ? px * 2n : px / 2n, buys, reduceOnly, madeSlot: slot, lastSlot: slot + 40n }, holds = async (k) => C.core.parsePortfolio(await read(k)).legs.length > 0;
    const time = await chain.conn.getBlockTime(await chain.conn.getSlot("confirmed")), fresh = []; for (const k of [pfl.publicKey, A.pool]) if (await holds(k)) fresh.push(C.orders.fresh(pool, k));
    // Core and the pool both ask for a price of this moment, so the crank goes with it. The Ed25519 check stands where the order servers put it
    const ixs = [C.orders.signOrderIx(t, o), ...fresh, C.orders.fastFill(pool, { seat, portfolio: pfl.publicKey, relayCfg: A.relayCfg, relayRoot: d.relayRoot, pusherSet: A.set, source: A.feed, quotes: [0, 1].map((i) => ({ keyIdx: i, key: w.pushers[i].publicKey, price: px })), capUsd: 40n * U, seenSlot: slot, time })];
    return W.tries(() => W.sendRaw(chain, ixs, [w.pushers[0], w.pushers[1]], w.pushers[0])); };
  const cr = await W.tries(() => W.send(chain, [crank()], [])); const size = async () => { const x = C.core.parsePortfolio(await read(pfl.publicKey)).legs[0]; return x ? x.rawBasis : 0n; };
  const o1 = await order(true, 80_000n, false); ok("a stranger buys 0.08 SOL (about 5 USD) from the pool", o1 === "LANDED" && (await size()) === 80_000n, `${o1}; crank ${cr}`); const over = await order(true, 900_000n, false); ok("0.9 SOL (54 USD) is more than the pool takes", over !== "LANDED", over);
  await sleep(1500); await W.tries(() => W.send(chain, [crank()], [])); const o2 = await order(false, (1n << 64n) - 1n, true); ok("and closes it", o2 === "LANDED" && (await size()) === 0n, o2); await stop();
  const left = C.core.parsePortfolio(await read(pfl.publicKey)).capital, b0 = (await read(tok)).readBigUInt64LE(64); const o3 = await W.tries(() => W.send(chain, C.orders.seatWithdraw(pool, { wallet: t.publicKey, portfolio: pfl.publicKey, holds: false, dest: tok, mint: d.mint, vault: d.dexVault, tokenProgram: TOKEN_PROGRAM_ID, amount: left }), [], { payer: t })); ok("and takes the money home", o3 === "LANDED" && (await read(tok)).readBigUInt64LE(64) - b0 === left, `30.00 in, ${(Number(left) / 1e6).toFixed(2)} out`);
  const v = await W.cli(w, ["verify", "--state", w.state, "--node", chain.url, "--node", node2.url]); ok("after all of that verify still finds code, keys and limits right", v.code === 0, said(v));
}, ["roles"]);

part("fix", "a larger fix goes in through the upgrade multisig", async () => {
  const w = clean?.w; if (!w) return ok("needs the clean run", false); const { d } = w, n = "push_feed", file = Buffer.concat([readFileSync(join(process.env.PROGRAMS, `${n}.so`)), Buffer.alloc(12_000)]); file[file.length - 1] = 1; // the same program in a longer file: another hash, the same behaviour
  const buf = Keypair.generate(), k = w.setup, rent = await chain.conn.getMinimumBalanceForRentExemption(L.BUFFER_HEAD + file.length); await W.send(chain, L.makeBuffer({ payer: k.publicKey, buffer: buf.publicKey, length: file.length, rent, has: 0 }), [buf], { payer: k });
  const { Nodes, Sender } = await import("../lib/chain.mjs"), nodes = new Nodes([chain.url, node2.url]); await L.fillBuffer({ sender: new Sender({ nodes, key: k, journal: join(w.dir, "fix.jsonl"), microLamports: 0 }), nodes, buffer: buf.publicKey, file, label: "larger file", log: () => {}, gapMs: 4 });
  const V = d.vaults.upgrade, up = L.upgrade({ programData: d.programData[n], program: d.P[n], buffer: buf.publicKey, spill: k.publicKey, authority: V }); await W.send(chain, [L.setBufferAuthority(buf.publicKey, k.publicKey, V)], [], { payer: k });
  const now = async () => L.parseProgramData(await chain.conn.getAccountInfo(d.programData[n], "confirmed")); const early = await W.tries(() => W.through(chain, w.ms.upgrade, w.voters, 2, [up])); ok("two signatures alone do not do it, the waiting time counts", early !== "LANDED", early);
  // mainnet's rules since SIMD-0433: an upgrade with a longer file makes the program's room itself; the rent comes out of the upload account
  const size = (await now()).bytes.length, bill = await chain.conn.getMinimumBalanceForRentExemption(L.DATA_HEAD + file.length) - await balance(d.programData[n]), buffered = await balance(buf.publicKey);
  const last = await W.tries(() => W.through(chain, w.ms.upgrade, w.voters, 2, [up], { wait: 12 })); ok(`after the wait the larger file goes in (${size} -> ${file.length} bytes)`, last === "LANDED" && L.hashOf((await now()).bytes, file.length) === sha256(file) && (await now()).authority.equals(V), `${last}; the program's rent grew by ${sol(bill)} SOL, out of the ${sol(buffered)} SOL of the upload account`);
  const stop = W.robots(w), a0 = C.pushfeed.parseFeed((await chain.conn.getAccountInfo(d.A.feed, "confirmed")).data).aggCount; await sleep(6000); await stop(); ok("the price goes on with the new file", C.pushfeed.parseFeed((await chain.conn.getAccountInfo(d.A.feed, "confirmed")).data).aggCount > a0); const v = await W.cli(w, ["verify", "--state", w.state, "--node", chain.url, "--node", node2.url]); ok("verify notices that the code is not the plan's any more", v.code === 1 && /push_feed: code/.test(v.text));
}, ["trade"]);

part("gate", "mainnet stays shut without an approval", async () => {
  const w = await world("gate"), args = (o) => W.runArgs(w, { a: node2.url, ...o }), sends = () => node2.mode.sends, s0 = sends(), b0 = await balance(w.setup.publicKey); w.nodeB = node2.url.replace("127.0.0.1", "localhost"); // two names for it: one host twice is refused before the approval is looked for
  node2.mode.now = "mainnet"; no("a node that says it is mainnet: no approval, no run", await W.cli(w, args()), "no-approval"); no("one host twice", await W.cli(w, args({ b: node2.url })), "two-nodes"); no("an approval file that is not there", await W.cli(w, ["run", ...args().slice(1), "--approval", join(w.dir, "none.json")]), "no-approval"); node2.mode.now = "pass";
  // the gate on this practice chain, forced; the approvals name this chain, so they are worth nothing anywhere else
  const plan = planHash(W.planOf(w)), today = new Date().toISOString().slice(0, 10), good_ = { approves: APPROVES, by: "the rehearsal", chain: chain.genesis, plan, date: today, costSol: 3.6, costUsdc: 200 }, f = join(w.dir, "practice-approval.json"), withIt = async (o) => { writeFileSync(f, JSON.stringify({ ...good_, ...o })); return W.cli(w, [...args({ minutes: 0 }), "--ask-anyway", "--approval", f]); };
  no("an approval of yesterday", await withIt({ date: "2026-01-01" }), "approval-other-day"); no("an approval of another plan", await withIt({ plan: "0".repeat(64) }), "approval-other-plan"); no("an approval of another chain", await withIt({ chain: "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d" }), "approval-other-chain"); no("an approval without a cost", await withIt({ costSol: undefined }), "approval-no-cost"); no("an approval of less than it costs", await withIt({ costSol: 0.5 }), "approval-too-little"); no("an approval of less USDC", await withIt({ costUsdc: 100 }), "approval-too-little");
  ok("through all of that nothing was sent", sends() === s0 && (await balance(w.setup.publicKey)) === b0); no("look has nothing to show before code and roles stand", await W.cli(w, ["look", "--state", w.state, "--node", chain.url, "--node", node2.url]), "wrong-code"); const yes = await withIt({}); ok("the right one lets it go on (here: to the point where the signers are needed)", yes.code === 75 && /approved by the rehearsal/.test(yes.text), said(yes));
  const look = await W.cli(w, ["look", "--state", w.state, "--node", chain.url, "--node", node2.url]); ok("look, on a signer's computer, knows the first proposal", look.code === 0 && look.text.includes('IS "price-set"') && look.text.includes("1 open, 0 not from this plan"), look.text.split("\n").filter((l) => /proposal|open/.test(l)).map((l) => l.slice(10, 90)).join(" | "));
});

part("keys", "wrong keys, wrong files, wrong multisigs: refused before anything is sent", async () => {
  const w = await world("keys"), s0 = node2.mode.sends, b0 = await balance(w.setup.publicKey), args = (o) => W.runArgs(w, { a: node2.url, ...o }), other = Keypair.generate(), ms = w.ms;
  no("another set-up key", await W.cli(w, args({ key: W.save(join(w.dir, "other.json"), other) })), "wrong-key"); no("no key file", await W.cli(w, args({ key: join(w.dir, "none.json") })), "no-key");
  { const f = join(w.state, "keys", "market.json"), was = readFileSync(f); writeFileSync(f, JSON.stringify([...other.secretKey])); no("an account's key was changed", await W.cli(w, args()), "wrong-key"); writeFileSync(f, was); }
  { const fs = await import("node:fs"), p = join(w.dir, "files"); fs.mkdirSync(p); for (const n of PROGRAMS) fs.copyFileSync(join(process.env.PROGRAMS, `${n}.so`), join(p, `${n}.so`)); const b = readFileSync(join(p, "launcher.so")); b[4000] ^= 1; writeFileSync(join(p, "launcher.so"), b); no("one bit of one program file is wrong", await W.cli(w, args({ programs: p })), "wrong-file"); }
  const variant = async (what, code, edit, sets = ms) => { const v = { ...w, dir: join(w.dir, code + Math.random().toString(36).slice(2, 7)) }; const fs = await import("node:fs"); fs.mkdirSync(v.dir); v.state = join(v.dir, "state"); const s = structuredClone(w.settings); edit(s, sets); writeFileSync(join(v.dir, "settings.json"), JSON.stringify(s)); const n = await W.newPlan(v); if (n.code !== 0) return ok(what, n.text.includes(`(${code})`), said(n)); return no(what, await W.cli(v, W.runArgs(v, { a: node2.url })), code); };
  await variant("the vault's address in the place of the multisig's", "not-a-multisig", (s) => { s.roles.admin.multisig = w.d.vaults.admin.toBase58(); }); await variant("a wallet in the place of the guardian multisig", "not-a-multisig", (s) => { s.roles.guardian.multisig = w.voters[0].publicKey.toBase58(); });
  await variant("a voter who is not in the multisig", "wrong-multisig", (s) => { s.roles.upgrade.voters[2] = other.publicKey.toBase58(); }); await variant("the upgrade multisig waits less than the settings say", "wrong-multisig", (s) => { s.roles.upgrade.timeLockSeconds = 86_400; }); await variant("the guardian needs another number of signatures", "wrong-multisig", (s) => { s.roles.guardian.threshold = 2; });
  const [unsigned, spy, noHelper] = [await W.makeMultisig(chain, { voters: w.voters, threshold: 1, sign: false }), await W.makeMultisig(chain, { voters: w.voters, threshold: 1, helper: other.publicKey }), await W.makeMultisig(chain, { voters: w.voters, threshold: 2 })];
  await variant("a multisig that has never signed", "never-signed", (s) => { s.roles.guardian.multisig = unsigned.toBase58(); }); await variant("a stranger may propose in the multisig", "wrong-multisig", (s) => { s.roles.guardian.multisig = spy.toBase58(); }); await variant("the set-up key is not in the admin multisig", "no-helper", (s) => { s.roles.admin.multisig = noHelper.toBase58(); });
  await variant("money with other decimals (wrapped SOL)", "wrong-mint", (s) => { s.mint = "So11111111111111111111111111111111111111112"; }); await variant("one signature for the admin", "weak-multisig", (s) => { s.roles.admin.threshold = 1; }); await variant("a price key that is also a signer", "key-twice", (s) => { s.roles.pushers[0] = s.roles.admin.voters[0]; });
  { const f = join(w.state, "plan.json"), fs = await import("node:fs"), was = readFileSync(f, "utf8"), p = JSON.parse(was); p.programs.launcher.sha256 = "11".repeat(32); fs.chmodSync(f, 0o600); writeFileSync(f, JSON.stringify(p)); no("somebody changed a hash in the plan", await W.cli(w, args()), "plan-changed"); writeFileSync(f, was); }
  ok("through all of that nothing was sent", node2.mode.sends === s0 && (await balance(w.setup.publicKey)) === b0);
});

part("nodes", "a node that lies, sleeps or is away", async () => {
  const w = await world("nodes"), b0 = await balance(w.setup.publicKey); node2.mode.now = "down"; no("the second node is away", await W.cli(w, W.runArgs(w)), "node-silent"); node2.mode.now = "behind"; no("the second node is 1000 slots behind", await W.cli(w, W.runArgs(w)), "node-behind"); node2.mode.now = "mainnet"; no("the two nodes are on different chains", await W.cli(w, W.runArgs(w)), "nodes-differ"); node2.mode.now = "pass"; ok("nothing was sent", (await balance(w.setup.publicKey)) === b0);
  node2.mode.program = w.d.programData.risk_controller.toBase58(); node2.mode.now = "code"; const r = await W.cli(w, W.runArgs(w)); no("one node shows other code for one program: it stops before the roots", r, "nodes-differ"); const roots = await chain.conn.getMultipleAccountsInfo([w.d.relayRoot, w.d.pushRoot]); ok("no root was made", roots.every((a) => a === null)); const pd = L.parseProgramData(await chain.conn.getAccountInfo(w.d.programData.percolator)); ok("and the upgrade key has not moved", pd.authority.equals(w.setup.publicKey));
  node2.mode.now = "pass"; const g = await W.cli(w, W.runArgs(w, { minutes: 0 })); ok("when the node is right again it goes on from there", g.code === 75 && !/deploy percolator/.test(g.text) && /price relay: registrar/.test(g.text), said(g));
});

part("sol", "too little SOL", async () => {
  const w = await world("sol", { sol: 1 }), b0 = await balance(w.setup.publicKey); const r = await W.cli(w, W.runArgs(w)); no("too little from the start: refused, nothing sent, and it says how much is missing", r, "too-little-sol"); ok("not a lamport is gone", (await balance(w.setup.publicKey)) === b0); const more = Number(r.text.match(/send ([\d.]+) SOL more/)?.[1] ?? 0);
  await W.send(chain, [SystemProgram.transfer({ fromPubkey: chain.bank.publicKey, toPubkey: w.setup.publicKey, lamports: Math.ceil(more * SOL) + 1000 })], []); await full(w); const drain = (async () => { for (;;) { const a = await chain.conn.getAccountInfo(w.d.programData.feed_relay, "processed"); if (a) break; await sleep(40); } const b = await balance(w.setup.publicKey); return W.tries(() => W.send(chain, [SystemProgram.transfer({ fromPubkey: w.setup.publicKey, toPubkey: chain.bank.publicKey, lamports: b - 60_000_000 })], [w.setup])); })();
  const mid = await W.cli(w, W.runArgs(w)); const d_ = await drain; ok("the SOL is taken away in the middle: it stops", mid.code === 1, `${d_}; ${said(mid)}`); const back = await W.cli(w, W.runArgs(w)); no("the next start says how much is missing", back, "too-little-sol"); const need_ = Number(back.text.match(/send ([\d.]+) SOL more/)?.[1] ?? 0);
  await W.send(chain, [SystemProgram.transfer({ fromPubkey: chain.bank.publicKey, toPubkey: w.setup.publicKey, lamports: Math.ceil(need_ * SOL) + 1000 })], []); const e = await W.cli(w, W.runArgs(w)); await w.stop(); ok("with exactly that much it goes on to the end", e.code === 0, said(e));
});

part("names", "names that are taken, and strangers who are first", async () => {
  const gift = (k, lamports) => W.send(chain, [SystemProgram.transfer({ fromPubkey: chain.bank.publicKey, toPubkey: k, lamports })], []);
  { const w = await world("name-data"); await gift(w.d.programData.percolator, 1_000_000); no("somebody paid to the first program's data address: that name is dead", await W.cli(w, W.runArgs(w)), "used-name"); }
  { const w = await world("name-prog"), old = W.planOf(clean.w), f = join(w.state, "plan.json"), fs = await import("node:fs"), p = W.planOf(w); p.programs.percolator.id = old.programs.percolator.id; fs.copyFileSync(join(clean.w.state, "keys", "program_percolator.json"), join(w.state, "keys", "program_percolator.json")); fs.chmodSync(f, 0o600); writeFileSync(f, JSON.stringify(p)); no("the program address of an earlier set-up", await W.cli(w, W.runArgs(w)), "wrong-authority"); }
  const w = await world("strangers"), { d } = w; for (const k of [d.P.launcher, d.relayRoot, d.pushRoot, d.dex, d.dexVault, d.A.set, d.A.feed, d.A.market, d.A.launcherCfg, d.A.relayCfg, d.A.pool, d.riskCfg, d.bufPool, d.seat, C.risk.deriveTakerRec(d.P.risk_controller, d.riskCfg, d.A.seatPortfolio)[0]]) await gift(k, 1_000_000);
  await full(w); const dex = (async () => { for (;;) { const a = await chain.conn.getAccountInfo(d.programData.risk_controller, "processed"); if (a) break; await sleep(100); } await sleep(1500); const ixs = C.risk.makeDexIxs(d.P.risk_controller, { percolator: d.P.percolator, mint: d.mint, payer: chain.bank.publicKey, tokenProgram: TOKEN_PROGRAM_ID, lamports: 1 }); return W.tries(() => W.send(chain, [ixs[1]], [])); })();
  const r = await W.cli(w, W.runArgs(w)); await w.stop(); ok("a stranger paid to 15 of our addresses and took the first step of the exchange: the set-up goes through", r.code === 0, `the stranger's step: ${await dex}; ${said(r)}`);
}, ["clean"]);

part("people", "signers, robots and money that are not as they should be", async () => {
  const w = await world("people"), { d } = w; await full(w, { yes: (i) => i !== 2, pay: false }); w.solUsd = 603; const wrong = await W.cli(w, W.runArgs(w)); // proposal 1 was the test, 2 is the price set
  no("the signers refuse the price set", wrong, "signers-said-no"); no("the next run does not ask again by itself", await W.cli(w, W.runArgs(w)), "signers-said-no"); const p = await W.cli(w, W.runArgs(w, { more: ["--again", "price-set"] })); no("asked again and signed; then the robots say 603 USD for a SOL: no market", p, "wrong-price"); ok("there is no market account", (await chain.conn.getAccountInfo(d.A.market)) === null);
  w.solUsd = 60.3; let m; for (let n = 0; n < 12; n++) { await sleep(5000); m = await W.cli(w, W.runArgs(w, { minutes: 0.2 })); if (m.code === 75) break; } ok("the price is right again; it waits for the money and says where to", m.code === 75 && /\(money\)/.test(m.text) && m.text.includes(d.money.toBase58()), said(m));
  const two = [W.cli(w, W.runArgs(w, { minutes: 0.3 })), (async () => { await sleep(1500); return W.cli(w, W.runArgs(w, { minutes: 0.3 })); })()], [, second] = await Promise.all(two); no("two runs at the same time", second, "runs-already"); await W.payUsdc(w, 200);
  const stranger = await W.proposeIxs(chain, w.ms.admin, w.voters[2], [createTransferInstruction(d.money, chain.usdc, d.vaults.admin, 200n * U)]); const look = await W.cli(w, ["look", "--state", w.state, "--node", chain.url, "--node", node2.url]); ok("look: a proposal that is not from the plan is named", look.code === 1 && look.text.includes(`proposal ${stranger}: NOT FROM THIS PLAN`), look.text.split("\n").filter((l) => /proposal|open/.test(l)).map((l) => l.slice(10, 80)).join(" | "));
  await w.stop();
});

const kills = async (name, mode) => {
  const w = await world(name, { sol: 4 }), before = await balance(w.setup.publicKey), file = join(w.dir, "killed.txt"); await full(w); let runs = 0, killed = 0, r; const seconds = Date.now();
  for (; runs < 90; runs++) { r = await W.cli(w, W.runArgs(w), { kill: true, env: { KILL_MODE: mode, KILL_FILE: file } }); if (r.signal === "SIGKILL") { killed++; continue; } break; }
  await w.stop(); const names = existsSync(file) ? readFileSync(file, "utf8").trim().split("\n") : []; ok(`killed ${{ before: "just before", sent: "right after sending, not knowing", in: "right after it landed, at", piece: "in the middle of an upload, at", step: "between two steps, at" }[mode]} each of ${names.length} points: the set-up ends READY`, r.code === 0 && killed === names.length && killed > 0, `${killed} kills, ${((Date.now() - seconds) / 1000).toFixed(0)} s; ${said(r)}`); out(`     killed at: ${names.map((n) => n.slice(mode.length + 1)).join(", ")}`);
  if (r.code === 0) { const gone = before - await balance(w.setup.publicKey); spentBy.push([name, gone]); const noted = Number(JSON.parse(readFileSync(join(w.state, "sheet.json"))).spentLamports); ok("what the runs counted together is what is gone", noted === gone, `${sol(noted)} SOL`); }
};
for (const m of ["before", "sent", "in", "piece", "step"]) part(`kill-${m}`, `killed: ${m}`, () => kills(`kill-${m}`, m));
part("kill-random", "killed at random moments", async () => {
  const w = await world("kill-random"); await full(w); let r, killed = 0; for (let n = 0; n < 60; n++) { const p = W.cli(w, W.runArgs(w)), after = 900 + Math.random() * (n < 40 ? 6000 : 60_000), t = setTimeout(() => { if (w.child.exitCode === null) w.child.kill("SIGKILL"); }, after); r = await p; clearTimeout(t); if (r.signal === "SIGKILL") killed++; else break; }
  await w.stop(); ok("killed at random moments: the set-up ends READY", r.code === 0 && killed > 5, `${killed} kills; ${said(r)}`);
});

const todo = parts.filter((p) => !only.length || only.includes(p.id)), done = new Map(), most = Number(process.env.ATONCE ?? 2); let busy = 0, port = 18990; const queue = [], turn = () => new Promise((r) => { queue.push(r); next(); }), next = () => { while (busy < most && queue.length) { busy++; queue.shift()(); } };
for (const p of todo) done.set(p.id, (async () => {
  await Promise.all(p.after.map((id) => done.get(id))); await turn(); const started = clock(), store = { lines: [], node2: await W.secondNode(chain, port++) };
  await here.run(store, async () => { try { await p.f(); } catch (e) { ok(`${p.id} ran to its end`, false, String(e.stack ?? e).slice(0, 700)); } });
  await store.node2.stop(); print(`\n## ${p.id}: ${p.title} (from ${started} to ${clock()})\n${store.lines.join("\n")}`); busy--; next();
})());
await Promise.all(done.values());
if (clean && spentBy.length) { print("\n## what the kills cost"); for (const [n, x] of spentBy) ok(`${n}: ${sol(x)} SOL, ${sol(x - clean.spent)} against the clean run`, Math.abs(x - clean.spent) < 5_000_000); }
print(`\n${good} right, ${bad.length} wrong${bad.length ? `: ${bad.join("; ")}` : ""} (${clock()})`); await chain.stop(); process.exit(bad.length ? 1 : 0);
