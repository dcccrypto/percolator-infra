// A copy of our devnet stack for the rehearsal of the robots' move: chain.mjs OUT. The real price program and all its feeds run in LiteSVM, with
// three throwaway keys in the price set, so a robot's post is a real transaction that the real program takes or refuses, and nothing reaches devnet.
// What nobody changes here (markets, relays, launch records, the feed log) is read through from devnet and kept. Clock and slots go on as real ones.
//   18898  the paid node            18897  the free node as AWS sees it: every list is refused (429), from /refuse on
//   18901-18903  the three providers of the tokens' pools: one free mainnet node, read through and kept for 4 s (so they always agree: whether
//                providers differ is not rehearsed here)
//   18899  GET /posts: per key, how many posts landed or failed and when
// OUT/keys.json = the throwaway keys, in the set's order.
import { createRequire } from "node:module";
import { generateKeyPairSync } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { takeWs } from "../../images/devnet-one/fake-ws.mjs";
import { base58 } from "../../images/devnet-one/stack.mjs";
if (process.env.GITHUB_ACTIONS !== "true") throw new Error("only on a GitHub runner: it opens ports for everybody");
const need = createRequire(process.env.LITESVM_AT ?? import.meta.url), { LiteSVM, FailedTransactionMetadata } = need("litesvm"), { address, getTransactionDecoder, lamports } = need("@solana/kit");
const out = process.argv[2], root = new URL("../../", import.meta.url).pathname;
const m = JSON.parse(readFileSync(`${root}hosts/manifest/devnet2/stack-manifest.public.json`, "utf8")), PF = m.programs.push_feed.id, SET = m.singletons.pushSet, GENESIS = m.genesisHash;
const DEVNET = ["https://api.devnet.solana.com", "https://solana-devnet.api.onfinality.io/public", "https://devnet.rpcpool.com"], MAINNET = ["https://api.mainnet-beta.solana.com", "https://solana-rpc.publicnode.com", "https://solana.api.onfinality.io/public"];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), said = {};

/** one question to the free nodes, the next one when one refuses; a refusal is never an answer */
async function up(nodes, method, params, rounds = 6) {
  let why = "";
  for (let i = 0; i < rounds * nodes.length; i++) {
    const url = nodes[i % nodes.length], host = new URL(url).host;
    try {
      const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }), signal: AbortSignal.timeout(30_000) });
      const j = r.ok ? await r.json() : { error: r.status };
      const k = `${host} ${method} ${j.error ? `refused ${typeof j.error === "number" ? j.error : j.error.code}` : "ok"}`; said[k] = (said[k] ?? 0) + 1;
      if (!j.error) return j.result;
      why = JSON.stringify(j.error);
    } catch (e) { why = String(e); const k = `${host} ${method} ${e.name}`; said[k] = (said[k] ?? 0) + 1; }
    await sleep(i % nodes.length === nodes.length - 1 ? 4000 : 500);
  }
  throw new Error(`${method}: ${why}`);
}
const kept = new Map();
/** the same question within `ms` has the same answer; those who ask at once share it */
function keep(key, ms, get) {
  const had = kept.get(key); if (had && Date.now() - had.at < ms) return had.p;
  const p = get(); kept.set(key, { at: Date.now(), p }); p.catch(() => kept.delete(key)); return p;
}

