/** What to watch: watch.json, made from the set-up's plan or written by hand. The nodes' addresses come from the environment, never from a file or a command line. */
import { derive } from "../../lib/plan.mjs";

export function args(argv, known) {
  const pos = [], opt = {};
  for (let i = 0; i < argv.length; i++) {
    if (!argv[i].startsWith("--")) { pos.push(argv[i]); continue; }
    const k = argv[i].slice(2);
    if (k === "once") { opt.once = true; continue; }
    if (!known.includes(k) || argv[i + 1] === undefined) throw new Error(`unknown or empty option ${argv[i]}`); // a mistyped option is never dropped in silence
    opt[k] = argv[++i];
  }
  return { pos, opt };
}

/** everything the set-up made that an alarm looks at */
export function fromPlan(plan) {
  const d = derive(plan), a = (name, kind, key) => ({ name, kind, address: key.toBase58() }), text = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v.toBase58()]));
  return {
    genesis: plan.genesis, core: d.P.percolator.toBase58(), dexes: [d.dex.toBase58()], known: [d.dex, d.A.market, d.A.pool].map((k) => k.toBase58()),
    programs: text(d.P), multisigs: text(d.multisig),
    accounts: [a("price relay", "relayRoot", d.relayRoot), a("price program", "pushRoot", d.pushRoot), a("price keys", "pushSet", d.A.set), a("SOL price", "pushFeed", d.A.feed), a("launcher", "launcherCfg", d.A.launcherCfg),
      a("market's relay", "relayCfg", d.A.relayCfg), a("pool limits", "riskCfg", d.riskCfg), a("market", "market", d.A.market), a("loss buffer", "insPool", d.bufPool)],
    bufferAuthorities: [...new Set([...Object.values(d.vaults), d.setupKey].map((k) => k.toBase58()))],
  };
}

export function nodeUrls(env = process.env) {
  const urls = [env.ALARM_NODE_1, env.ALARM_NODE_2];
  if (!urls[0] || !urls[1]) throw new Error("set ALARM_NODE_1 and ALARM_NODE_2 (two providers)");
  urls.forEach((u, i) => { if (!URL.canParse(u)) throw new Error(`ALARM_NODE_${i + 1} is not an address (it is not printed: it may hold a key)`); });
  return urls;
}
export const MAINNET = "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d";
export function checkConfig(cfg, urls) {
  if (!cfg.genesis || !cfg.core) throw new Error("watch.json needs genesis and core");
  if (!cfg.dexes?.length) throw new Error("watch.json needs dexes: with none named, a vault alarm that reads nothing would stay quiet");
  if (cfg.genesis === MAINNET && new URL(urls[0]).host === new URL(urls[1]).host) throw new Error("on mainnet the two nodes must be two providers");
  return cfg;
}
