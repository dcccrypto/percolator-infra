/** Reads what the practice chain takes over from mainnet, once, into a folder (read only): the inactive features, the rent, Squads, its settings, USDC. `node rehearse/fetch-mainnet.mjs DIR` */
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { Connection, PublicKey } from "@solana/web3.js";
import { GENESIS, SQUADS } from "../lib/plan.mjs";
const [, , dir, url = "https://api.mainnet-beta.solana.com"] = process.argv, conn = new Connection(url, "confirmed") /* waits and asks again when it is told to be slower */, USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v"; mkdirSync(dir, { recursive: true });
if ((await conn.getGenesisHash()) !== GENESIS.mainnet) throw new Error("this is not mainnet");
const features = JSON.parse(execFileSync(process.env.SOLANA ?? "solana", ["feature", "status", "--display-all", "--url", url, "--output", "json"], { maxBuffer: 1e8 })).features;
const config = PublicKey.findProgramAddressSync([Buffer.from("multisig"), Buffer.from("program_config")], SQUADS)[0], data = PublicKey.findProgramAddressSync([SQUADS.toBuffer()], new PublicKey("BPFLoaderUpgradeab1e11111111111111111111111"))[0];
const keep = async (name, k) => { const a = await conn.getAccountInfo(k); writeFileSync(join(dir, `${name}.json`), JSON.stringify({ pubkey: k.toBase58(), account: { lamports: a.lamports, data: [a.data.toString("base64"), "base64"], owner: a.owner.toBase58(), executable: a.executable, rentEpoch: 0, space: a.data.length } })); return a; };
await keep("squads-config", config); await keep("usdc", new PublicKey(USDC)); const pd = await conn.getAccountInfo(data), so = pd.data.subarray(45); writeFileSync(join(dir, "squads.so"), so);
const facts = { read: new Date().toISOString(), node: (await conn.getVersion())["solana-core"], rentOf1000: await conn.getMinimumBalanceForRentExemption(1000), rentOf0: await conn.getMinimumBalanceForRentExemption(0), squadsSha256: createHash("sha256").update(so).digest("hex"), active: features.filter((f) => f.status === "active").length, inactive: features.filter((f) => f.status !== "active").map((f) => ({ id: f.id, what: f.description })) };
writeFileSync(join(dir, "facts.json"), `${JSON.stringify(facts, null, 1)}\n`); console.log(`mainnet ${facts.node}: ${facts.active} features active, ${facts.inactive.length} not; rent of 1000 bytes ${facts.rentOf1000}`);
