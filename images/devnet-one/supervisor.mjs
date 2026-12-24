// Process supervisor of the one-container devnet stack. No dependencies.
// Rules: every process restarts alone, with backoff, and never stops another one. A new copy starts only after the old one has exited
// (a keeper never runs twice). Children get exactly the environment given here (nothing inherited, so no secret leaks into them) and their own uid.
import { spawn } from "node:child_process";

const DEFAULTS = { graceMs: 60_000, everyMs: 30_000, failures: 3, backoffMinMs: 1_000, backoffMaxMs: 60_000, stableMs: 600_000, stopMs: 20_000 };

/** Replace every secret string in a line. */
export function redactor(secrets) {
  const list = [...new Set(secrets.filter((s) => typeof s === "string" && s.length >= 8))].sort((a, b) => b.length - a.length);
  return (line) => list.reduce((l, s) => (l.includes(s) ? l.split(s).join("***") : l), line);
}

export class Supervisor {
  /**
   * specs: { name, cmd: [bin, ...args], env, cwd?, uid?, after?: [names that must have been ready once], oneShot?, stopPhase? (0 stops first),
   *          ready?: async () => bool, alive?: async ({ startedAt }) => bool, refused?: "reason" (never started), + any key of DEFAULTS }
   */
  constructor(specs, { log = (l) => console.log(l), redact = (l) => l, tickMs = 500, alertEveryMs = 300_000, checkEveryMs = 30_000, notes = () => [] } = {}) {
    this.log = log; this.redact = redact; this.tickMs = tickMs; this.alertEveryMs = alertEveryMs; this.checkEveryMs = checkEveryMs; this.notes = notes; this.nextCheck = 0;
    this.stopping = false; this.lastAlert = 0;
    const names = new Set(specs.map((s) => s.name));
    for (const s of specs) for (const d of s.after ?? []) if (!names.has(d)) throw new Error(`${s.name} waits for unknown process ${d}`);
    this.procs = new Map(specs.map((s) => [s.name, {
      spec: { ...DEFAULTS, ...s }, state: s.refused ? "refused" : "waiting", child: null, everReady: false, attempts: 0, restarts: [],
      failures: 0, startedAt: 0, nextAt: 0, nextProbe: 0, probing: false, since: Date.now(), lastExit: null,
    }]));
  }

  start() {
    for (const p of this.procs.values()) if (p.state === "refused") this.log(`ALERT devnet-one process=${p.spec.name} refused: ${p.spec.refused}`);
    this.timer = setInterval(() => this.tick(), this.tickMs);
    this.tick();
  }

  #depsReady(p) { return (p.spec.after ?? []).every((d) => this.procs.get(d).everReady); }

  #spawn(p) {
    const { spec } = p;
    const asRoot = process.getuid?.() === 0;
    let child;
    try {
      child = spawn(spec.cmd[0], spec.cmd.slice(1), {
        cwd: spec.cwd, env: spec.env ?? {}, stdio: ["ignore", "pipe", "pipe"], detached: true, // own process group: a kill takes its helpers too
        ...(asRoot && spec.uid !== undefined ? { uid: spec.uid, gid: spec.uid } : {}),
      });
    } catch (e) { this.#exited(p, `spawn failed: ${e.message}`, 1); return; }
    p.child = child; p.state = "running"; p.startedAt = Date.now(); p.since = p.startedAt; p.failures = 0; p.nextProbe = p.startedAt;
    for (const stream of [child.stdout, child.stderr]) this.#pipe(spec.name, stream);
    let done = false;
    const end = (why, code) => { if (done) return; done = true; this.#exited(p, why, code); };
    child.on("error", (e) => end(`spawn failed: ${e.message}`, 1));
    child.on("exit", (code, signal) => { this.#signalGroup(child, "SIGKILL"); end(signal ? `signal ${signal}` : `code ${code}`, code ?? 1); });
    if (!spec.oneShot && !spec.ready) p.everReady = true;
    this.log(`sup: ${spec.name} started pid ${child.pid}`);
  }

  #pipe(name, stream) {
    let rest = "";
    const out = (line) => this.log(`[${name}] ${this.redact(line)}`);
    stream.setEncoding("utf8");
    stream.on("data", (d) => {
      const lines = (rest + d).split("\n"); rest = lines.pop();
      for (const l of lines) out(l);
      if (rest.length > 16_384) { out(rest); rest = ""; }
    });
    stream.on("end", () => { if (rest) out(rest); });
  }

  #exited(p, why, code) {
    const { spec } = p, now = Date.now();
    p.child = null; p.lastExit = why; p.since = now;
    if (this.stopping) { p.state = "stopped"; return; }
    if (spec.oneShot && code === 0) { p.state = "done"; p.everReady = true; this.log(`sup: ${spec.name} done`); return; }
    if (p.startedAt && now - p.startedAt > spec.stableMs) p.attempts = 0;
    const delay = Math.min(spec.backoffMaxMs, spec.backoffMinMs * 2 ** Math.min(p.attempts, 20));
    p.attempts++; p.restarts = [...p.restarts.filter((t) => now - t < 3_600_000), now];
    p.state = "backoff"; p.nextAt = now + delay;
    this.log(`sup: ${spec.name} ended (${why}), again in ${Math.round(delay / 1000)} s`);
  }

  #signalGroup(child, signal) {
    if (!child?.pid) return;
    try { process.kill(-child.pid, signal); } catch { try { child.kill(signal); } catch { /* already gone */ } }
  }

