/**
 * An alarm stays until a person has answered it, also when what caused it is over. Until then it rings again and again.
 * After an answer it is quiet for a while, and rings again if it still stands then, or at once if it got worse.
 *
 * A finding: { key, title, text, level?, once? }  `level` (a whole number as a string or bigint) says how bad, for "got worse".
 * `once`: after an answer it stays quiet for as long as it stands (for what a stranger can leave on the chain and we cannot remove at once).
 * A plug:    { ring(alarm) -> receipt, answered?(receipt) -> "who" | null }  how a phone rings; see plugs/.
 */
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const idOf = (key) => createHash("sha256").update(key).digest("hex").slice(0, 8);
const worse = (a, b) => BigInt(a ?? 0) > BigInt(b ?? 0);

export function readJson(file, otherwise) {
  try { return JSON.parse(readFileSync(file, "utf8")); } catch (e) { if (e.code === "ENOENT") return otherwise; throw e; }
}
/** whole or not at all */
export function writeJson(file, value) {
  writeFileSync(`${file}.new`, JSON.stringify(value, (_, v) => (typeof v === "bigint" ? v.toString() : v), 1), { mode: 0o600 });
  renameSync(`${file}.new`, file);
}

export class Ringer {
  constructor({ dir, plug, repeatSeconds = 120, quietSeconds = 3600, name = "alarms" }) {
    Object.assign(this, { dir, plug, repeatMs: repeatSeconds * 1000, quietMs: quietSeconds * 1000 });
    mkdirSync(join(dir, "answers"), { recursive: true });
    this.file = join(dir, `${name}.json`);
    this.open = readJson(this.file, {});
  }

  /** an answer left by answer.mjs, or one that the plug knows of */
  async answerOf(a, now) {
    const file = join(this.dir, "answers", `${a.id}.json`);
    try {
      const left = readJson(file, null);
      if (left) { rmSync(file); return left.by ?? "somebody"; }
    } catch (e) { console.error(`the answer for ${a.id} cannot be read, it goes on ringing: ${e.code ?? e.name}`); } // never stops the other alarms
    if (!a.receipt || !this.plug.answered) return null;
    try { return await this.plug.answered(a.receipt); } catch { return null; } // not known: it goes on ringing
  }

  /**
   * `findings`: everything that is wrong now. `looked(key)`: was what could have found `key` looked at this time? An alarm whose check
   * did not run is not over. Returns what rang and what could not be rung.
   */
  async pass(findings, { now = Date.now(), looked = () => true } = {}) {
    const rang = [], failed = [], found = new Map(findings.map((f) => [f.key, f]));
    for (const a of Object.values(this.open)) {
      const who = await this.answerOf(a, now);
      if (who && !a.answeredAt) Object.assign(a, { answeredAt: now, answeredBy: who, answeredLevel: a.level ?? 0, receipt: null });
    }
    for (const [key, f] of found) {
      const level = String(f.level ?? 0);
      let a = this.open[key];
      if (!a) {
        a = this.open[key] = { id: idOf(key), key, since: now, rings: 0, lastRung: null };
        try { rmSync(join(this.dir, "answers", `${a.id}.json`), { force: true }); } catch {} // left over from the last time: not an answer to this
      } else if (a.answeredAt && !f.once && (worse(level, a.answeredLevel) || now - a.answeredAt >= this.quietMs)) Object.assign(a, { answeredAt: null, answeredBy: null, lastRung: null });
      else if (!a.answeredAt && worse(level, a.level)) a.lastRung = null;
      Object.assign(a, { title: f.title, text: f.text, level, overAt: null });
    }
    for (const [key, a] of Object.entries(this.open)) {
      if (!found.has(key) && looked(key)) { if (a.answeredAt) { delete this.open[key]; continue; } a.overAt ??= now; }
      if (a.answeredAt || (a.lastRung !== null && now - a.lastRung < this.repeatMs)) continue;
      const over = a.overAt ? ` It stopped by itself at ${new Date(a.overAt).toISOString()}; it still wants an answer.` : "";
      try {
        a.receipt = (await this.plug.ring({ id: a.id, title: a.title, text: a.text + over, since: a.since, rings: a.rings + 1 })) ?? null;
        a.rings++; a.lastRung = now; rang.push(a);
      } catch (e) { failed.push(`${a.id}: ${String(e.message).slice(0, 160)}`); } // tried again at the next pass
    }
    writeJson(this.file, this.open);
    return { rang, failed };
  }

  static answersIn(dir) { try { return readdirSync(join(dir, "answers")); } catch { return []; } }
}
