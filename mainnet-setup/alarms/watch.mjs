#!/usr/bin/env node
/**
 * The watcher: every minute, both nodes. Reads only; it holds no key.
 *   ALARM_NODE_1=... ALARM_NODE_2=... node watch.mjs --dir ~/alarms [--once]
 * A heartbeat goes out only after a pass in which every check got an answer and every ring went out. Whoever listens for it
 * (deadman.mjs, or a service at another company) rings when it stops: that is alarm 9.
 */
import { existsSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { checkBuffers, checkChange } from "./lib/change.mjs";
import { args, checkConfig, nodeUrls } from "./lib/config.mjs";
import { Ringer, readJson, writeJson } from "./lib/ring.mjs";
import { Node } from "./lib/rpc.mjs";
import { checkVault } from "./lib/vault.mjs";

export async function loadPlug(cfg, dir) {
  const module = await import(cfg.plug ? pathToFileURL(resolve(dir, cfg.plug)).href : new URL("./plugs/none.mjs", import.meta.url).href);
  return module.default({ dir, cfg });
}

/** the heartbeat: a file always, and an address of a dead-man's switch when one is set (its key is in it, so it is never printed) */
export async function beat(dir, now, url = process.env.ALARM_BEAT_URL) {
  writeJson(join(dir, "beat.json"), { at: now });
  if (!url) return;
  try { const r = await fetch(url, { signal: AbortSignal.timeout(10_000) }); if (!r.ok) console.error(`the dead-man's switch answered ${r.status}`); } catch (e) { console.error(`the dead-man's switch did not answer: ${e.cause?.code ?? e.name}`); }
}

/** a node that takes the question and never finishes must not hold up what the other one found */
async function within(ms, promise) {
  let timer;
  try { return await Promise.race([promise, new Promise((_, no) => { timer = setTimeout(() => no(new Error(`no whole answer in ${ms / 1000} s`)), ms); })]); } finally { clearTimeout(timer); }
}

export async function makeWatcher({ dir, urls, plug, check = {}, blindAfter = 3, maxBehind = 150, checkMs = 40_000 }) {
  const cfg = checkConfig(readJson(join(dir, "watch.json")), urls);
  /** read at every pass: record.mjs changes it while this runs */
  const expected = () => { const e = readJson(join(dir, "expected.json")); if (!e) throw new Error(`${join(dir, "expected.json")} is not there: run record.mjs first`); return e; };
  expected();
  const nodes = urls.map((u, i) => Object.assign(new Node(u), { name: `node ${i + 1}` })), memory = { vault: {}, change: {} }, fails = {}, slots = {};
  const ringer = new Ringer({ dir, plug: plug ?? (await loadPlug(cfg, dir)), repeatSeconds: cfg.repeatSeconds, quietSeconds: cfg.quietSeconds });
  const checks = { vault: (n) => checkVault(n, cfg, memory.vault, check.vault), change: (n) => checkChange(n, cfg, memory.change, expected(), check.change),
    buffers: (n) => checkBuffers(n, cfg) }; // on its own: a node that refuses this question must not blind the rest of alarm 2
  /** true when `key` has been wrong `blindAfter` times in a row */
  const counted = (key, wrong) => (fails[key] = wrong ? (fails[key] ?? 0) + 1 : 0) >= blindAfter;

  return {
    ringer,
    async pass(now = Date.now()) {
      const findings = new Map(), add = (f) => { const old = findings.get(f.key); if (!old || BigInt(f.level ?? 0) > BigInt(old.level ?? 0)) findings.set(f.key, f); };
      const chain = await Promise.all(nodes.map(async (n) => { try { const g = await n.genesis(); if (g !== cfg.genesis) throw new Error(`${n.host} is on another chain`); return { slot: await n.slot() }; } catch (e) { return { error: e.message }; } }));
      const answered = {}, everywhere = {};
      for (const [what, run] of Object.entries(checks)) {
        const got = await Promise.all(nodes.map(async (n, i) => { if (chain[i].error) return { error: chain[i].error }; try { return await within(checkMs, run(n)); } catch (e) { return { error: e.message }; } }));
        answered[what] = got.some((r) => !r.error); everywhere[what] = got.every((r) => !r.error);
        got.forEach((r, i) => {
          r.findings?.forEach(add);
          if (r.error) console.error(`${what}, ${nodes[i].name}: ${r.error}`);
          if (counted(`blind:${what}:${nodes[i].name}`, !!r.error)) add({ key: `blind:${what}:${nodes[i].name}`, title: "The watcher cannot see", text: `The ${what} check has had no answer from ${nodes[i].name} (${nodes[i].host}) ${fails[`blind:${what}:${nodes[i].name}`]} times in a row: ${String(r.error).slice(0, 200)}` });
        });
      }
      // a node that stands still, or lags, shows yesterday's vault as if all were well
      const top = Math.max(0, ...chain.map((c) => c.slot ?? 0));
      chain.forEach((c, i) => {
        if (c.error) return;
        const key = `behind:${nodes[i].name}`, stands = slots[i] !== undefined && c.slot <= slots[i], late = top - c.slot > maxBehind;
        slots[i] = c.slot;
        if (counted(key, stands || late)) add({ key, title: "A node is behind or stands still", text: `${nodes[i].name} (${nodes[i].host}) is at slot ${c.slot}, ${late ? `${top - c.slot} slots behind the other` : "and has not moved"}. What it shows may be old.` });
      });
      const drill = join(dir, "drill");
      if (existsSync(drill)) { rmSync(drill); add({ key: `drill:${now}`, title: "DRILL: a test alarm", text: "Somebody asked for a test ring. Answer it." }); }

      const looked = (key) => { const what = key.startsWith("vault:") ? "vault" : /^(changed|proposal):/.test(key) ? "change" : key.startsWith("buffer:") ? "buffers" : null; return what ? everywhere[what] : true; };
      const { rang, failed } = await ringer.pass([...findings.values()], { now, looked });
      failed.forEach((f) => console.error(`could not ring ${f}`));
      const healthy = Object.values(answered).every(Boolean) && !failed.length;
      if (healthy) await beat(dir, now);
      return { findings: [...findings.values()], rang, failed, healthy };
    },
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const { opt } = args(process.argv.slice(2), ["dir"]);
  if (!opt.dir) { console.error("usage: node watch.mjs --dir DIR [--once]"); process.exit(2); }
  const watcher = await makeWatcher({ dir: opt.dir, urls: nodeUrls() }), every = (readJson(join(opt.dir, "watch.json")).everySeconds ?? 60) * 1000;
  for (;;) {
    const from = Date.now();
    let ok = false;
    try { const r = await watcher.pass(); ok = r.healthy; console.log(`${new Date(from).toISOString()} ${r.healthy ? "looked" : "COULD NOT LOOK OR RING"}: ${r.findings.length} wrong, ${Object.keys(watcher.ringer.open).length} alarm(s) open`); } catch (e) { console.error(`pass failed: ${e.message}`); } // no heartbeat: alarm 9
    if (opt.once) process.exit(ok && !Object.keys(watcher.ringer.open).length ? 0 : 1);
    await new Promise((r) => setTimeout(r, Math.max(1000, every - (Date.now() - from))));
  }
}