// ---- the chain
const svm = new LiteSVM().withBlockhashCheck(false);
const put = (k, a) => svm.setAccount({ address: address(k), data: new Uint8Array(Buffer.from(a.data[0], "base64")), executable: a.executable ?? false, lamports: lamports(BigInt(a.lamports)), programAddress: address(a.owner), space: BigInt(Buffer.from(a.data[0], "base64").length) });
const slot0 = await up(DEVNET, "getSlot", []), t0 = Date.now(), slot = () => slot0 + Math.floor((Date.now() - t0) / 400);
function tick() {
  const c = svm.getClock(); c.slot = BigInt(slot()); c.unixTimestamp = BigInt(Math.floor(Date.now() / 1000)); svm.setClock(c);
  const h = svm.latestBlockhash(); svm.setSlotHashes(Array.from({ length: 200 }, (_, i) => ({ slot: BigInt(slot() - 1 - i), hash: h })));
}
tick(); setInterval(tick, 200);
const one = async (k) => (await up(DEVNET, "getAccountInfo", [k, { encoding: "base64" }])).value;
const program = await one(PF), dataKey = base58(Buffer.from(program.data[0], "base64").subarray(4, 36)), elf = Buffer.from((await one(dataKey)).data[0], "base64").subarray(45);
svm.addProgram(address(PF), new Uint8Array(elf));
const feeds = await up(DEVNET, "getProgramAccounts", [PF, { encoding: "base64", commitment: "confirmed" }]);
for (const { pubkey, account } of feeds) put(pubkey, account);
const key = () => { const k = generateKeyPairSync("ed25519"), s = k.privateKey.export({ format: "der", type: "pkcs8" }).subarray(-32), p = k.publicKey.export({ format: "der", type: "spki" }).subarray(-32); return { text: JSON.stringify([...s, ...p]), pub: base58(p), raw: p }; };
const keys = [key(), key(), key()], set = await one(SET), data = Buffer.from(set.data[0], "base64");
keys.forEach((k, i) => { k.raw.copy(data, 200 + 48 * i); svm.airdrop(address(k.pub), lamports(1_300_000_000n)); });
put(SET, { ...set, data: [data.toString("base64")] });
writeFileSync(`${out}/keys.json`, JSON.stringify(keys.map(({ text, pub }) => ({ text, pub }))));
const posts = Object.fromEntries(keys.map((k) => [k.pub, { landed: 0, failed: 0, first: null, last: null, gapMs: 0, why: null }])), status = new Map();

