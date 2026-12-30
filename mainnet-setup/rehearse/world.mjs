/** A practice chain with mainnet's rules (its feature set, its Squads, its USDC), the people and robots of the set-up, and a second node that can lie. */
import { execFile, spawn } from "node:child_process";
import { createServer } from "node:http";
import { existsSync, mkdirSync, openSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ComputeBudgetProgram, Connection, Keypair, PublicKey, SystemProgram, TransactionMessage, VersionedTransaction } from "@solana/web3.js";
import { createAssociatedTokenAccountIdempotentInstruction, createTransferInstruction } from "@solana/spl-token";
import * as C from "../clients/lean-clients.mjs";
import { GENESIS, MEMO, SCHEMA, SQUADS, derive, sha256, vaultOf } from "../lib/plan.mjs";
import { DATA_HEAD } from "../lib/loader.mjs";
import { MAY, squads as S } from "../lib/squads.mjs";
import { accountsOf } from "../lib/verify.mjs";
import * as RK from "./sol-robot-kit.mjs";

export const HERE = dirname(fileURLToPath(import.meta.url)), SETUP = join(HERE, "..", "setup.mjs"), USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const save = (f, k) => { writeFileSync(f, JSON.stringify([...k.secretKey]), { mode: 0o600 }); return f; };
const U = 1_000_000n;

