#!/usr/bin/env node
/**
 * Alarm 9: the watcher is silent. Rings when its heartbeat is old, for whatever reason: the process, the computer, the network,
 * both nodes, or the ringing itself. In production this runs at another company (a dead-man's switch that waits for ALARM_BEAT_URL);
 * this one does the same from a second computer, or in a test.
 *   node deadman.mjs --dir ~/deadman --beat FILE-OR-ADDRESS [--max-age 300] [--once]
 */
import { mkdirSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { args } from "./lib/config.mjs";
import { Ringer, readJson } from "./lib/ring.mjs";
import { loadPlug } from "./watch.mjs";

export async function lastBeat(from) {
  try {
    if (/^https?:/.test(from)) { const r = await fetch(from, { signal: AbortSignal.timeout(10_000) }); return r.ok ? (await r.json()).at : null; }
    return readJson(from, {}).at ?? null;
  } catch { return null; } // not readable is silent
}

export async function makeDeadman({ dir, beat, maxAgeSeconds = 300, plug, repeatSeconds, quietSeconds, started = Date.now() }) {
  mkdirSync(dir, { recursive: true });
  const ringer = new Ringer({ dir, plug: plug ?? (await loadPlug({}, dir)), repeatSeconds, quietSeconds, name: "deadman" });
  return {
    ringer,
    async pass(now = Date.now()) {
      const at = await lastBeat(beat), age = (now - (at ?? started)) / 1000;
      const findings = age > maxAgeSeconds ? [{ key: "silent", title: "THE WATCHER IS SILENT", text: `No heartbeat for ${Math.round(age)} s (${at ? `last ${new Date(at).toISOString()}` : "none seen"}). Nothing else is watching until it runs again.` }] : [];
      return { findings, ...(await ringer.pass(findings, { now })) };
    },
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const { opt } = args(process.argv.slice(2), ["dir", "beat", "max-age"]);
  if (!opt.dir || !opt.beat) { console.error("usage: node deadman.mjs --dir DIR --beat FILE-OR-ADDRESS [--max-age 300] [--once]"); process.exit(2); }
  const d = await makeDeadman({ dir: opt.dir, beat: opt.beat, maxAgeSeconds: Number(opt["max-age"] ?? 300), ...(opt.once ? { started: 0 } : {}) });
  for (;;) {
    const r = await d.pass();
    if (opt.once) process.exit(r.findings.length ? 1 : 0);
    await new Promise((res) => setTimeout(res, 30_000));
  }
}
