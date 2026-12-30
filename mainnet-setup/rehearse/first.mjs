import { join } from "node:path"; import * as W from "./world.mjs";
const dir = process.argv[2]; const chain = await W.startChain(join(dir, "chain")); console.log("chain", chain.genesis, "slot", await chain.conn.getSlot());
console.log("rent 1000:", await chain.conn.getMinimumBalanceForRentExemption(1000), "sbpfv3:", (await chain.conn.getAccountInfo(new (await import("@solana/web3.js")).PublicKey("5cC3foj77CWun58pC51ebHFUWavHWKarWyR5UUik7dnC")))?.data[0], "version", JSON.stringify(await chain.conn.getVersion()));
let stopR, stopS; try { const w = await W.makeWorld(chain, join(dir, "w1")); console.log("world made"); console.log((await W.newPlan(w)).text); await W.payUsdcAt(w, 200); stopR = W.robots(w); stopS = W.signers(w);
const r = await W.cli(w, W.runArgs(w)); console.log(r.text, r.code, r.seconds, w.robotError, w.signerError); } catch (e) { console.log(e); } finally { await stopR?.(); await stopS?.(); await chain.stop(); }
process.exit(0);
