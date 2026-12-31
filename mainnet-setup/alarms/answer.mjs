#!/usr/bin/env node
/** "I have seen it": node answer.mjs ID --state DIR --by NAME. The watcher reads it at its next pass. */
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { writeJson } from "./lib/ring.mjs";
import { args } from "./lib/config.mjs";

const { pos, opt } = args(process.argv.slice(2), ["state", "by"]);
if (!/^[0-9a-f]{8}$/.test(pos[0] ?? "") || !opt.state || !opt.by) { console.error("usage: node answer.mjs ID --state DIR --by NAME"); process.exit(2); }
mkdirSync(join(opt.state, "answers"), { recursive: true });
writeJson(join(opt.state, "answers", `${pos[0]}.json`), { by: opt.by, at: new Date().toISOString() });
console.log(`answered ${pos[0]}`);