export async function startChain(dir, { port = 18899, from = process.env.MAINNET } = {}) {
  const facts = JSON.parse(readFileSync(join(from, "facts.json")));
  mkdirSync(dir, { recursive: true }); const bank = Keypair.generate(), usdc = Keypair.generate().publicKey, b = Buffer.alloc(165);
  new PublicKey(USDC).toBuffer().copy(b, 0); bank.publicKey.toBuffer().copy(b, 32); b.writeBigUInt64LE(100_000n * U, 64); b[108] = 1;
  writeFileSync(join(dir, "bank-usdc.json"), JSON.stringify({ pubkey: usdc.toBase58(), account: { lamports: 2_039_280, data: [b.toString("base64"), "base64"], owner: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", executable: false, rentEpoch: 0, space: 165 } }));
  // mainnet's rent came down by switches that work only at the start of an epoch: here they wait from the beginning, and the first epoch is short
  const waiting = ["rent6iVy6PDoViPBeJ6k5EJQrkj62h7DPyLbWGHwjrC", "4a6f7o7iTcA8hRDCrPLkSatnt5Ykxiu36wo5p1Tt12wC", "61BtM7BkDEE8Yq5fskEVAQT9mYA8qCejJWoLe5apqg81", "rntCigrTppP5JdZz7K8TyN9sMzLdAcXp8SejYpVpX6D"].flatMap((id) => { const f = join(dir, `${id}.json`); writeFileSync(f, JSON.stringify({ pubkey: id, account: { lamports: 1_000_000, data: [Buffer.alloc(9).toString("base64"), "base64"], owner: "Feature111111111111111111111111111111111111", executable: false, rentEpoch: 0, space: 9 } })); return ["--deactivate-feature", id, "--account", id, f]; });
  const config = PublicKey.findProgramAddressSync([Buffer.from("multisig"), Buffer.from("program_config")], SQUADS)[0].toBase58(), log = openSync(join(dir, "validator.log"), "w");
  const child = spawn(process.env.VALIDATOR ?? "solana-test-validator", ["--ledger", join(dir, "ledger"), "--reset", "--quiet", "--bind-address", "127.0.0.1", "--rpc-port", `${port}`, "--faucet-port", `${port + 5}`, "--gossip-port", `${port + 6}`, "--dynamic-port-range", `${port + 10}-${port + 40}`,
    "--mint", bank.publicKey.toBase58(), "--limit-blockstore-size", "400000", ...facts.inactive.flatMap((f) => ["--deactivate-feature", f.id]), ...waiting, "--slots-per-epoch", "64", "--upgradeable-program", SQUADS.toBase58(), join(from, "squads.so"), "none", "--account", config, join(from, "squads-config.json"), "--account", USDC, join(from, "usdc.json"), "--account", usdc.toBase58(), join(dir, "bank-usdc.json")], { stdio: ["ignore", log, log] });
  const url = `http://127.0.0.1:${port}`, conn = new Connection(url, "confirmed"); let dead = false; child.on("exit", () => { dead = true; });
  for (let n = 0; n < 160; n++) { if (dead) throw new Error(`the validator stopped: ${readFileSync(join(dir, "validator.log"), "utf8").slice(-600)}`); try { if ((await conn.getSlot("finalized")) > 0) break; } catch { /* not yet */ } await sleep(500); }
  for (let n = 0; (await conn.getMinimumBalanceForRentExemption(1000)) !== facts.rentOf1000; n++) { if (n > 200) throw new Error(`rent of 1000 bytes: ${await conn.getMinimumBalanceForRentExemption(1000)} here, ${facts.rentOf1000} on mainnet`); await sleep(300); }
  return { dir, facts, url, conn, bank, usdc, genesis: await conn.getGenesisHash(), stop: () => new Promise((r) => { if (dead) return r(); child.on("exit", r); child.kill("SIGINT"); setTimeout(() => child.kill("SIGKILL"), 8000); }) };
}
export async function send(chain, ixs, signers, { payer = chain.bank, cu = 1_000_000 } = {}) {
  const { blockhash } = await chain.conn.getLatestBlockhash("confirmed"), tx = new VersionedTransaction(new TransactionMessage({ payerKey: payer.publicKey, recentBlockhash: blockhash, instructions: [ComputeBudgetProgram.setComputeUnitLimit({ units: cu }), ...ixs] }).compileToV0Message());
  tx.sign([...new Map([payer, ...signers].map((k) => [k.publicKey.toBase58(), k])).values()]); const sig = await chain.conn.sendTransaction(tx, { skipPreflight: false, preflightCommitment: "confirmed", maxRetries: 5 });
  for (let n = 0; n < 200; n++) { const s = (await chain.conn.getSignatureStatuses([sig])).value[0]; if (s?.err) throw new Error(JSON.stringify(s.err)); if (s && s.confirmationStatus !== "processed") return sig; await sleep(200); } throw new Error("did not land");
}
export const tries = async (f) => { try { await f(); return "LANDED"; } catch (e) { const l = (e.logs ?? e.transactionLogs ?? []).join(" "), t = `${e.message} ${l}`; return (t.match(/custom program error: (0x[0-9a-f]+)/)?.[1] && `error ${parseInt(t.match(/custom program error: (0x[0-9a-f]+)/)[1], 16)}`) ?? t.replace(/\s+/g, " ").slice(0, 160); } };

export async function makeMultisig(chain, { voters, threshold, timeLock = 0, helper, votersMay = 7, sign = true, signWait = true, vaultIndex = 0 }) {
  const key = Keypair.generate(), ms = S.getMultisigPda({ createKey: key.publicKey })[0], cfg = S.getProgramConfigPda({})[0], pc = S.accounts.ProgramConfig.fromAccountInfo(await chain.conn.getAccountInfo(cfg))[0];
  const members = [...voters.map((k, i) => ({ key: k.publicKey, permissions: { mask: i === 0 ? 7 : votersMay } })), ...(helper ? [{ key: helper, permissions: { mask: MAY.initiate | MAY.execute } }] : [])];
  await send(chain, [S.instructions.multisigCreateV2({ treasury: pc.treasury, createKey: key.publicKey, creator: chain.bank.publicKey, multisigPda: ms, configAuthority: null, threshold, members, timeLock, rentCollector: null })], [key]);
  if (sign) { // the signers try it once, as they have to on mainnet
    const v = vaultOf(ms, vaultIndex), [a] = voters; await send(chain, [SystemProgram.transfer({ fromPubkey: chain.bank.publicKey, toPubkey: v, lamports: 2_000_000 })], []);
    const i = await proposeIxs(chain, ms, a, [SystemProgram.transfer({ fromPubkey: v, toPubkey: chain.bank.publicKey, lamports: 1_000_000 })], vaultIndex); for (const k of voters.slice(0, threshold)) await vote(chain, ms, i, k); if (signWait) await sleep(timeLock * 1000 + 1500); await execute(chain, ms, i, a);
  }
  return ms;
}
export async function nextIndex(chain, ms) { return BigInt(S.accounts.Multisig.fromAccountInfo(await chain.conn.getAccountInfo(ms, "confirmed"))[0].transactionIndex.toString()) + 1n; }
export async function proposeIxs(chain, ms, by, ixs, vaultIndex = 0) { const i = await nextIndex(chain, ms), v = vaultOf(ms, vaultIndex); await send(chain, [S.instructions.vaultTransactionCreate({ multisigPda: ms, transactionIndex: i, creator: by.publicKey, rentPayer: chain.bank.publicKey, vaultIndex, ephemeralSigners: 0, transactionMessage: new TransactionMessage({ payerKey: v, recentBlockhash: PublicKey.default.toBase58(), instructions: ixs }) }), S.instructions.proposalCreate({ multisigPda: ms, creator: by.publicKey, rentPayer: chain.bank.publicKey, transactionIndex: i })], [by]); return i; }
export const vote = (chain, ms, i, by, yes = true) => send(chain, [S.instructions[yes ? "proposalApprove" : "proposalReject"]({ multisigPda: ms, transactionIndex: BigInt(i), member: by.publicKey })], [by]);
export const execute = async (chain, ms, i, by, signers = []) => send(chain, [(await S.instructions.vaultTransactionExecute({ connection: chain.conn, multisigPda: ms, transactionIndex: BigInt(i), member: by.publicKey })).instruction], [by, ...signers]);
/** a change of the multisig itself: propose and sign; `run: false` leaves it signed and waiting */
export async function configure(chain, ms, voters, threshold, actions, { run = true } = {}) { const i = await nextIndex(chain, ms), by = voters[0]; await send(chain, [S.instructions.configTransactionCreate({ multisigPda: ms, transactionIndex: i, creator: by.publicKey, rentPayer: chain.bank.publicKey, actions }), S.instructions.proposalCreate({ multisigPda: ms, creator: by.publicKey, rentPayer: chain.bank.publicKey, transactionIndex: i })], [by]); for (const k of voters.slice(0, threshold)) await vote(chain, ms, i, k); if (run) await runConfig(chain, ms, i, by, actions); return i; }
export const runConfig = (chain, ms, i, by, actions = []) => send(chain, [S.instructions.configTransactionExecute({ multisigPda: ms, transactionIndex: BigInt(i), member: by.publicKey, rentPayer: by.publicKey, spendingLimits: actions.filter((a) => a.createKey).map((a) => S.getSpendingLimitPda({ multisigPda: ms, createKey: a.createKey })[0]) })], [by]);
/** some payments under one number, signed by `threshold`; the first `run` of them are done */
export async function batch(chain, ms, voters, threshold, ixs, run) {
  const i = await nextIndex(chain, ms), [by] = voters, at = { multisigPda: ms, batchIndex: i, vaultIndex: 0, rentPayer: chain.bank.publicKey }; await send(chain, [S.instructions.batchCreate({ ...at, creator: by.publicKey }), S.instructions.proposalCreate({ multisigPda: ms, creator: by.publicKey, rentPayer: chain.bank.publicKey, transactionIndex: i, isDraft: true })], [by]);
  for (const [n, one] of ixs.entries()) await send(chain, [S.instructions.batchAddTransaction({ ...at, member: by.publicKey, transactionIndex: n + 1, ephemeralSigners: 0, transactionMessage: new TransactionMessage({ payerKey: vaultOf(ms), recentBlockhash: PublicKey.default.toBase58(), instructions: [one] }) })], [by]);
  await send(chain, [S.instructions.proposalActivate({ multisigPda: ms, transactionIndex: i, member: by.publicKey })], [by]); for (const k of voters.slice(0, threshold)) await vote(chain, ms, i, k);
  for (let n = 1; n <= run; n++) await send(chain, [(await S.instructions.batchExecuteTransaction({ connection: chain.conn, multisigPda: ms, member: by.publicKey, batchIndex: i, transactionIndex: n })).instruction], [by]); return i;
}
export const proposalOf = async (chain, ms, i) => { const p = S.accounts.Proposal.fromAccountInfo(await chain.conn.getAccountInfo(S.getProposalPda({ multisigPda: ms, transactionIndex: BigInt(i) })[0], "confirmed"))[0]; return `${p.status.__kind}, ${p.approved.length} signed`; };
/** all of it by the multisig: propose, sign, wait, do */
export async function through(chain, ms, voters, threshold, ixs, { wait = 0, signers = [] } = {}) { const i = await proposeIxs(chain, ms, voters[0], ixs); for (const k of voters.slice(0, threshold)) await vote(chain, ms, i, k); if (wait) await sleep(wait * 1000 + 1500); await execute(chain, ms, i, voters[0], signers); }

/** people, keys and settings of one set-up; the multisigs are made and have signed once */
export async function makeWorld(chain, dir, { solUsd = 60.3, sol = 4, edit = (s) => s, upgradeWait = 12, multisigs = null, microLamports = 0 } = {}) {
  mkdirSync(dir, { recursive: true }); const gen = (n) => Array.from({ length: n }, () => Keypair.generate()), voters = gen(3), pushers = gen(3), pausers = gen(2), setup = Keypair.generate();
  await send(chain, [SystemProgram.transfer({ fromPubkey: chain.bank.publicKey, toPubkey: setup.publicKey, lamports: Math.round(sol * 1e9) }), ...[...pushers, ...pausers, ...voters].map((k) => SystemProgram.transfer({ fromPubkey: chain.bank.publicKey, toPubkey: k.publicKey, lamports: 1e9 }))], []);
  const ms = multisigs ?? Object.fromEntries(await Promise.all([["upgrade", { threshold: 2, timeLock: upgradeWait }], ["admin", { threshold: 2, helper: setup.publicKey }], ["guardian", { threshold: 1 }]].map(async ([n, o]) => [n, await makeMultisig(chain, { voters, ...o })])));
  const v = voters.map((k) => k.publicKey.toBase58()), settings = edit({ schema: SCHEMA, genesis: chain.genesis, setupKey: setup.publicKey.toBase58(), mint: USDC, adapterStandIn: MEMO, pyth: { push: "pythWSnswVUd12oZpeFP8e9CVaEqJg25g1Vtc2biRsT", receiver: "rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ" },
    roles: { upgrade: { multisig: ms.upgrade.toBase58(), threshold: 2, timeLockSeconds: upgradeWait, voters: v }, admin: { multisig: ms.admin.toBase58(), threshold: 2, timeLockSeconds: 0, voters: v }, guardian: { multisig: ms.guardian.toBase58(), threshold: 1, timeLockSeconds: 0, voters: v }, pausers: pausers.map((k) => k.publicKey.toBase58()), pushers: pushers.map((k) => k.publicKey.toBase58()) },
    pushSet: { k: 2, maxAgeSlots: 75, maxAgeSecs: 30, maxFutureSecs: 10, bandBps: 100, confCapBps: 100, addDelaySlots: 216_000 }, feed: { minUsd: 40, maxUsd: 90, capUsd: 200, capNowUsd: 40 }, money: { poolUsd: 130, bufferUsd: 50, seatUsd: 20 }, priceLag: { seconds: 2, hours: 48, day: new Date().toISOString().slice(0, 10), how: "invented for the rehearsal, measured by nobody" }, spreadBps: 100, microLamports });
  writeFileSync(join(dir, "settings.json"), JSON.stringify(settings, null, 2)); const key = save(join(dir, "setup-key.json"), setup), state = join(dir, "state");
  return { chain, dir, state, key, setup, voters, pushers, pausers, ms, settings, solUsd, out: [] };
}
export const planOf = (w) => JSON.parse(readFileSync(join(w.state, "plan.json"), "utf8"));
/** runs setup.mjs as a person would; returns its exit code and words */
export const cli = (w, args, { env = {}, kill = false, seconds = 400 } = {}) => new Promise((r) => { const t0 = Date.now(), c = execFile(process.execPath, [...(kill ? ["--import", join(HERE, "kill-hook.mjs")] : []), SETUP, ...args], { env: { ...process.env, ...env }, timeout: seconds * 1000, maxBuffer: 1e8 }, (e, so, se) => { const text = `${so}${se}`.split("\n").filter((l) => l && !l.startsWith("bigint:") && !/trace-(warnings|deprecation)|Warning:/.test(l)).join("\n"); r({ code: c.exitCode, signal: c.signalCode, text, seconds: (Date.now() - t0) / 1000, last: text.trimEnd().split("\n").at(-1) ?? "" }); }); w.child = c; });
export const newPlan = (w) => cli(w, ["new", "--settings", join(w.dir, "settings.json"), "--state", w.state]);
export const runArgs = (w, o = {}) => ["run", "--state", o.state ?? w.state, "--node", o.a ?? w.chain.url, "--node", o.b ?? w.nodeB ?? w.chain.url, "--key", o.key ?? w.key, "--programs", o.programs ?? w.programs ?? process.env.PROGRAMS, "--minutes", `${o.minutes ?? 3}`, ...(o.more ?? [])];
export async function payUsdc(w, usdAmount) { const d = derive(planOf(w)); await send(w.chain, [createTransferInstruction(w.chain.usdc, d.money, w.chain.bank.publicKey, BigInt(Math.round(usdAmount * 1e6)))], []); }

/** as soon as the vault's USDC account is there (the set-up makes it) */
export const payUsdcAt = async (w, usdAmount) => { const d = derive(planOf(w)); await send(w.chain, [createAssociatedTokenAccountIdempotentInstruction(w.chain.bank.publicKey, d.money, d.vaults.admin, d.mint)], []); await payUsdc(w, usdAmount); };
/** without the compute budget in front: the signed order has to be the first instruction */
export async function sendRaw(chain, ixs, signers, payer) { const { blockhash } = await chain.conn.getLatestBlockhash("confirmed"), tx = new VersionedTransaction(new TransactionMessage({ payerKey: payer.publicKey, recentBlockhash: blockhash, instructions: ixs }).compileToV0Message()); tx.sign(signers); const sig = await chain.conn.sendTransaction(tx, { preflightCommitment: "confirmed" });
  for (let n = 0; n < 200; n++) { const s = (await chain.conn.getSignatureStatuses([sig])).value[0]; if (s?.err) throw new Error(JSON.stringify(s.err)); if (s && s.confirmationStatus !== "processed") return sig; await sleep(200); } throw new Error("did not land"); }
/** what the network took in fees from the set-up key: every transaction it paid for, read from the chain */
export async function feesOf(chain, w) { let sum = 0, before; for (;;) { const l = await chain.conn.getSignaturesForAddress(w.setup.publicKey, { before, limit: 1000 }, "confirmed"); for (let i = 0; i < l.length; i += 100) for (const t of await chain.conn.getTransactions(l.slice(i, i + 100).map((x) => x.signature), { maxSupportedTransactionVersion: 0, commitment: "confirmed" })) if (t && t.transaction.message.staticAccountKeys[0].equals(w.setup.publicKey)) sum += t.meta.fee; if (l.length < 1000) return sum; before = l.at(-1).signature; } }
process.on("exit", () => { for (const c of everyRobot) c.kill("SIGKILL"); }); const everyRobot = new Set();
/** the outside price services, each on a port of its own, as the robot's own tests play them: all say `w.solUsd` */
async function services(w) {
  const serve = (f) => new Promise((done) => { const s = createServer((q, r) => { let b = ""; q.on("data", (x) => { b += x; }); q.on("end", () => { r.setHeader("content-type", "application/json"); r.end(JSON.stringify(f(b))); }); }); s.listen(0, "127.0.0.1", () => done({ url: `http://127.0.0.1:${s.address().port}`, close: () => { s.closeAllConnections(); s.close(); } })); });
  // the pools of a real picture, moved to the price: root of USDC atoms per SOL atom, in 2^-64
  const pools = () => { const root = BigInt(Math.round(Math.sqrt(w.solUsd / 1_000) * 2 ** 40)) << 24n; return Object.fromEntries(Object.entries(RK.pictures.accounts).map(([k, [owner, b64]]) => { const d = Buffer.from(b64, "base64"), o = k === RK.POOLS[0].pool ? 65 : k === RK.POOLS[1].pool ? 253 : null; if (o === null) d.writeBigInt64LE(BigInt(Math.floor(Date.now() / 1000)), 32); else { d.writeBigUInt64LE(root & 0xffffffffffffffffn, o); d.writeBigUInt64LE(root >> 64n, o + 8); } return [k, { owner, data: [d.toString("base64"), "base64"] }]; })); };
  const node = await serve((b) => { const q = JSON.parse(b), a = pools(); return { jsonrpc: "2.0", id: q.id, result: { context: { slot: 5 }, value: q.params[0].map((k) => a[k] ?? null) } }; }), hosts = {}, all = [node];
  for (const id of ["jupiter", "pyth", "coinbase", "kraken", "bitstamp"]) { const s = await serve(() => RK.answer(id, w.solUsd, Date.now(), Math.floor(Date.now() / 400))); all.push(s); hosts[id] = s.url; }
  return { node: `${node.url}/`, hosts, close: () => all.forEach((s) => s.close()) };
}
/** The three price robots, as they run on mainnet: three processes of the robot's own program (rehearse/sol-robot-main.mjs, built from its repository), each in a home of its own, with the settings file of this set-up. Like a service, each is started again when it ends. */
export function robots(w, { who = [0, 1, 2] } = {}) {
  let on = true, out = null; const kids = new Set(), runs = [], dir = join(w.dir, `robots-${(w.robotRuns = (w.robotRuns ?? 0) + 1)}`), put = (f, v) => { mkdirSync(dirname(f), { recursive: true, mode: 0o700 }); writeFileSync(f, typeof v === "string" ? v : JSON.stringify(v, null, 2), { mode: 0o600 }); return f; }, day = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10); w.robotSays = ["", "", ""];
  const done = (async () => {
    while (on) { const d = existsSync(join(w.state, "plan.json")) ? derive(planOf(w)) : null, a = d ? await w.chain.conn.getMultipleAccountsInfo([d.A.set, d.A.feed]).catch(() => []) : []; if (a[1]?.data.length && a[1].data.readUInt32LE(0) !== 0) break; await sleep(1000); } if (!on) return;
    const text = readFileSync(join(w.state, "robots.settings.json"), "utf8"), s = JSON.parse(text), file = put(join(dir, "settings.json"), text); out = await services(w);
    const yes = put(join(dir, "approval.json"), { v: 1, approves: "percolator SOL price robot", cluster: s.cluster, settingsSha256: sha256(Buffer.from(text)), robots: s.robots.map((r) => r.key), mode: "live", licensed: [], by: "the rehearsal", words: "a practice chain", date: day(-1), until: day(30) });
    for (const i of who) { const home = join(dir, s.robots[i].home), h = put(join(home, "home.json"), { v: 1, robot: s.robots[i].name, home: s.robots[i].home, keyFile: "key.json", rpc: [{ url: `${w.chain.url}/` }], poolsNode: { url: out.node }, keyFiles: { jupiter: "jupiter.key", pyth: "pyth.key" }, hosts: out.hosts, healthFile: "health.json" }); put(join(home, "key.json"), JSON.stringify([...w.pushers[i].secretKey])); put(join(home, "jupiter.key"), "PRACTICE"); put(join(home, "pyth.key"), "PRACTICE");
      runs.push((async () => { while (on) { await new Promise((end) => { const c = spawn(process.execPath, [join(HERE, "sol-robot-main.mjs"), "--settings", file, "--approval", yes, "--home", h, "--live"], { cwd: join(HERE, ".."), env: { PATH: process.env.PATH ?? "" } }); kids.add(c); everyRobot.add(c); for (const o of [c.stdout, c.stderr]) o.on("data", (x) => { w.robotSays[i] = (w.robotSays[i] + x).slice(-4000); }); c.on("exit", () => { kids.delete(c); everyRobot.delete(c); end(); }); }); if (on) await sleep(1000); } })()); }
  })();
  return async () => { on = false; await done; for (const c of kids) c.kill("SIGKILL"); await Promise.all(runs); out?.close(); };
}
/** test/finished.json: the accounts of this finished set-up, for the tests that need no chain. Public data only; of the programs only the head, their bytes are in programs/ */
export async function keep(w, file) {
  const d = derive(planOf(w)), list = accountsOf(d), read = async (k, head) => { const a = await w.chain.conn.getAccountInfo(k, "confirmed"); return a && { address: k.toBase58(), owner: a.owner.toBase58(), lamports: a.lamports, executable: a.executable, data: Buffer.from(head ? a.data.subarray(0, DATA_HEAD) : a.data).toString("base64"), size: a.data.length }; }, out = {};
  for (const [n, k] of list) out[n] = await read(k, n.startsWith("d:"));
  for (const m of ["upgrade", "admin", "guardian"]) for (let i = 1n; i < await nextIndex(w.chain, d.multisig[m]); i++) { out[`${m} tx ${i}`] = await read(S.getTransactionPda({ multisigPda: d.multisig[m], index: i })[0]); out[`${m} proposal ${i}`] = await read(S.getProposalPda({ multisigPda: d.multisig[m], transactionIndex: i })[0]); }
  writeFileSync(file, JSON.stringify({ plan: planOf(w), accounts: out }, null, 1));
}
/** what the robots said last, one line each */
export const robotsSaid = (w) => (w.robotSays ?? []).map((t) => t.trimEnd().split("\n").at(-1)?.slice(25, 260)).join(" | ");
/** until all three posts and the price are of the last seconds */
export async function priced(w, seconds = 60) { const d = derive(planOf(w)); for (const end = Date.now() + seconds * 1000; Date.now() < end; await sleep(500)) { const f = C.pushfeed.parseFeed((await w.chain.conn.getAccountInfo(d.A.feed, "confirmed")).data), slot = BigInt(await w.chain.conn.getSlot("confirmed")); if (slot - f.publishSlot < 40n) return true; } return false; }
/** two of three signers, who sign what is open; `yes: false` refuses it */
export function signers(w, { yes = () => true, hold = () => false } = {}) {
  let on = true; const seen = new Set(); const done = (async () => { while (on) { try { const m = S.accounts.Multisig.fromAccountInfo(await w.chain.conn.getAccountInfo(w.ms.admin, "confirmed"))[0]; for (let i = 1; i <= Number(m.transactionIndex); i++) { if (seen.has(i) || hold(i)) continue; const a = await w.chain.conn.getAccountInfo(S.getProposalPda({ multisigPda: w.ms.admin, transactionIndex: BigInt(i) })[0], "confirmed"); if (!a) continue; const p = S.accounts.Proposal.fromAccountInfo(a)[0]; if (p.status.__kind !== "Active") { seen.add(i); continue; }
    const ok = yes(i); for (const k of w.voters.slice(0, 2)) await vote(w.chain, w.ms.admin, i, k, ok); seen.add(i); } } catch (e) { w.signerError = e.message; } await sleep(700); } })();
  return async () => { on = false; await done; };
}
/** a node of its own port that hands everything on, and can lie: `mode.now` = pass | mainnet | code | behind | ahead | forge | busy | few (no getProgramAccounts) | down. `mode.sends` counts transactions that came through it. */
export async function secondNode(chain, port) {
  const mode = { now: "pass", sends: 0, program: null, forge: {}, refused: 0 }, srv = createServer((q, r) => { let b = ""; q.on("data", (x) => { b += x; }); q.on("end", async () => { try {
    if (mode.now === "down") { q.socket.destroy(); return; } const j = JSON.parse(b), one = Array.isArray(j) ? j : [j]; mode.sends += one.filter((x) => x.method === "sendTransaction").length;
    // some slots newer than the first node, as two real providers always are; and a node that takes only every second transaction
    if (mode.now === "ahead" && one.some((x) => x.method === "getMultipleAccounts" && x.params[1]?.commitment === "finalized")) await sleep(2000);
    if (mode.now === "busy" && one.some((x) => x.method === "sendTransaction") && mode.sends % 2) { mode.refused++; r.statusCode = 429; r.end("Too many requests"); return; }
    const res = await (await fetch(chain.url, { method: "POST", headers: { "content-type": "application/json" }, body: b })).json(), list = Array.isArray(res) ? res : [res];
    for (const x of one) { const y = list.find((z) => z.id === x.id); if (!y?.result) continue; if (mode.now === "mainnet" && x.method === "getGenesisHash") y.result = GENESIS.mainnet; if (mode.now === "few" && x.method === "getProgramAccounts") { delete y.result; y.error = { code: -32010, message: "excluded from account secondary indexes" }; continue; } if (mode.now === "behind" && x.method === "getSlot") y.result -= 1000;
      if (mode.now === "forge") { const put = (k, v) => { if (v && mode.forge[k]) v.data[0] = mode.forge[k].toString("base64"); }; if (x.method === "getAccountInfo") put(x.params[0], y.result.value); if (x.method === "getMultipleAccounts") x.params[0].forEach((k, i) => put(k, y.result.value[i])); }
      if (mode.now === "code" && x.method === "getMultipleAccounts") x.params[0].forEach((k, i) => { const v = y.result.value[i]; if (k === mode.program && v) { const d = Buffer.from(v.data[0], "base64"); d[5000] ^= 1; v.data[0] = d.toString("base64"); } }); }
    r.setHeader("content-type", "application/json"); r.end(JSON.stringify(res)); } catch (e) { r.statusCode = 502; r.end(e.message); } }); });
  await new Promise((r) => srv.listen(port, "127.0.0.1", r)); return { mode, url: `http://127.0.0.1:${port}`, stop: () => new Promise((r) => { srv.closeAllConnections(); srv.close(r); }) };
}
