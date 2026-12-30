#!/usr/bin/env node
/**
 * The watcher: every minute, both nodes. Reads only; it holds no key.
 *   ALARM_NODE_1=... ALARM_NODE_2=... node watch.mjs --dir ~/alarms [--once]
 * A heartbeat goes out only after a pass in which every check got an answer and every ring went out. Whoever listens for it
 * (deadman.mjs, or a service at another company) rings when it stops: that is alarm 9.
 */
import { existsSync, rmSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { checkBuffers, checkChange } from "./lib/change.mjs";
import { args, checkConfig, nodeUrls } from "./lib/config.mjs";
import { Ringer, readJson, writeJson } from "./lib/ring.mjs";
import { Node } from "./lib/rpc.mjs";
import { checkVault } from "./lib/vault.mjs";

/** a node or a service that never finishes must not hold up the rest */
async function within(ms, promise) {
  let timer;
  try { return await Promise.race([promise, new Promise((_, no) => { timer = setTimeout(() => no(new Error(`no whole answer in ${ms / 1000} s`)), ms); })]); } finally { clearTimeout(timer); }
}

/** cfg.plug: a file, or several. Several ways are all rung; one that fails or hangs does not stop the others, and is told. */
export async function loadPlug(cfg, dir, { waitMs = 30_000 } = {}) {
  const names = [cfg.plug ?? []].flat();
  const ways = await Promise.all((names.length ? names : [null]).map(async (name) => {
    const module = await import(name ? pathToFileURL(resolve(dir, name)).href : new URL("./plugs/none.mjs", import.meta.url).href);
    return { name: name ? basename(name) : "none", plug: module.default({ dir, cfg }), fails: 0, deaf: 0, askAfter: 0 };
  }));
  return {
    async ring(a) {
      const got = await Promise.allSettled(ways.map((w) => within(waitMs, w.plug.ring(a))));
      got.forEach((g, i) => { ways[i].fails = g.status === "fulfilled" ? 0 : ways[i].fails + 1; if (g.status === "rejected") console.error(`the way ${ways[i].name} did not ring: ${String(g.reason?.message).slice(0, 160)}`); });
      if (got.every((g) => g.status === "rejected")) throw new Error("no way to a phone rang");
      return got.map((g) => (g.status === "fulfilled" ? (g.value ?? null) : null));
    },
    async answered(receipts) {
      const said = await Promise.all(ways.map(async (w, i) => {
        // a service that does not answer is left alone for a minute: it is asked for every ring of every alarm, and would hold up all of them
        if (receipts[i] === null || receipts[i] === undefined || !w.plug.answered || Date.now() < w.askAfter) return null;
        try { const by = await within(Math.min(waitMs, 10_000), w.plug.answered(receipts[i])); w.deaf = 0; return by ? `${by} (${w.name})` : null; } catch (e) {
          w.deaf++; w.askAfter = Date.now() + 60_000;
          console.error(`the way ${w.name} did not say whether it was answered: ${String(e.message).slice(0, 160)}`);
          return null;
        }
      }));
      return said.find(Boolean) ?? null;
    },
    /** ways that did not ring twice, or did not say three times, while there is another to tell it by */
    broken: () => (ways.length > 1 ? ways.filter((w) => w.fails >= 2 || w.deaf >= 3) : []),
  };
}
export const brokenWays = (way) => (way.broken?.() ?? []).map((w) => ({ key: `way:${w.name}`, group: "way", title: "One way to a phone is broken", what: w.name, step: "try that service; until it works only the other way rings.", text: `${w.name} did not ${w.fails >= 2 ? `ring ${w.fails} times` : `say whether it was answered, ${w.deaf} times`} in a row. The watcher's log says why.` }));

/** the heartbeat: a file always, and the addresses of dead-man's switches when some are set (their keys are in them, so they are never printed) */
export async function beat(dir, now, urls = process.env.ALARM_BEAT_URL) {
  writeJson(join(dir, "beat.json"), { at: now });
  await Promise.all((urls ?? "").split(/\s+/).filter(Boolean).map(async (url, i) => {
    try { const r = await fetch(url, { signal: AbortSignal.timeout(10_000) }); if (!r.ok) console.error(`dead-man's switch ${i + 1} answered ${r.status}`); } catch (e) { console.error(`dead-man's switch ${i + 1} did not answer: ${e.cause?.code ?? e.name}`); }
  }));
}

export async function makeWatcher({ dir, urls, plug, check = {}, blindAfter = 3, maxBehind = 150, checkMs = 40_000 }) {
  const cfg = checkConfig(readJson(join(dir, "watch.json")), urls);
  /** read at every pass: record.mjs changes it while this runs */
  const expected = () => { const e = readJson(join(dir, "expected.json")); if (!e) throw new Error(`${join(dir, "expected.json")} is not there: run record.mjs first`); return e; };
  expected();
  const nodes = urls.map((u, i) => Object.assign(new Node(u), { name: `node ${i + 1}` })), memory = { vault: {}, change: {} }, fails = {}, slots = {};
  const way = plug ?? (await loadPlug(cfg, dir)), ringer = new Ringer({ dir, plug: way, repeatSeconds: cfg.repeatSeconds, quietSeconds: cfg.quietSeconds });
  const checks = { vault: (n) => checkVault(n, cfg, memory.vault, check.vault), change: (n) => checkChange(n, cfg, memory.change, expected(), check.change),
    buffers: (n) => checkBuffers(n, cfg) }; // on its own: a node that refuses this question must not blind the rest of alarm 2
  /** true when `key` has been wrong `blindAfter` times in a row */
  const counted = (key, wrong) => (fails[key] = wrong ? (fails[key] ?? 0) + 1 : 0) >= blindAfter;

  return {
    ringer,
    async pass(now = Date.now()) {
      const findings = new Map(), sayers = new Map(), add = (f, node) => {
        const old = findings.get(f.key);
        if (!old || BigInt(f.level ?? 0) > BigInt(old.level ?? 0)) findings.set(f.key, f);
        if (node !== undefined) (sayers.get(f.key) ?? sayers.set(f.key, new Map()).get(f.key)).set(node, f);
      };
      const chain = await Promise.all(nodes.map(async (n) => { try { const g = await n.genesis(); if (g !== cfg.genesis) throw new Error(`${n.host} is on another chain`); return { slot: await n.slot() }; } catch (e) { return { error: e.message }; } }));
      const answered = {}, everywhere = {}, asked = {}, unsure = new Set();
      for (const [what, run] of Object.entries(checks)) {
        const got = await Promise.all(nodes.map(async (n, i) => { if (chain[i].error) return { error: chain[i].error }; try { return await within(checkMs, run(n)); } catch (e) { return { error: e.message }; } }));
        answered[what] = got.some((r) => !r.error); everywhere[what] = got.every((r) => !r.error); asked[what] = got.map((r) => !r.error);
        got.forEach((r, i) => {
          r.findings?.forEach((f) => add(f, i));
          if (r.error) console.error(`${what}, ${nodes[i].name}: ${r.error}`);
          const blind = `blind:${what}:${nodes[i].name}`;
          if (counted(blind, !!r.error)) add({ key: blind, group: "blind", step: "look at the watcher's computer and that node's provider.", title: "The watcher cannot see", what: blind, text: `The ${what} check has had no answer from ${nodes[i].name} (${nodes[i].host}) ${fails[blind]} times in a row: ${String(r.error).slice(0, 200)}` });
          r.unsure?.forEach((dex) => unsure.add(dex));
          if (what !== "vault" || r.error) return;
          for (const key of Object.keys(fails)) if (key.startsWith("unsure:") && key.endsWith(`:${nodes[i].name}`) && !r.unsure.includes(key.split(":")[1])) fails[key] = 0;
          for (const dex of r.unsure) {
            const key = `unsure:${dex}:${nodes[i].name}`;
            if (counted(key, true)) add({ key: `vault:unsure:${dex}`, group: "vault-sight", ours: cfg.dexes.includes(dex), step: "compare that vault with its books by hand. It could be short and this alarm cannot see it.", title: "CANNOT TELL whether a vault holds its money", what: dex, text: `Exchange ${dex}: ${fails[key]} times in a row ${nodes[i].name} gave no books and vault of one moment.` });
          }
        });
      }
      // one node or two: a shortfall that only one provider shows may be that provider
      for (const [key, by] of sayers) {
        const what = key.startsWith("vault:") ? "vault" : key.startsWith("buffer:") ? "buffers" : "change", f = findings.get(key);
        if (/^vault:list:/.test(key)) continue;
        const others = nodes.map((_, i) => i).filter((i) => !by.has(i));
        const line = others.length === 0 ? "Seen by both nodes." : `ONLY ${[...by.keys()].map((i) => nodes[i].name).join(", ")} says so; ${others.map((i) => `${nodes[i].name} ${asked[what][i] ? "looked and does not see it" : "could not be asked"}`).join(", ")}.`;
        findings.set(key, { ...f, text: `${line} ${f.text}` });
      }
      // a node that stands still, or lags, shows yesterday's vault as if all were well
      const top = Math.max(0, ...chain.map((c) => c.slot ?? 0));
      chain.forEach((c, i) => {
        if (c.error) return;
        const key = `behind:${nodes[i].name}`, stands = slots[i] !== undefined && c.slot <= slots[i], late = top - c.slot > maxBehind;
        slots[i] = c.slot;
        if (counted(key, stands || late)) add({ key, group: "blind", step: "look at that node's provider; change it if it stays behind.", title: "A node is behind or stands still", what: key, text: `${nodes[i].name} (${nodes[i].host}) is at slot ${c.slot}, ${late ? `${top - c.slot} slots behind the other` : "and has not moved"}. What it shows may be old.` });
      });
      const drill = join(dir, "drill");
      if (existsSync(drill)) { rmSync(drill); add({ key: `drill:${now}`, step: "answer it; nothing is wrong.", title: "DRILL: a test alarm", text: "Somebody asked for a test ring." }); }
      brokenWays(way).forEach((f) => add(f));

      const looked = (key) => {
        const what = key.startsWith("vault:") ? "vault" : /^(changed|proposal):/.test(key) ? "change" : key.startsWith("buffer:") ? "buffers" : null;
        // what could not be told about an exchange is not over
        return what ? everywhere[what] && !(what === "vault" && unsure.has(key.split(":")[2])) : true;
      };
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
  if (![readJson(join(opt.dir, "watch.json")).plug ?? []].flat().length) console.log("PRACTICE: watch.json names no plug, so this calls nobody.");
  const watcher = await makeWatcher({ dir: opt.dir, urls: nodeUrls() }), every = (readJson(join(opt.dir, "watch.json")).everySeconds ?? 60) * 1000;
  for (;;) {
    const from = Date.now();
    let ok = false;
    try { const r = await watcher.pass(); ok = r.healthy; console.log(`${new Date(from).toISOString()} ${r.healthy ? "looked" : "COULD NOT LOOK OR RING"}: ${r.findings.length} wrong, ${Object.keys(watcher.ringer.open).length} alarm(s) open`); } catch (e) { console.error(`pass failed: ${e.message}`); } // no heartbeat: alarm 9
    if (opt.once) process.exit(ok && !Object.keys(watcher.ringer.open).length ? 0 : 1);
    await new Promise((r) => setTimeout(r, Math.max(1000, every - (Date.now() - from))));
  }
}