  /** SIGTERM, then SIGKILL after stopMs. Resolves when the process has exited. */
  #kill(p) {
    const child = p.child;
    if (!child || child.exitCode !== null || child.signalCode !== null) return Promise.resolve();
    if (p.killing?.child === child) return p.killing.done;
    const done = new Promise((resolve) => {
      const hard = setTimeout(() => this.#signalGroup(child, "SIGKILL"), p.spec.stopMs);
      child.once("exit", () => { clearTimeout(hard); resolve(); });
      this.#signalGroup(child, "SIGTERM");
    });
    p.killing = { child, done };
    return done;
  }

  async #probe(p, fn) {
    let timer;
    try { return await Promise.race([Promise.resolve(fn({ startedAt: p.startedAt })), new Promise((r) => { timer = setTimeout(() => r(false), 10_000); })]); }
    catch { return false; }
    finally { clearTimeout(timer); }
  }

  tick() {
    if (this.stopping) return;
    const now = Date.now();
    for (const p of this.procs.values()) {
      const { spec } = p;
      if ((p.state === "waiting" || (p.state === "backoff" && now >= p.nextAt)) && this.#depsReady(p)) { this.#spawn(p); continue; }
      if (p.state !== "running" || p.probing || p.killing?.child === p.child) continue;
      if (spec.ready && !p.everReady) {
        p.probing = true;
        void this.#probe(p, spec.ready).then((ok) => { p.probing = false; if (ok) { p.everReady = true; this.log(`sup: ${spec.name} ready`); } });
      } else if (spec.alive && now - p.startedAt >= spec.graceMs && now >= p.nextProbe) {
        p.probing = true; p.nextProbe = now + spec.everyMs;
        const child = p.child;
        void this.#probe(p, spec.alive).then((ok) => {
          p.probing = false;
          if (p.child !== child || this.stopping) return;
          p.failures = ok ? 0 : p.failures + 1;
          if (p.failures >= spec.failures) { this.log(`ALERT devnet-one process=${spec.name} was not alive (${p.failures} failed checks), restarting it`); p.failures = 0; void this.#kill(p); }
        });
      }
    }
    if (now >= this.nextCheck) {
      this.nextCheck = now + this.checkEveryMs;
      const found = this.alerts(now); // every time, so that "bad for 10 minutes" can be measured
      if (found.length && now - this.lastAlert >= this.alertEveryMs) { this.lastAlert = now; for (const a of found) this.log(`ALERT devnet-one ${a}`); }
    }
  }

  /** What a person should look at. A CloudWatch metric filter turns these lines into an e-mail. */
  alerts(now = Date.now()) {
    const out = [];
    for (const p of this.procs.values()) {
      const n = p.spec.name, recent = p.restarts.filter((t) => now - t < 3_600_000).length;
      if (p.state === "refused") out.push(`process=${n} refused: ${p.spec.refused}`);
      else if (recent >= 3) out.push(`process=${n} restarted ${recent} times in 1 h (last: ${p.lastExit})`);
      else if ((p.state === "waiting" || p.state === "backoff") && now - p.since > 300_000) out.push(`process=${n} not running for 5 min`);
      else if (p.spec.oneShot && p.state === "running" && now - p.since > 900_000) out.push(`process=${n} still running after 15 min`);
    }
    return [...out, ...this.notes(now)];
  }

  status() {
    return Object.fromEntries([...this.procs.values()].map((p) => [p.spec.name, { state: p.state, pid: p.child?.pid ?? null, restarts1h: p.restarts.length, ready: p.everReady, lastExit: p.lastExit }]));
  }

  /** Stops phase by phase (stopPhase 0 first), each phase in parallel, so the database copy outlives its writer. */
  async stop() {
    this.stopping = true; clearInterval(this.timer);
    const phases = [...new Set([...this.procs.values()].map((p) => p.spec.stopPhase ?? 0))].sort((a, b) => a - b);
    for (const phase of phases) await Promise.all([...this.procs.values()].filter((p) => (p.spec.stopPhase ?? 0) === phase).map((p) => this.#kill(p)));
  }
}
