/**
 * An alarm stays until a person has answered it, also when what caused it is over. Until then it rings again and again.
 *
 * A finding: { key, title, text, step?, group?, slow?, level? }
 *   `group`  findings of one kind are one alarm: one ring with a count, not one for each. Without it the finding is alone.
 *   `step`   what to do first; it is told first.
 *   `level`  (a whole number as a string or bigint) says how bad, for "got worse".
 *   `slow`   anybody can cause it for a few cents (an upload in our name, a program made longer): at most one ring an hour, and
 *            after an answer it stays quiet until there is a new one.
 * An answer covers what the answered ring told. What is new or worse since then rings (at once; `slow` within the hour). What is
 * answered and still stands rings again after `quietSeconds`.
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

const HOUR = 3_600_000, RECEIPTS = 30;
const levels = (items) => Object.fromEntries(Object.entries(items).map(([k, i]) => [k, i.level]));
/** of what stands: what was not told by `told`, or has got worse since */
const newer = (items, told) => Object.entries(items).filter(([k, i]) => told?.[k] === undefined || worse(i.level, told[k]));

/** one message for a kind: the newest first, its step before everything, then how many and which */
function message(a) {
  const all = Object.values(a.items).sort((x, y) => Number(!!y.ours) - Number(!!x.ours) || y.at - x.at || (worse(y.level, x.level) ? 1 : -1)), [top, ...others] = all;
  const fresh = a.covers ? newer(a.items, a.covers).length : 0;
  const more = others.length ? ` ALSO ${others.slice(0, 8).map((i) => i.what ?? i.title).join("; ")}${others.length > 8 ? `; and ${others.length - 8} more` : ""}.` : "";
  const count = all.length > 1 ? `${all.length} of this kind${fresh ? `, ${fresh} new since the answer` : ""}. ` : "";
  return { title: all.length > 1 ? `${top.title} (${all.length})` : top.title, text: `${top.step ? `First: ${top.step}\n` : ""}${count}${top.text}${more}` };
}

export class Ringer {
  constructor({ dir, plug, repeatSeconds = 120, quietSeconds = 3600, name = "alarms" }) {
    Object.assign(this, { dir, plug, repeatMs: repeatSeconds * 1000, quietMs: quietSeconds * 1000 });
    mkdirSync(join(dir, "answers"), { recursive: true });
    this.file = join(dir, `${name}.json`);
    this.open = readJson(this.file, {});
  }

  /** an answer left by answer.mjs, or one that the plug knows of for any ring so far: who, and what that ring had told */
  async answerOf(a) {
    const file = join(this.dir, "answers", `${a.id}.json`);
    try {
      const left = readJson(file, null);
      if (left) { rmSync(file); return { by: left.by ?? "somebody", covers: a.told ?? levels(a.items) }; }
    } catch (e) { console.error(`the answer for ${a.id} cannot be read, it goes on ringing: ${e.code ?? e.name}`); } // never stops the other alarms
    if (!this.plug.answered) return null;
    for (const r of [...(a.receipts ?? [])].reverse()) {
      try { const by = await this.plug.answered(r.receipt); if (by) return { by, covers: r.told }; } catch { /* not known: it goes on ringing */ }
    }
    return null;
  }

  /**
   * `findings`: everything that is wrong now. `looked(key)`: was what could have found `key` looked at this time? An alarm whose check
   * did not run is not over. Returns what rang and what could not be rung.
   */
  async pass(findings, { now = Date.now(), looked = () => true } = {}) {
    const rang = [], failed = [], groups = new Map(), found = new Set();
    for (const a of Object.values(this.open)) {
      const got = await this.answerOf(a);
      if (got) Object.assign(a, { answeredAt: a.answeredAt ?? now, answeredBy: got.by, covers: { ...a.covers, ...got.covers }, receipts: [] });
    }
    for (const f of findings) { const g = f.group ?? f.key; found.add(f.key); (groups.get(g) ?? groups.set(g, []).get(g)).push(f); }
    for (const [group, list] of groups) {
      let a = this.open[group];
      if (!a) {
        a = this.open[group] = { id: idOf(group), key: group, since: now, rings: 0, lastRung: null, items: {} };
        try { rmSync(join(this.dir, "answers", `${a.id}.json`), { force: true }); } catch {} // left over from the last time: not an answer to this
      }
      for (const f of list) a.items[f.key] = { title: f.title, text: f.text, step: f.step, what: f.what, ours: f.ours, level: String(f.level ?? 0), at: a.items[f.key]?.at ?? now };
      a.slow = list.every((f) => f.slow);
      a.overAt = null;
    }
    for (const [group, a] of Object.entries(this.open)) {
      const gone = Object.keys(a.items).filter((k) => !found.has(k) && looked(k));
      if (gone.length === Object.keys(a.items).length) { if (a.answeredAt) { delete this.open[group]; continue; } a.overAt ??= now; }
      else for (const k of gone) { delete a.items[k]; for (const told of [a.covers, a.told, ...(a.receipts ?? []).map((r) => r.told)]) delete told?.[k]; } // what comes back is new
      const hourPassed = a.lastRung === null || now - a.lastRung >= HOUR;
      if (a.answeredAt) {
        const fresh = newer(a.items, a.covers).length > 0;
        if (!(a.slow ? fresh && hourPassed : fresh || now - a.answeredAt >= this.quietMs)) continue;
        Object.assign(a, { answeredAt: null, answeredBy: null, lastRung: null });
      } else if (a.lastRung !== null) {
        const due = a.slow ? hourPassed : newer(a.items, a.told).length > 0 || now - a.lastRung >= this.repeatMs;
        if (!due) continue;
      }
      const { title, text } = message(a), told = levels(a.items);
      const over = a.overAt ? ` It stopped by itself at ${new Date(a.overAt).toISOString()}; it still wants an answer.` : "";
      try {
        const receipt = (await this.plug.ring({ id: a.id, title, text: text + over, since: a.since, rings: a.rings + 1 })) ?? null;
        if (receipt !== null) a.receipts = [...(a.receipts ?? []), { receipt, told }].slice(-RECEIPTS);
        a.told = told; a.rings++; a.lastRung = now; rang.push({ ...a, title, text });
      } catch (e) { failed.push(`${a.id}: ${String(e.message).slice(0, 160)}`); } // tried again at the next pass
    }
    writeJson(this.file, this.open);
    return { rang, failed };
  }

  static answersIn(dir) { try { return readdirSync(join(dir, "answers")); } catch { return []; } }
}
