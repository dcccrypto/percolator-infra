/**
 * The three alarms on a practice chain with mainnet's rules (the set-up's own), after the set-up has run to its end.
 * A quiet day must not ring. Each planted fault must. MAINNET=<fetch-mainnet's folder> node alarms/test/chain.mjs OUT
 *
 * Planted in two ways. Roles, proposals, uploads, upgrades and pauses are REAL transactions on the chain. A vault that holds less
 * than the books cannot be made with the real program, so it is planted in one node's answer: that node says one atom less.
 */
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { appendFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Keypair, SystemProgram } from "@solana/web3.js";
import { createAssociatedTokenAccountIdempotentInstruction, createTransferInstruction, getAssociatedTokenAddressSync, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import * as W from "../../rehearse/world.mjs";
import * as C from "../../clients/lean-clients.mjs";
import * as L from "../../lib/loader.mjs";
import { derive } from "../../lib/plan.mjs";
import { Nodes, Sender } from "../../lib/chain.mjs";
import { record } from "../record.mjs";
import { makeWatcher } from "../watch.mjs";
import { makeDeadman } from "../deadman.mjs";
import { readJson, writeJson } from "../lib/ring.mjs";

process.env.PROGRAMS ??= join(W.HERE, "..", "programs");
const out = resolve(process.argv[2] ?? "alarms-out"), dir = join(out, "watch"), U = 1_000_000n, { sleep } = W;
mkdirSync(out, { recursive: true });
let good = 0; const bad = [];
const say = (s) => { console.log(s); appendFileSync(join(out, "alarms.txt"), `${s}\n`); };
const ok = (what, yes, why = "") => { if (yes) good++; else bad.push(what); say(`${yes ? "ok   " : "WRONG"} ${what}${why ? `: ${why}` : ""}`); return yes; };

/** a node that hands everything on and can lie: `lie(method, params, result)` changes an answer; `down` says nothing */
async function liar(url, port) {
  const mode = { lie: null, down: false };
  const server = createServer((q, r) => { let body = ""; q.on("data", (x) => { body += x; }); q.on("end", async () => {
    if (mode.down) return q.socket.destroy();
    try {
      const asked = JSON.parse(body), answer = await (await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body })).json();
      if (mode.lie && !Array.isArray(asked) && answer.result !== undefined) mode.lie(asked.method, asked.params, answer.result);
      r.setHeader("content-type", "application/json"); r.end(JSON.stringify(answer));
    } catch (e) { r.statusCode = 502; r.end(e.message); }
  }); });
  await new Promise((r) => server.listen(port, "127.0.0.1", r));
  return { mode, url: `http://127.0.0.1:${port}`, stop: () => new Promise((r) => { server.closeAllConnections(); server.close(r); }) };
}
/** changes the bytes of one account in whatever answer carries it */
const forge = (key, edit) => (method, params, result) => {
  const change = (a) => { if (!a) return; const d = Buffer.from(a.data[0], "base64"); edit(d); a.data[0] = d.toString("base64"); };
  if (method === "getMultipleAccounts") params[0].forEach((k, i) => { if (k === key) change(result.value[i]); });
  if (method === "getProgramAccounts") for (const x of result.value) if (x.pubkey === key && x.account.data[0]) change(x.account);
};

