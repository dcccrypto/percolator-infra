#!/usr/bin/env node
/**
 * Alarm 9: the watcher is silent. Rings when its heartbeat is old, for whatever reason: the process, the computer, the network,
 * both nodes, or the ringing itself. In production this runs at another company (a dead-man's switch that waits for ALARM_BEAT_URL);
 * this one does the same from a second computer, or in a test.
 *   node deadman.mjs --dir ~/deadman --beat FILE-OR-ADDRESS --plug FILE[,FILE] [--max-age 300] [--once]
 * `--plug none` is for practice: it only writes down that it would have rung.
 */
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { args } from "./lib/config.mjs";
import { Ringer, readJson } from "./lib/ring.mjs";
import { brokenWays, loadPlug } from "./watch.mjs";

export async function lastBeat(from) {
  try {
    if (/^https?:/.test(from)) { const r = await fetch(from, { signal: AbortSignal.timeout(10_000) }); return r.ok ? (await r.json()).at : null; }
    return readJson(from, {}).at ?? null;
  } catch { return null; } // not readable is silent
}

export async function makeDeadman({ dir, beat, maxAgeSeconds = 300, plug, repeatSeconds, quietSeconds, started = Date.now() }) {
  mkdirSync(dir, { recursive: true });
  const way = plug ?? (await loadPlug({}, dir)), ringer = new Ringer({ dir, plug: way, repeatSeconds, quietSeconds, name: "deadman" });
  return {
    ringer,
    async pass(now = Date.now()) {
      const at = await lastBeat(beat), age = (now - (at ?? started)) / 1000;
      const findings = age > maxAgeSeconds ? [{ key: "silent", title: "THE WATCHER IS SILENT", step: "look at the watcher's computer and start it; nothing is watched until it runs.", text: `No heartbeat for ${Math.round(age)} s (${at ? `last ${new Date(at).toISOString()}` : "none seen"}). Nothing else is watching until it runs again.` }] : [];
      findings.push(...brokenWays(way));
      return { findings, ...(await ringer.pass(findings, { now })) };
    },
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const { opt } = args(process.argv.slice(2), ["dir", "beat", "max-age", "plug"]);
  if (!opt.dir || !opt.beat || !opt.plug) { console.error("usage: node deadman.mjs --dir DIR --beat FILE-OR-ADDRESS --plug FILE[,FILE] [--max-age 300] [--once]\n--plug says how to ring; without one this would watch and call nobody (--plug none: practice)"); process.exit(2); }
  const ways = opt.plug === "none" ? [] : opt.plug.split(",").map((f) => resolve(f));
  console.log(ways.length ? `rings by: ${ways.join(", ")}` : "PRACTICE: this calls nobody");
  const d = await makeDeadman({ dir: opt.dir, beat: opt.beat, plug: await loadPlug({ plug: ways }, opt.dir), maxAgeSeconds: Number(opt["max-age"] ?? 300), ...(opt.once ? { started: 0 } : {}) });
  for (;;) {
    const r = await d.pass();
    if (opt.once) process.exit(r.findings.length ? 1 : 0);
    await new Promise((res) => setTimeout(res, 30_000));
  }
}
