/** node --import ./rehearse/kill-hook.mjs setup.mjs run ...: kills the run (SIGKILL, no goodbye) at each point of the kind KILL_MODE once. KILL_FILE remembers which are done. */
import { appendFileSync, existsSync, readFileSync } from "node:fs";
const mode = process.env.KILL_MODE, file = process.env.KILL_FILE, count = {};
const did = new Set(existsSync(file) ? readFileSync(file, "utf8").split("\n") : []);
globalThis.__setupPoint = (name) => {
  if (!name.startsWith(`${mode} `)) return; count[name] = (count[name] ?? 0) + 1;
  if (mode === "piece" && count[name] !== 37) return; // in the middle of an upload
  if (did.has(name)) return; appendFileSync(file, `${name}\n`); process.kill(process.pid, "SIGKILL"); for (;;) { /* nothing more */ }
};