const chain = await W.startChain(join(out, "chain"), { port: Number(process.env.PORT ?? 18899) });
const second = await liar(chain.url, 19800);
let stopRobots = null, stopSigners = null, watcherProcess = null;
try {
  // ---------- the set-up, as the rehearsal runs it ----------
  const w = await W.makeWorld(chain, join(out, "world"));
  const made = await W.newPlan(w); if (made.code !== 0) throw new Error(made.text);
  stopRobots = W.robots(w); stopSigners = W.signers(w); await W.payUsdcAt(w, 200);
  const run = await W.cli(w, W.runArgs(w)); await stopSigners(); stopSigners = null;
  writeFileSync(join(out, "setup-run.txt"), run.text);
  if (run.code !== 0) throw new Error(`the set-up ended with ${run.code}; the signer robot said: ${w.signerError ?? "nothing"}\n${run.text.slice(-2500)}`);
  const d = derive(W.planOf(w)), { P, A } = d, dex = d.dex.toBase58(), vault = d.dexVault.toBase58();

  // ---------- record, then watch ----------
  const urls = [chain.url, second.url];
  const rec = await record({ dir, plan: join(w.state, "plan.json"), urls, say: () => {} });
  ok("record: both nodes agree, nothing is open", rec.open.length === 0, `${Object.keys(rec.expected).length} facts`);
  const rung = [], plug = { ring: async (a) => (rung.push(a), null) };
  const watcher = await makeWatcher({ dir, urls, plug, check: { vault: { waitMs: 500 }, change: { rehash: 3 } } });
  let now = Date.now();
  /** one pass, a minute later on the alarms' own clock */
  const pass = async () => { await sleep(900); now += 60_000; const r = await watcher.pass(now); return { ...r, keys: r.findings.map((f) => f.key), text: r.findings.map((f) => `${f.title}: ${f.text}`).join(" | ") }; };
  /** alarm 1 as for a large exchange: the list and the vault of one slot, on a real validator */
  const forced = async (url, memory) => { const { checkVault } = await import("../lib/vault.mjs"), { Node } = await import("../lib/rpc.mjs"); return checkVault(new Node(url), readJson(join(dir, "watch.json")), memory, { oneCall: 0, waitMs: 200 }); };
  const books = async () => { const { checkVault } = await import("../lib/vault.mjs"), { Node } = await import("../lib/rpc.mjs"); return (await checkVault(new Node(chain.url), readJson(join(dir, "watch.json")), {})).dexes.get(dex); };
  const forgetAll = async () => { for (const a of Object.values(watcher.ringer.open)) writeJson(join(dir, "answers", `${a.id}.json`), { by: "test" }); await pass(); };
  /** after a change of ours: record again, answer what rang: the watcher that runs is quiet, without a new start */
  const settle = async () => { await record({ dir, urls, say: () => {} }); await forgetAll(); };

  // ---------- a stranger who trades ----------
  const t = Keypair.generate(), pfl = Keypair.generate(), rent = (n) => chain.conn.getMinimumBalanceForRentExemption(n), tok = getAssociatedTokenAddressSync(d.mint, t.publicKey);
  const pool = { program: P.risk_controller, cfg: d.riskCfg, percolator: P.percolator, dex: d.dex, market: A.market, lpPortfolio: A.pool, rcPda: d.rcPda };
  const read = async (k) => (await chain.conn.getAccountInfo(k, "confirmed")).data, seat = C.orders.deriveSeat(P.risk_controller, d.riskCfg, t.publicKey)[0];
  const crank = () => W.tries(() => W.send(chain, [C.relay.crank(P.feed_relay, { cfg: A.relayCfg, market: A.market, source: A.feed, relayPda: d.oracleAuth, percolator: P.percolator, root: d.relayRoot, pool: { cfg: d.riskCfg, lpPortfolio: A.pool } })], []));
  const order = async (buys, qty, reduceOnly) => {
    const slot = BigInt(await chain.conn.getSlot("confirmed")), s = C.orders.parseSeat(pool, t.publicKey, seat, await chain.conn.getAccountInfo(seat, "confirmed")), px = BigInt(Math.round(w.solUsd * 1e6));
    const o = { seat, seq: s.seq, qty, worst: buys ? px * 2n : px / 2n, buys, reduceOnly, madeSlot: slot, lastSlot: slot + 40n };
    const time = await chain.conn.getBlockTime(await chain.conn.getSlot("confirmed")), fresh = [];
    for (const k of [pfl.publicKey, A.pool]) if (C.core.parsePortfolio(await read(k)).legs.length > 0) fresh.push(C.orders.fresh(pool, k));
    const ixs = [C.orders.signOrderIx(t, o), ...fresh, C.orders.fastFill(pool, { seat, portfolio: pfl.publicKey, relayCfg: A.relayCfg, relayRoot: d.relayRoot, pusherSet: A.set, source: A.feed, quotes: [0, 1].map((i) => ({ keyIdx: i, key: w.pushers[i].publicKey, price: px })), capUsd: 40n * U, seenSlot: slot, time })];
    return W.tries(() => W.sendRaw(chain, ixs, [w.pushers[0], w.pushers[1]], w.pushers[0]));
  };
  const size = async () => C.core.parsePortfolio(await read(pfl.publicKey)).legs[0]?.rawBasis ?? 0n;
  const deposit = (amount) => W.send(chain, [C.core.depositCollateral(P.percolator, { dex: d.dex, mint: d.mint, vault: d.dexVault, portfolio: pfl.publicKey, depositor: t.publicKey, sourceToken: tok, amount })], [], { payer: t });

  // ---------- 1. a quiet day ----------
  say("\n## a quiet day");
  const first = await books();
  ok("the books of the launch add up to the vault, to the atom", first.books === first.holds && first.books === 200n * U, `books ${first.books}, vault ${first.holds}, ${first.markets.size} market(s), ${first.portfolios} portfolios`);
  {
    let trading = true; const seen = [], large = [], memory = {};
    const watching = (async () => { while (trading) { seen.push(await pass()); large.push(await forced(chain.url, memory)); } })();
    await W.send(chain, [SystemProgram.transfer({ fromPubkey: chain.bank.publicKey, toPubkey: t.publicKey, lamports: 1e9 }), createAssociatedTokenAccountIdempotentInstruction(chain.bank.publicKey, tok, t.publicKey, d.mint), createTransferInstruction(chain.usdc, tok, chain.bank.publicKey, 40n * U)], []);
    await W.send(chain, [...C.orders.prepareSeatIxs(pool, { wallet: t.publicKey, payer: t.publicKey, lamports: await rent(C.orders.SEAT_SIZE) }), C.core.createProgramAccount({ payer: t.publicKey, account: pfl.publicKey, programId: P.percolator, space: C.core.PORTFOLIO_SIZE, lamports: await rent(C.core.PORTFOLIO_SIZE) }), C.orders.openSeat(pool, { wallet: t.publicKey, portfolio: pfl.publicKey, key: t.publicKey, keyEnd: 1n << 60n }), C.orders.seatRecord(pool, { payer: t.publicKey, portfolio: pfl.publicKey })], [pfl], { payer: t });
    await deposit(30n * U);
    await sleep(3000); await crank();
    const bought = await order(true, 80_000n, false); await sleep(2000); await crank();
    const sold = await order(false, (1n << 64n) - 1n, true);
    const left = C.core.parsePortfolio(await read(pfl.publicKey)).capital;
    const home = await W.tries(() => W.send(chain, C.orders.seatWithdraw(pool, { wallet: t.publicKey, portfolio: pfl.publicKey, holds: false, dest: tok, mint: d.mint, vault: d.dexVault, tokenProgram: TOKEN_PROGRAM_ID, amount: left }), [], { payer: t }));
    // somebody makes the vault a present
    await W.send(chain, [createTransferInstruction(chain.usdc, d.dexVault, chain.bank.publicKey, 5n)], []);
    trading = false; await watching; seen.push(await pass(), await pass());
    ok("a stranger deposits, buys, closes and takes the money home while the watcher looks", bought === "LANDED" && sold === "LANDED" && home === "LANDED", `${bought}, ${sold}, ${home}`);
    ok(`QUIET DAY: ${seen.length} passes, nothing rang`, seen.length >= 5 && seen.every((r) => r.keys.length === 0 && r.healthy) && rung.length === 0, seen.flatMap((r) => r.keys).slice(0, 5).join(" ") || "no finding");
    const told = large.filter((r) => r.unsure.length === 0).length;
    ok("read as a large exchange, with trading going on: nothing rings, and books and vault of one moment are had", large.every((r) => r.findings.length === 0) && told * 2 >= large.length && told > 0, `${told} of ${large.length} looks were of one slot`);
    const after = await books();
    ok("after the trades the books are within a few atoms of the vault", after.holds >= after.books && after.holds - after.books < 100n, `books ${after.books}, vault ${after.holds}`);
  }

  // ---------- 2. alarm 1 ----------
  say("\n## alarm 1: the vault holds less than the books say");
  {
    const have = await books(), short = have.books - 1n;
    second.mode.lie = forge(vault, (b) => b.writeBigUInt64LE(short, 64));
    let r = await pass();
    ok("one node shows the vault one atom short: it rings", r.keys.includes(`vault:short:${dex}`) && rung.some((a) => /LESS THAN THE BOOKS/.test(a.title)), r.text.slice(0, 200));
    ok("and says: the first step, that only node 2 sees it, and that the exchange is ours", /^First: .*ONLY node 2 says so.*OUR exchange/s.test(rung.at(-1).text), rung.at(-1).text.slice(0, 420));
    const big = await forced(second.url, {});
    ok("read as a large exchange it rings too", big.findings.some((f) => f.key === `vault:short:${dex}`) && big.unsure.length === 0, big.findings.map((f) => f.key).join(" "));
    const n = rung.length; now += 120_000; await pass();
    ok("nobody answers: it rings again", rung.length > n);
    for (const a of Object.values(watcher.ringer.open)) writeJson(join(dir, "answers", `${a.id}.json`), { by: "test" });
    const m = rung.length; await pass(); await pass();
    ok("answered: quiet", rung.length === m);
    now += 3_600_000; await pass();
    ok("an hour later it still stands: it rings again", rung.length === m + 1);
    second.mode.lie = null; await forgetAll(); await pass();
    ok("put right and answered: closed", Object.keys(watcher.ringer.open).length === 0);
    second.mode.lie = forge(A.market.toBase58(), (b) => b.writeBigUInt64LE(b.readBigUInt64LE(392) + 6n, 392));
    r = await pass();
    ok("a market's loss buffer recorded higher than the vault has: it rings", r.keys.includes(`vault:short:${dex}`), r.text.slice(0, 200));
    second.mode.lie = null; await forgetAll(); await pass();
  }

  // ---------- 3. alarm 2, with real transactions ----------
  say("\n## alarm 2: programs, proposals, buffers, roles");
  {
    const has = (r, re) => r.keys.some((k) => re.test(k));
    await W.send(chain, [C.pushfeed.setPause(P.push_feed, { signer: w.pausers[0].publicKey, on: true, feeds: [A.feed] })], [w.pausers[0]]);
    let r = await pass();
    ok("a pause key pauses the price: it rings", has(r, /^changed:SOL price: paused:/) && has(r, /^changed:price program: armed0:/), r.keys.join(" "));
    await W.through(chain, w.ms.guardian, w.voters, 1, [C.pushfeed.setPause(P.push_feed, { signer: d.vaults.guardian, on: false, feeds: [A.feed] })]);
    await settle();
    r = await pass(); ok("unpaused and recorded again: quiet", r.keys.length === 0, r.keys.join(" "));

    await W.through(chain, w.ms.guardian, w.voters, 1, [C.pushfeed.lowerCap(P.push_feed, { feed: A.feed, set: A.set, signer: d.vaults.guardian, capUsd: 30n * U })]);
    r = await pass();
    ok("one guardian signature lowers the cap: it rings", has(r, /^changed:SOL price: capUsd:/) && has(r, /^changed:multisig guardian: proposals made:/), r.keys.join(" "));
    await settle();

    // an upload, then a proposal with one signature, then with two, then it runs
    const name = "push_feed", file = Buffer.concat([readFileSync(join(process.env.PROGRAMS, `${name}.so`)), Buffer.alloc(3_000)]); file[file.length - 1] = 1;
    const k = w.setup, V = d.vaults.upgrade, buf = Keypair.generate();
    await W.send(chain, [SystemProgram.transfer({ fromPubkey: chain.bank.publicKey, toPubkey: k.publicKey, lamports: 3e9 })], []);
    await W.send(chain, L.makeBuffer({ payer: k.publicKey, buffer: buf.publicKey, length: file.length, rent: await chain.conn.getMinimumBalanceForRentExemption(L.BUFFER_HEAD + file.length), has: 0 }), [buf], { payer: k });
    const nodes = new Nodes([chain.url, second.url]);
    await L.fillBuffer({ sender: new Sender({ nodes, key: k, journal: join(out, "upload.jsonl"), microLamports: 0 }), nodes, buffer: buf.publicKey, file, label: "larger file", log: () => {}, gapMs: 4 });
    await W.send(chain, [L.setBufferAuthority(buf.publicKey, k.publicKey, V)], [], { payer: k });
    r = await pass();
    ok("an upload is left for the upgrade multisig, nothing proposed: it rings", r.keys.includes(`buffer:${buf.publicKey.toBase58()}`), r.keys.join(" "));
    const i = await W.proposeIxs(chain, w.ms.upgrade, w.voters[0], [L.upgrade({ programData: d.programData[name], program: P[name], buffer: buf.publicKey, spill: k.publicKey, authority: V })]);
    r = await pass();
    ok("an upgrade is proposed: it rings, and says which program", r.keys.includes(`proposal:upgrade:${i}:Active`) && /UPGRADES push_feed/.test(r.text), r.text.slice(0, 250));
    await W.vote(chain, w.ms.upgrade, i, w.voters[0]); await W.vote(chain, w.ms.upgrade, i, w.voters[1]);
    r = await pass();
    ok("two have signed: it rings again, as signed and waiting", r.keys.includes(`proposal:upgrade:${i}:Approved`) && r.rang.some((a) => /SIGNED and waiting/.test(a.title)), r.keys.join(" "));
    ok("and says until when it can be cancelled, by how many", /may run from 20\d\d-.*only CANCEL stops it now, by 2 signers/.test(r.text), r.text.slice(0, 300));
    await sleep(13_500); await W.execute(chain, w.ms.upgrade, i, w.voters[0]);
    r = await pass();
    ok("the upgrade runs: the program changed, and it rings", has(r, /^changed:program push_feed: code sha256:/) && has(r, /^changed:program push_feed: last changed in slot:/), r.keys.join(" "));
    await settle();
    r = await pass(); ok("recorded again: quiet", r.keys.length === 0, r.keys.join(" "));

    const spare = Keypair.generate();
    await W.configure(chain, w.ms.admin, w.voters, 2, [{ __kind: "RemoveMember", oldMember: w.voters[2].publicKey }, { __kind: "AddMember", newMember: { key: spare.publicKey, permissions: { mask: 7 } } }]);
    r = await pass(); ok("a member of the admin multisig is replaced: it rings", has(r, /^changed:multisig admin: members:/), r.keys.join(" "));
    await settle();
    await W.configure(chain, w.ms.admin, w.voters, 2, [{ __kind: "AddSpendingLimit", createKey: Keypair.generate().publicKey, vaultIndex: 0, mint: d.mint, amount: 200n * U, period: 0, members: [w.voters[0].publicKey], destinations: [] }]);
    r = await pass(); ok("a spending limit appears in a multisig: it rings", has(r, /^changed:multisig admin: spending limits:/), r.keys.join(" "));
    await settle();

    await W.through(chain, w.ms.upgrade, w.voters, 2, [L.setAuthority(d.programData.insurance_module, V, spare.publicKey)], { wait: 12 });
    r = await pass(); ok("a program's upgrade key moves away: it rings", has(r, /^changed:program insurance_module: upgrade key:/), r.keys.join(" "));
    await settle();

    // a node that shows other code, while the slot stands
    second.mode.lie = forge(d.programData.risk_controller.toBase58(), (b) => { if (b.length > 5000) b[5000] ^= 1; });
    const seen = []; for (let n = 0; n < 4; n++) seen.push(await pass());
    ok("one node shows other code for a program: it rings within the rehash", seen.some((x) => has(x, /^changed:program risk_controller: code sha256:/)), seen.flatMap((x) => x.keys).slice(0, 3).join(" "));
    second.mode.lie = null; for (let n = 0; n < 4; n++) await pass(); await forgetAll(); await pass();
    ok("put right and answered: nothing open", Object.keys(watcher.ringer.open).length === 0, Object.keys(watcher.ringer.open).join(" "));
  }

  // ---------- 4. what stop 3 can be today (on paper in STOP.md): the feed's cap at 0 ----------
  say("\n## a cap of 0: no new positions, closing and price go on");
  {
    await sleep(3000); await crank();
    await deposit(20n * U);
    const opened = await order(true, 80_000n, false);
    ok("before: the stranger opens a position", opened === "LANDED" && (await size()) === 80_000n, opened);
    await W.through(chain, w.ms.guardian, w.voters, 1, [C.pushfeed.lowerCap(P.push_feed, { feed: A.feed, set: A.set, signer: d.vaults.guardian, capUsd: 0n })]);
    await sleep(2000); await crank();
    const more = await order(true, 20_000n, false);
    ok("one guardian signature sets the cap to 0: more cannot be opened", more !== "LANDED" && (await size()) === 80_000n, more);
    const count = async () => C.pushfeed.parseFeed(await read(A.feed)).aggCount, c0 = await count();
    await sleep(2000); await crank();
    const closed = await order(false, (1n << 64n) - 1n, true);
    ok("the open position closes", closed === "LANDED" && (await size()) === 0n, closed);
    const again = await order(true, 20_000n, false);
    ok("and nothing new opens after it", again !== "LANDED" && (await size()) === 0n, again);
    let c1 = await count();
    for (let n = 0; n < 20 && c1 <= c0; n++) { await sleep(1500); c1 = await count(); } // the robots post every second and a half, not always in time on a small runner
    ok("the price goes on", c1 > c0, `agreements ${c0} to ${c1}${c1 > c0 ? "" : `; the price robots said: ${w.robotError ?? "nothing"}`}`);
    await settle();
  }

  // ---------- 5. blind, and alarm 9 ----------
  say("\n## alarm 9: the watcher is silent");
  {
    second.mode.down = true;
    const seen = []; for (let n = 0; n < 3; n++) seen.push(await pass());
    ok("one node is away: after three passes it rings that it cannot see", seen[1].keys.every((k) => !k.startsWith("blind:")) && seen[2].keys.includes("blind:vault:node 2") && seen[2].healthy, seen[2].keys.join(" "));
    second.mode.down = false; await pass(); await forgetAll(); await pass();

    writeJson(join(dir, "watch.json"), { ...readJson(join(dir, "watch.json")), everySeconds: 2 });
    const beat = join(dir, "beat.json");
    rmSync(beat, { force: true }); // the passes above wrote it with the alarms' own clock
    const start = (node1) => spawn(process.execPath, [fileURLToPath(new URL("../watch.mjs", import.meta.url)), "--dir", dir], { env: { ...process.env, ALARM_NODE_1: node1, ALARM_NODE_2: second.url }, stdio: ["ignore", "ignore", "inherit"] });
    const calls = [], deadman = await makeDeadman({ dir: join(out, "deadman"), beat, maxAgeSeconds: 25, plug: { ring: async (a) => (calls.push(a), null) }, repeatSeconds: 2 });
    const later = async () => { await sleep(35_000); return deadman.pass(); };
    watcherProcess = start(chain.url); await sleep(15_000);
    let quiet = true; for (let n = 0; n < 10; n++) { await sleep(2000); quiet = (await deadman.pass()).findings.length === 0 && Date.now() - (readJson(beat, {}).at ?? 0) < 25_000 && quiet; }
    ok("QUIET: while the watcher runs, its silence alarm does not ring", quiet && calls.length === 0);
    watcherProcess.kill("SIGKILL");
    let r = await later(); ok("the watcher is killed: it rings", r.findings.length === 1 && calls.length === 1, r.findings[0]?.text);
    await sleep(3000); await deadman.pass(); ok("and again, until answered", calls.length === 2);
    writeJson(join(out, "deadman", "answers", `${calls[0].id}.json`), { by: "test" }); await deadman.pass();
    watcherProcess = start(chain.url); await sleep(15_000); await deadman.pass();
    ok("it runs again: closed", Object.keys(deadman.ringer.open).length === 0);
    watcherProcess.kill("SIGKILL"); second.mode.down = true; watcherProcess = start("http://127.0.0.1:1");
    r = await later(); ok("the watcher runs and can see nothing: no heartbeat, it rings", r.findings.length === 1 && watcherProcess.exitCode === null, r.findings[0]?.text);
  }
} catch (e) {
  ok("ran to its end", false, String(e.stack ?? e).slice(0, 1500));
} finally {
  watcherProcess?.kill("SIGKILL"); await stopSigners?.(); await stopRobots?.(); await second.stop(); await chain.stop();
}
say(`\n${good} right, ${bad.length} wrong${bad.length ? `: ${bad.join("; ")}` : ""}`);
process.exit(bad.length ? 1 : 0);
