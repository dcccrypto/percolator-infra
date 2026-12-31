#!/usr/bin/env node
// How long ago did each keeper sign? Read only: public addresses (outside-watch.json), a public node. For a drill and for a first look after an alarm.
//   node aws/watch/keeper-ages.mjs              once; exit 1 if one is quiet or could not be read
//   node aws/watch/keeper-ages.mjs --every 30   every 30 s until stopped
import { readFileSync } from "node:fs";
import { judgeQuiet } from "../../images/devnet-one/quiet.mjs";
import { askKeepers } from "./outside-watch.mjs";

const cfg = JSON.parse(readFileSync(new URL("./outside-watch.json", import.meta.url), "utf8"));
const at = process.argv.indexOf("--every"), every = at > 0 ? Number(process.argv[at + 1]) : 0;
if (at > 0 && !(every >= 10)) { console.error("--every: 10 seconds or more (a public node)"); process.exit(2); }
for (;;) {
  const seen = await askKeepers(cfg), now = Date.now() / 1000;
  const said = (k) => (k.at === undefined ? "?" : k.at === null ? "never" : `${Math.max(0, Math.round(now - k.at))} s`);
  console.log(`${new Date().toISOString().slice(0, 19)}Z  ${seen.map((k) => `${k.role} ${k.name} ${said(k)}`).join("  |  ")}`);
  const quiet = judgeQuiet(seen, now);
  for (const line of quiet) console.log(`  QUIET: ${line}`);
  if (!every) process.exit(quiet.length || seen.some((k) => k.at === undefined) ? 1 : 0);
  await new Promise((r) => setTimeout(r, every * 1000));
}