function send(b64) {
  const tx = getTransactionDecoder().decode(new Uint8Array(Buffer.from(b64, "base64"))), [payer, sig] = Object.entries(tx.signatures)[0], text = base58(Buffer.from(sig));
  const r = svm.sendTransaction(tx), bad = r instanceof FailedTransactionMetadata, p = posts[payer], now = Date.now();
  status.set(text, { slot: slot(), confirmations: 1, err: bad ? String(r.err()) : null, confirmationStatus: "confirmed", status: bad ? { Err: String(r.err()) } : { Ok: null } });
  if (p) { if (bad) { p.failed++; p.why = `${r.err()} ${r.meta().logs().slice(-3).join(" | ")}`.slice(0, 500); } else { p.landed++; p.first ??= now; if (p.last) p.gapMs = Math.max(p.gapMs, now - p.last); p.last = now; } }
  return text;
}
const wire = (a) => (a.exists === false ? null : { data: [Buffer.from(a.data).toString("base64"), "base64"], executable: a.executable, lamports: Number(a.lamports), owner: a.programAddress, rentEpoch: 0, space: a.data.length });
// accounts that nobody changes here: each is asked for once (one that was not there: again after ten minutes), a hundred in one question, one question at a time.
// Forgotten after ten minutes, as until 31 Dec, a server that started just then needed 200 s for its 130 markets instead of 8, and the step gave up on it
const known = new Map(), old = (k) => Date.now() - known.get(k).at > (known.get(k).v ? 7_200_000 : 600_000); let wanted = new Set(), round = null;
async function fetchWanted() {
  await sleep(200);
  while (wanted.size) {
    const ask = [...wanted].slice(0, 100); for (const k of ask) wanted.delete(k);
    const got = (await up(DEVNET, "getMultipleAccounts", [ask, { encoding: "base64", commitment: "confirmed" }])).value;
    ask.forEach((k, i) => { known.set(k, { at: Date.now(), v: got[i] }); if (got[i]?.owner === PF) put(k, got[i]); }); await sleep(500); // a feed that was made on devnet since the start: whoever reads it here must be able to post to it here (31 Dec: a market made meanwhile, and each post with it failed)
  }
}
async function accounts(ks) {
  const mine = ks.map((k) => wire(svm.getAccount(address(k))));
  const lacks = () => ks.filter((k, i) => !mine[i] && (!known.has(k) || old(k)));
  for (let n = 0; lacks().length; n++) {
    if (n > 20) throw new Error("the free nodes do not give these accounts");
    for (const k of lacks()) wanted.add(k);
    await (round ??= fetchWanted().finally(() => { round = null; }));
  }
  return ks.map((k, i) => mine[i] ?? known.get(k).v);
}
const ctx = (value) => ({ context: { slot: slot(), apiVersion: "4.5.2" }, value });
async function answer(method, p = []) {
  switch (method) {
    case "getGenesisHash": return GENESIS;
    case "getSlot": return p[0]?.commitment === "finalized" ? slot() - 32 : slot();
    case "getBlockHeight": return slot() - 20_000_000;
    case "getBlockTime": return Math.floor(Date.now() / 1000);
    case "getVersion": return { "solana-core": "4.5.2", "feature-set": 1 };
    case "getLatestBlockhash": return ctx({ blockhash: svm.latestBlockhash(), lastValidBlockHeight: slot() - 20_000_000 + 150 });
    case "getBalance": return ctx(Number(svm.getBalance(address(p[0])) ?? 0));
    case "getAccountInfo": return ctx((await accounts([p[0]]))[0]);
    case "getMultipleAccounts": return ctx(await accounts(p[0]));
    case "getSignatureStatuses": return ctx(p[0].map((s) => status.get(s) ?? null));
    case "sendTransaction": return send(p[0]);
    case "getProgramAccounts": {
      const o = p[1] ?? {}, size = o.filters?.find((f) => f.dataSize)?.dataSize;
      const list = p[0] === PF ? svm.getProgramAccounts(address(PF)).filter((a) => !size || a.data.length === size).map((a) => ({ pubkey: a.address, account: wire(a) })) : await keep(`l${JSON.stringify(p)}`, 1_800_000, () => up(DEVNET, method, [p[0], { ...o, withContext: false }]));
      return o.withContext ? ctx(list) : list;
    }
    default: return keep(`${method}${JSON.stringify(p)}`, 600_000, () => up(DEVNET, method, p));
  }
}
function serve(port, get) {
  const s = createServer((q, r) => { let b = ""; q.on("data", (d) => (b += d)).on("end", async () => {
    r.setHeader("content-type", "application/json");
    let j; try { j = JSON.parse(b); } catch { r.end("ok"); return; }
    const each = async (x) => { try { return { jsonrpc: "2.0", id: x.id, result: await get(x.method, x.params) }; } catch (e) { return { jsonrpc: "2.0", id: x.id, error: { code: e.code ?? -32000, message: String(e.message).slice(0, 200) } }; } };
    const a = Array.isArray(j) ? await Promise.all(j.map(each)) : await each(j); if ([a].flat().some((x) => x.error?.code === 429)) r.statusCode = 429;
    r.end(JSON.stringify(a));
  }); });
  s.on("upgrade", (q, socket) => takeWs(q, socket, slot)); s.listen(port, "0.0.0.0"); return s;
}
const no = () => { throw Object.assign(new Error("Too many requests for a specific RPC call"), { code: 429 }); };
let lists = true; // GET :18899/refuse ends it
serve(18898, answer); serve(18897, (x, p) => (x === "getProgramAccounts" && !lists ? no() : answer(x, p)));
for (const port of [18901, 18902, 18903]) serve(port, (x, p) => keep(`m${x}${JSON.stringify(p)}`, x === "getSlot" ? 1_000 : 4_000, () => up(MAINNET, x, p, 2)));
createServer((q, r) => { if (q.url === "/refuse") lists = false; r.end(JSON.stringify({ posts, said, feeds: feeds.length, lists, keys: keys.map((k) => k.pub) })); }).listen(18899, "0.0.0.0");
console.log(`chain copy: slot ${slot0}, ${feeds.length} accounts of the price program, program ${elf.length} bytes`);
