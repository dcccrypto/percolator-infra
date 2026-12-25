// --import'ed into a process that takes a secret setting from its environment only: X_SECRET_FILE=<path> becomes process.env.X after the start,
// so the value is in no process environment (/proc/<pid>/environ shows what the process was started with) and on no command line.
import { readFileSync } from "node:fs";
for (const [name, path] of Object.entries(process.env)) if (name.endsWith("_SECRET_FILE")) process.env[name.slice(0, -"_SECRET_FILE".length)] = readFileSync(path, "utf8").trim();
