// The test exchange as anybody sees it, asked from outside (GitHub's machines): says when something is wrong even when the Mac AND AWS are silent.
// No secret: public names, public addresses, a public node. Exit 1 = something is wrong (GitHub mails a failed scheduled run).
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { judgeQuiet, lastSeen, parseKeepers } from "../../images/devnet-one/quiet.mjs";

/** What is wrong, as lines. `seen`: servers [{url, body|error}], indexer {body|error}, limits {body|error} if there is one, wallets [{name, minSol, lamports|error}],
 *  keepers [{role, name, pubkey, at|error}] (at: seconds of the newest transaction) */
export function judge({ servers, indexer, limits, wallets, keepers = [], now = Date.now() }) {
  const out = [], host = (u) => new URL(u).hostname;
  let sound = 0;
  for (const s of servers) {
    const b = s.body;
    if (!b || !Array.isArray(b.markets)) { out.push(`${host(s.url)}: no answer (${s.error ?? "not a price server's answer"})`); continue; }
    // an old price everywhere: this server signs no order. No market at all is no old price
    if (b.markets.length && !b.markets.some((m) => m.priceAgeMs !== null && m.priceAgeMs < 60_000)) out.push(`${host(s.url)}: no market has a price younger than 60 s`);
    else if (!(b.peers >= 1)) out.push(`${host(s.url)}: it has no other price server with it`);
    else sound++;
  }
  if (sound < 2) out.unshift(`ORDERS STAND: ${sound} of ${servers.length} price servers are sound, a fill needs 2`);
  const h = indexer.body;
  if (!h) out.push(`indexer: no answer (${indexer.error})`);
  else if (h.behind !== false || !(h.lastPassAgeSec < 1800)) out.push(`indexer: behind, or no pass for ${h.lastPassAgeSec} s`);
  if (limits && limits.body?.ok !== true) out.push(`limit store: no answer (${limits.error ?? "not the store's answer"}): the site's faucet is closed`);
  for (const w of wallets) {
    if (w.lamports === undefined) out.push(`${w.name}: its balance could not be read (${w.error})`);
    else if (w.lamports < w.minSol * 1e9) out.push(`${w.name}: ${(w.lamports / 1e9).toFixed(3)} SOL, under ${w.minSol}: send devnet SOL`);
  }
  for (const k of keepers) if (k.at === undefined) out.push(`${k.role} ${k.name}: whether it signs could not be read (${k.error})`);
  out.push(...judgeQuiet(keepers, now / 1000));
  return out;
}

const tried = async (f, times = 3) => { let error; for (let i = 0; i < times; i++) { try { return { body: await f() }; } catch (e) { error = String(e.cause?.code ?? e.message).slice(0, 120); await new Promise((r) => setTimeout(r, 5_000 * (i + 1))); } } return { error }; };
const json = async (url, init) => { const r = await fetch(url, { ...init, signal: AbortSignal.timeout(15_000) }); if (!r.ok) throw new Error(`status ${r.status}`); return r.json(); };

export async function look(cfg) {
  const servers = await Promise.all(cfg.servers.map(async (url) => ({ url, ...(await tried(() => json(url))) })));
  const indexer = await tried(() => json(cfg.indexer));
  const limits = cfg.limits ? await tried(() => json(cfg.limits)) : undefined;
  const wallets = [];
  for (const w of cfg.wallets) {
    const r = await tried(async () => {
      const j = await json(cfg.rpc, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getBalance", params: [w.pubkey] }) });
      if (typeof j.result?.value !== "number") throw new Error(j.error?.message ?? "no balance");
      return j.result.value;
    });
    wallets.push({ ...w, lamports: r.body, error: r.error });
  }
  return { servers, indexer, limits, wallets, keepers: await askKeepers(cfg) };
}

export async function askKeepers(cfg) {
  const keepers = [];
  for (const k of parseKeepers(cfg.keepers)) {
    const r = await tried(() => lastSeen(cfg.rpc, k.pubkey));
    keepers.push({ ...k, at: r.error === undefined ? r.body : undefined, error: r.error });
  }
  return keepers;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const bad = judge(await look(JSON.parse(readFileSync(new URL("./outside-watch.json", import.meta.url), "utf8"))));
  console.log(bad.length ? bad.map((l) => `::error::${l}`).join("\n") : "all well");
  process.exit(bad.length ? 1 : 0);
}
