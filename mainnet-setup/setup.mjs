#!/usr/bin/env node
/**
 * Mainnet set-up of the six programs, one SOL market and every role. README.md says how. Nothing is sent to a chain other than a practice chain on this computer
 * without an approval file that a person wrote (lib/gate.mjs).
 */
import { chmodSync, existsSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, writeFileSync, writeSync, closeSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { Keypair } from "@solana/web3.js";
import { MintLayout, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { Nodes, Rents, Sender, TrialFailed, point } from "./lib/chain.mjs";
import { gate, isPractice } from "./lib/gate.mjs";
import { FRESH, PROGRAMS, checkPlan, checkSettings, derive, makePlan, moneyOf, planHash, readPrograms, sha256 } from "./lib/plan.mjs";
import { MAY, checkMultisig, checkPast, readMultisig } from "./lib/squads.mjs";
import { robotsText } from "./lib/robots.mjs";
import { buildSteps } from "./lib/steps.mjs";
import { addresses, sheet, verify } from "./lib/verify.mjs";
import { Refused, Waiting, need, refuse, sol } from "./lib/words.mjs";

const HERE = dirname(fileURLToPath(import.meta.url)), PROG = JSON.parse(readFileSync(join(HERE, "programs.json"))).programs;
const HELP = `node setup.mjs COMMAND
  new    --settings FILE --state DIR [--robots FILE]             fresh keys, the plan and the price robots' settings; sends nothing
  cost   --state DIR --node URL --node URL                       what is left to do and what it costs; sends nothing
  run    --state DIR --node URL --node URL --key FILE [--approval FILE] [--programs DIR] [--minutes N] [--again PROPOSAL]
  look   --state DIR --node URL --node URL --plan HASH           for signers: is each open proposal what the plan says? sends nothing
  verify --state DIR --node URL --node URL [--sheet FILE]        reads all of it back on both nodes; sends nothing
Exit: 0 done, 1 refused, 75 waiting for a person or a robot (run the same command again), 2 a mistake in the command.`;
const say = (s) => console.log(`${new Date().toISOString().slice(11, 19)}  ${s}`);
const keyFile = (path, what) => { let raw; try { raw = JSON.parse(readFileSync(path, "utf8")); return Keypair.fromSecretKey(Uint8Array.from(raw)); } catch { return refuse("no-key", `${what}: no usable key file at ${path}`); } };
/** whole or not at all, also when the computer stops in the middle */
const put = (path, text, mode = 0o600) => { const t = `${path}.${process.pid}.new`; writeFileSync(t, text, { mode }); chmodSync(t, mode); renameSync(t, path); };

function lock(dir) {
  const f = join(dir, "lock"); for (let n = 0; n < 2; n++) try { const h = openSync(f, "wx", 0o600); writeSync(h, String(process.pid)); closeSync(h); process.on("exit", () => { try { if (readFileSync(f, "utf8") === String(process.pid)) rmSync(f); } catch { /* gone */ } }); return; }
  catch (e) { if (e.code !== "EEXIST") throw e; const pid = Number(readFileSync(f, "utf8")); let alive = false; try { if (pid) { process.kill(pid, 0); alive = true; } } catch { /* it is gone */ } if (alive) refuse("runs-already", `another run (process ${pid}) works on ${dir}`); rmSync(f, { force: true }); }
}
function cmdNew(o) {
  const settings = checkSettings(JSON.parse(readFileSync(need2(o.settings, "--settings"), "utf8"))), dir = resolve(need2(o.state, "--state"));
  need(!existsSync(join(dir, "plan.json")), "plan-exists", `${dir} has a plan already. A plan is never written over.`);
  mkdirSync(join(dir, "keys"), { recursive: true, mode: 0o700 }); chmodSync(dir, 0o700); chmodSync(join(dir, "keys"), 0o700);
  const one = (n) => { const f = join(dir, "keys", `${n}.json`); if (!existsSync(f)) put(f, JSON.stringify([...Keypair.generate().secretKey])); return keyFile(f, n).publicKey.toBase58(); };
  const programs = Object.fromEntries(PROGRAMS.map((n) => [n, one(`program_${n}`)])); PROGRAMS.forEach((n) => one(`buffer_${n}`));
  const plan = makePlan(settings, Object.fromEntries(FRESH.map((n) => [n, one(n)])), programs, PROG, o.robots === undefined ? undefined : JSON.parse(readFileSync(resolve(o.robots), "utf8")));
  { const age = Date.now() - Date.parse(plan.priceLag.day); need(age > -86_400_000 && age < 31 * 86_400_000, "no-measurement", `priceLag.day is ${plan.priceLag.day}: the measurement has to be of the last 30 days`); }
  put(join(dir, "plan.json"), `${JSON.stringify(plan, null, 2)}\n`, 0o400);
  put(join(dir, "robots.settings.json"), robotsText(plan)); say(`the price robots get ${join(dir, "robots.settings.json")}, all three the same file; their approval names its sha256 ${sha256(Buffer.from(robotsText(plan)))}`);
  say(`plan ${planHash(plan)} is in ${join(dir, "plan.json")}. Keep the folder private until the programs are deployed: who knows an address before can spoil it.`);
}
const need2 = (v, what) => { if (v === undefined) { console.error(`${what} is missing\n\n${HELP}`); process.exit(2); } return v; };
const readPlan = (dir) => { let p; try { p = JSON.parse(readFileSync(join(dir, "plan.json"), "utf8")); } catch { refuse("no-plan", `there is no plan in ${dir}; make one with \`new\``); }
  checkPlan(p); for (const n of PROGRAMS) need(p.programs[n].sha256 === PROG[n].sha256 && p.programs[n].bytes === PROG[n].bytes, "plan-changed", `the plan's ${n} is not the reviewed file of programs.json`); return p; };
const readKeys = (dir, plan) => { const out = {}; for (const [n, want] of [...PROGRAMS.map((n) => [`program_${n}`, plan.programs[n].id]), ...FRESH.map((n) => [n, plan.accounts[n]]), ...PROGRAMS.map((n) => [`buffer_${n}`, null])]) { out[n] = keyFile(join(dir, "keys", `${n}.json`), n); need(!want || out[n].publicKey.toBase58() === want, "wrong-key", `the key file ${n}.json is not the plan's ${n}`); } return out; };

/** all that must be true before anything is sent, on every start. `naming`: `look` names a stranger's signed proposal in the admin multisig itself */
async function look1({ nodes, plan, d, genesis, steps }, naming = false) {
  need(genesis === plan.genesis, "wrong-chain", `the plan is for chain ${plan.genesis}, the nodes are on ${genesis}`);
  for (const [mint, ad] of await nodes.each([d.mint, d.adapter], "USDC and the adapter's stand-in")) { need(mint && mint.owner.equals(TOKEN_PROGRAM_ID) && mint.data.length === MintLayout.span, "wrong-mint", `${plan.mint} is not a token of the classic token program`); need(mint.data[44] === 6, "wrong-mint", `${plan.mint} has ${mint.data[44]} decimals, USDC has 6`);
  need(ad?.executable, "wrong-adapter", `the stand-in for the oracle adapter, ${plan.adapterStandIn}, is no program on this chain`); }
  const three = await nodes.both([d.multisig.upgrade, d.multisig.admin, d.multisig.guardian], "multisigs"), all = {};
  for (const [i, n] of ["upgrade", "admin", "guardian"].entries()) { const ms = readMultisig(three[i], d.multisig[n], n); checkMultisig(ms, plan.roles[n], n, n === "admin" ? d.setupKey : null); all[n] = ms; }
  // once the market stands it has an hour to get its price and its pool: from then on nothing that the signers do for themselves stops the rest
  if (!naming && await steps.find((s) => s.id === "market").done().catch(() => false)) return all;
  for (const n of ["upgrade", "admin", "guardian"]) await checkPast(nodes, d.multisig[n], all[n], n, n === "admin" ? naming ? () => true : steps.ours : () => false);
  return all;
}
/** the most that can still be spent: rent of what is missing, and the fees */
async function costs({ steps, plan }) {
  let rent = 0, txs = 0, left = []; for (const s of steps) { let done; try { done = await s.done(); } catch (e) { if (e instanceof Refused && e.code !== "not-a-multisig") throw e; done = false; /* `cost` may be asked before the multisigs are made; `run` has looked at them before */ } if (!done) { const more = await s.left(); rent += more; txs += s.txs; if (s.rent || s.txs) left.push({ ...s, rent: more }); } }
  const priority = (plan.microLamports * 400_000) / 1e6, writes = left.reduce((a, s) => a + (s.txs > 20 ? s.txs : 0), 0), other = txs - writes; // a write asks for 6,000 units, any other transaction for 400,000 at most
  return { lamports: BigInt(Math.ceil(rent + writes * (5_000 + (plan.microLamports * 6_000) / 1e6) * 1.1 + other * (30_000 + priority))), rent, left };
}
async function open(o, { withKey }) {
  const dir = resolve(need2(o.state, "--state")), plan = readPlan(dir), nodes = new Nodes(o.node ?? []), genesis = await nodes.genesis((g) => isPractice(g, o.node)), d = derive(plan);
  const key = withKey ? keyFile(resolve(need2(o.key, "--key")), "the set-up key") : { publicKey: d.setupKey }; need(key.publicKey.toBase58() === plan.setupKey, "wrong-key", `the set-up key file is ${key.publicKey.toBase58()}, the plan says ${plan.setupKey}`);
  const keys = withKey ? readKeys(dir, plan) : Object.fromEntries(["set", ...FRESH, ...PROGRAMS.flatMap((n) => [`program_${n}`, `buffer_${n}`])].map((n) => [n, { publicKey: d.setupKey }]));
  const files = withKey ? readPrograms(resolve(o.programs ?? join(HERE, "programs")), PROG) : Object.fromEntries(PROGRAMS.map((n) => [n, { length: PROG[n].bytes }]));
  await nodes.startAt(d.setupKey); const rents = await new Rents(nodes).load(), sender = new Sender({ nodes, key, journal: join(dir, "journal.jsonl"), microLamports: plan.microLamports });
  const minutes = o.minutes === undefined ? 60 : Number(o.minutes); if (!(minutes >= 0)) need2(undefined, "a number after --minutes");
  const x = { nodes, sender, plan, d, keys, files, rents, log: say, minutes, again: o.again ?? [], gapMs: isPractice(genesis, o.node) ? 4 : 50 }; x.steps = buildSteps(x); return { ...x, dir, genesis, key };
}

const tell = (rows) => { for (const r of rows) if (!r.ok || r.moved) say(`${r.ok ? "moved since the first day" : "WRONG"}: ${r.group}, ${r.what}: ${r.got}, ${r.ok ? "planned" : "wanted"} ${r.want}`); };
async function cmdRun(o) {
  const dir = resolve(need2(o.state, "--state")); readPlan(dir); lock(dir);
  const x = await open(o, { withKey: true }), { nodes, plan, d, steps } = x, hash = planHash(plan), money = moneyOf(plan);
  // before the multisigs: a run without an approval learns nothing more than that
  const asked = { genesis: x.genesis, urls: o.node, approvalPath: o.approval, hash, costUsdc: money.all, alwaysAsk: !!o["ask-anyway"] }; gate({ ...asked, costLamports: 0n });
  await look1(x);
  // what was spent is counted from the chain, over all runs together, before anything can refuse: the approval's limit holds however often this is started
  const spentFile = join(dir, "start.json"), { sender } = x; let start = existsSync(spentFile) ? JSON.parse(readFileSync(spentFile, "utf8")) : { spent: "0", cursor: await nodes.startAt(d.setupKey) };
  const book = async () => { const r = await sender.spentSince(start.cursor); start = { spent: String(BigInt(start.spent) + r.spent), cursor: r.cursor }; put(spentFile, JSON.stringify(start)); }; await book();
  const have = await nodes.balance(d.setupKey);
  const c = await costs(x), spent = BigInt(start.spent);
  const ok = gate({ ...asked, costLamports: spent + c.lamports });
  if (c.left.some((l) => l.id !== "set-up key leaves")) { const me = (await x.desk.read()).members.find((k) => k.key.equals(d.setupKey)); need(me && me.permissions.mask === (MAY.initiate | MAY.execute), "no-helper", `the set-up key ${d.setupKey.toBase58()} must stand in the admin multisig with the rights to propose and to execute, and without a vote. If a signer has executed "set-up-key-leaves" before its time: let the admin multisig add the key again with those two rights, run again, and sign that one proposal once more.`); }
  say(ok.practice ? "practice chain on this computer" : `approved by ${ok.by} for ${ok.date}: at most ${sol(ok.most)}`);
  say(`plan ${hash.slice(0, 16)}; ${c.left.length} steps left, up to ${sol(c.lamports)} (${sol(c.rent)} of it rent); the set-up key has ${sol(have)}`);
  need(have >= c.lamports, "too-little-sol", () => `the set-up key ${d.setupKey.toBase58()} has ${sol(have)}, the rest of the set-up needs up to ${sol(c.lamports)}: send ${sol(c.lamports - have)} more. Nothing was sent.`);
  if (!ok.practice) sender.until = Date.parse(`${ok.date}T00:00:00Z`) + 86_400_000; // asked before every transaction
  let worked = false; // something was made in this run: the set-up ends now, and its money has to be all there
  for (const s of steps) {
    for (let n = 0; ; n++) {
      if (await s.done()) { if (n > 0) say(`   done: ${s.title}`); break; }
      if (n === 0) say(`-> ${s.title}`);
      if (n >= 4) refuse("step-stuck", `"${s.title}" was sent ${n} times and is still not there`);
      if (!ok.practice) { const more = BigInt(await s.left()); need(BigInt(start.spent) + more <= ok.most, "approval-used-up", () => `${sol(start.spent)} are spent; the next step would go over the approved ${sol(ok.most)}`); }
      try { await s.todo(); } catch (e) { if (!(e instanceof TrialFailed)) throw e; say(`   ${e.message}`); if (n >= 3) throw e; }
      if (s.txs > 0) worked = true; await book(); point(`step ${s.id}`);
    }
  }
  const rows = await verify(x, { first: worked }), bad = rows.filter((r) => !r.ok), cost = `Spent by the set-up key: ${sol(start.spent)}.`;
  put(join(dir, "SHEET.md"), sheet({ plan, d, rows, cost, chain: x.genesis }), 0o644); put(join(dir, "sheet.json"), JSON.stringify({ chain: x.genesis, plan: hash, spentLamports: start.spent, addresses: addresses(d), rows }, null, 1), 0o644);
  tell(rows); need(bad.length === 0, "check-failed", `${bad.length} of ${rows.length} checks are wrong; see ${join(dir, "SHEET.md")}`);
  say(`READY. ${rows.length} checks right on both nodes. ${cost} Sheet: ${join(dir, "SHEET.md")}`);
}
async function cmdCost(o) { const x = await open(o, { withKey: false }), c = await costs(x); for (const s of c.left) say(`${sol(s.rent)}  ${s.title}`); say(`up to ${sol(c.lamports)}, ${sol(c.rent)} of it rent. For the approval: costSol ${(Math.ceil(Number(c.lamports) / 1e7 * 1.1) / 100).toFixed(2)} (a tenth more, for restarts), costUsdc ${Number(moneyOf(x.plan).all) / 1e6}. The set-up key has ${sol(await x.nodes.balance(x.d.setupKey))}. Plan ${planHash(x.plan)}`); }
async function cmdLook(o) {
  const want = need2(o.plan, "--plan (the hash in the approval)"), x = await open(o, { withKey: false }), hash = planHash(x.plan); need(want === hash, "approval-other-plan", `this folder's plan is ${hash}, you were told ${want}. Sign nothing.`);
  await look1(x, true); x.desk.both = true; const names = await x.steps.lookAt(), ms = await x.desk.read(); let count = 0, odd = 0;
  for (const p of (await x.desk.find(() => true)).reverse()) { if (["None", "Executed", "Rejected", "Cancelled"].includes(p.state) || p.stale) continue; count++; const hit = names.find(([, f]) => f(p.account)); if (!hit) odd++;
    say(hit ? `proposal ${p.index}: IS "${hit[0]}", ${p.yes} of ${ms.threshold} signatures` : `proposal ${p.index}: NOT FROM THIS PLAN. ${!["Active", "Draft"].includes(p.state) ? "It is signed already, and any member can execute it: cancel it." : "Do not sign it."}`); }
  say(`${count} open, ${odd} not from this plan`); if (count && !odd) say("Approve them, and do not press execute: the set-up does that itself, in the right order."); if (odd) process.exitCode = 1;
}
async function cmdVerify(o) { const x = await open(o, { withKey: false }), rows = await verify(x), bad = rows.filter((r) => !r.ok); if (o.sheet) writeFileSync(resolve(o.sheet), sheet({ plan: x.plan, d: x.d, rows, chain: x.genesis })); tell(rows); need(bad.length === 0, "check-failed", `${bad.length} of ${rows.length} checks are wrong`); say(`${rows.length} checks right on both nodes`); }

const cmd = process.argv[2], CMDS = { new: cmdNew, cost: cmdCost, run: cmdRun, look: cmdLook, verify: cmdVerify };
if (!CMDS[cmd]) { console.log(HELP); process.exit(cmd ? 2 : 0); }
let o; try { o = parseArgs({ args: process.argv.slice(3), options: { settings: { type: "string" }, robots: { type: "string" }, state: { type: "string" }, node: { type: "string", multiple: true }, key: { type: "string" }, programs: { type: "string" }, approval: { type: "string" }, minutes: { type: "string" }, sheet: { type: "string" }, plan: { type: "string" }, again: { type: "string", multiple: true }, "ask-anyway": { type: "boolean" } } }).values; } catch (e) { console.error(`${e.message}\n\n${HELP}`); process.exit(2); }
try { await CMDS[cmd](o); } catch (e) {
  if (e instanceof Waiting) { say(`WAITING (${e.code}): ${e.message}`); process.exit(75); }
  if (e instanceof Refused) { say(`REFUSED (${e.code}): ${e.message}`); process.exit(1); }
  let text = e instanceof TrialFailed ? `${e.message}\nLook at the reason, then run the same command again: it goes on from here.` : String(e?.stack ?? e); for (const u of o.node ?? []) text = text.replaceAll(u, "NODE"); say(`STOPPED: ${text}`); process.exit(1);
}
process.exit(process.exitCode ?? 0);
