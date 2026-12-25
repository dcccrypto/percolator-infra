// Entry point of the one-container devnet stack (under tini). Writes the files, starts the processes, keeps a heartbeat for the ECS health check.
// The health check judges THIS process only: a failing check replaces the whole task, so no single child may be part of it.
import { renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { buildStack, SECRET_ENV } from "./stack.mjs";
import { redactor, Supervisor } from "./supervisor.mjs";

const RUN = process.env.SUP_RUN_DIR ?? "/run/sup";
let sup;
try {
  const { specs, secrets, notes, skipped } = buildStack(process.env, { run: RUN, data: process.env.SUP_DATA_DIR ?? "/data" });
  for (const n of SECRET_ENV) delete process.env[n];
  const redact = redactor(secrets);
  sup = new Supervisor(specs, { redact, notes, log: (l) => process.stdout.write(`${redact(l)}\n`) });
  for (const s of skipped) process.stdout.write(`sup: ${s}\n`);
} catch (e) {
  // the message names a setting, never a value
  process.stdout.write(`ALERT devnet-one process=supervisor cannot start: ${e.message}\n`);
  process.exit(1);
}

const beat = () => {
  writeFileSync(join(RUN, "heartbeat"), `${Date.now()}\n`);
  writeFileSync(join(RUN, "status.tmp"), JSON.stringify(sup.status()));
  renameSync(join(RUN, "status.tmp"), join(RUN, "status.json"));
};
for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => { console.log(`sup: ${signal}, stopping`); void sup.stop().then(() => process.exit(0)); });
sup.start();
beat();
setInterval(beat, 5_000);
