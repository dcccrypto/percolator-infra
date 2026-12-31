#!/usr/bin/env node
/**
 * Writes down what stands on the chain now, as what alarm 2 compares with. Both nodes must say the same.
 *   node record.mjs --plan ~/setup/plan.json --dir ~/alarms        (first time: also makes watch.json)
 *   node record.mjs --dir ~/alarms                                 (again, after a change that was ours)
 * Read what it prints against the set-up sheet: what is recorded here never rings.
 */
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { checkBuffers, snapshot } from "./lib/change.mjs";
import { args, checkConfig, fromPlan, nodeUrls } from "./lib/config.mjs";
import { readJson, writeJson } from "./lib/ring.mjs";
import { Node } from "./lib/rpc.mjs";

export async function record({ dir, plan, urls, say = console.log }) {
  mkdirSync(dir, { recursive: true });
  const cfg = checkConfig(plan ? fromPlan(readJson(plan)) : readJson(join(dir, "watch.json")), urls);
  const nodes = urls.map((u) => new Node(u)), seen = [];
  for (const n of nodes) {
    if ((await n.genesis()) !== cfg.genesis) throw new Error(`${n.host} is on another chain than watch.json says`);
    seen.push(await snapshot(n, cfg, {}));
  }
  const [a, b] = seen, differ = [...new Set([...Object.keys(a.facts), ...Object.keys(b.facts)])].filter((k) => a.facts[k] !== b.facts[k]);
  if (differ.length) throw new Error(`the two nodes do not say the same, nothing is written: ${differ.slice(0, 5).join("; ")}`);
  if (plan) writeJson(join(dir, "watch.json"), cfg);
  writeJson(join(dir, "expected.json"), a.facts);
  say(Object.entries(a.facts).map(([k, v]) => `${k} = ${v}`).join("\n"));
  try { a.findings.push(...(await checkBuffers(nodes[0], cfg)).findings); } catch (e) { say(`UPLOADS COULD NOT BE LOOKED FOR, and the watcher will ring that it cannot see: ${e.message}`); }
  for (const f of a.findings) say(`OPEN NOW, and it will ring: ${f.title}: ${f.text}`);
  say(`\n${Object.keys(a.facts).length} facts written to ${join(dir, "expected.json")}`);
  return { cfg, expected: a.facts, open: a.findings };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const { opt } = args(process.argv.slice(2), ["plan", "dir"]);
  if (!opt.dir) { console.error("usage: node record.mjs --dir DIR [--plan plan.json]"); process.exit(2); }
  record({ dir: opt.dir, plan: opt.plan, urls: nodeUrls() }).catch((e) => { console.error(e.message); process.exit(1); });
}
