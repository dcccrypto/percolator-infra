// node --test images/devnet-one/*.test.mjs  (real child processes, millisecond timings)
import { test } from "node:test";
import assert from "node:assert/strict";
import { redactor, Supervisor } from "./supervisor.mjs";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, what, ms = 8_000) => { const end = Date.now() + ms; while (!fn()) { assert.ok(Date.now() < end, `timed out: ${what}`); await sleep(20); } };
const node = (code) => [process.execPath, "-e", code];
const forever = node("setInterval(()=>{},1000)");
const fast = { backoffMinMs: 20, backoffMaxMs: 40, stopMs: 200 };
const make = (specs, opts = {}) => {
  const lines = [];
  const sup = new Supervisor(specs.map((s) => ({ ...fast, ...s })), { log: (l) => lines.push(l), tickMs: 10, ...opts });
  return { sup, lines, st: (n) => sup.status()[n], run: async (fn) => { sup.start(); try { await fn(); } finally { await sup.stop(); } } };
};
const gone = (pid) => { try { process.kill(pid, 0); return false; } catch { return true; } };

test("a crash loop restarts alone: the other processes keep their pid", async () => {
  const t = make([{ name: "bad", cmd: node("process.exit(3)") }, { name: "keeper", cmd: forever }, { name: "indexer", cmd: forever }]);
  await t.run(async () => {
    await until(() => t.st("keeper").pid && t.st("indexer").pid, "start");
    const before = [t.st("keeper").pid, t.st("indexer").pid];
    await until(() => t.st("bad").restarts1h >= 4, "bad restarts");
    assert.deepEqual([t.st("keeper").pid, t.st("indexer").pid], before);
    assert.equal(t.st("keeper").restarts1h + t.st("indexer").restarts1h, 0);
    assert.ok(t.sup.alerts().some((a) => a.startsWith("process=bad restarted")));
    assert.ok(!t.sup.alerts().some((a) => a.includes("process=keeper")));
  });
});

test("a dependent waits until the one-shot SUCCEEDED, however often it fails", async () => {
  let ok = false;
  const flag = `/tmp/sup-restore-${process.pid}-${Date.now()}`;
  const { writeFileSync, rmSync } = await import("node:fs");
  const t = make([{ name: "restore", oneShot: true, cmd: node(`process.exit(require('fs').existsSync('${flag}')?0:1)`) }, { name: "indexer", after: ["restore"], cmd: forever }]);
  await t.run(async () => {
    await until(() => t.st("restore").restarts1h >= 3, "restore retries");
    assert.equal(t.st("indexer").pid, null);
    assert.equal(t.st("indexer").state, "waiting");
    writeFileSync(flag, ""); ok = true;
    await until(() => t.st("indexer").pid, "indexer starts after the restore");
    assert.equal(t.st("restore").state, "done");
    await sleep(100);
    assert.equal(t.st("restore").state, "done"); // never run again
  });
  rmSync(flag, { force: true });
  assert.ok(ok);
});

test("a dependent waits for the ready probe", async () => {
  let ready = false;
  const t = make([{ name: "gateway", cmd: forever, ready: async () => ready }, { name: "keeper", after: ["gateway"], cmd: forever }]);
  await t.run(async () => {
    await sleep(150);
    assert.equal(t.st("keeper").pid, null);
    ready = true;
    await until(() => t.st("keeper").pid, "keeper after ready");
  });
});

test("a failed liveness check restarts that process only, after its grace time and failure count", async () => {
  let checks = 0;
  const t = make([{ name: "indexer", cmd: forever, alive: async () => { checks++; return false; }, graceMs: 200, everyMs: 20, failures: 3 }, { name: "keeper", cmd: forever }]);
  await t.run(async () => {
    await until(() => t.st("indexer").pid, "start");
    const first = t.st("indexer").pid, keeper = t.st("keeper").pid;
    await sleep(100);
    assert.equal(checks, 0, "no check inside the grace time");
    await until(() => t.st("indexer").pid && t.st("indexer").pid !== first, "restarted");
    assert.ok(checks >= 3);
    assert.equal(t.st("keeper").pid, keeper);
    assert.ok(t.lines.some((l) => l.startsWith("ALERT devnet-one process=indexer was not alive")), "a liveness restart is said out loud");
  });
});

test("one good check resets the failure count", async () => {
  let n = 0;
  const t = make([{ name: "x", cmd: forever, alive: async () => ++n % 3 === 0, graceMs: 0, everyMs: 10, failures: 3 }]);
  await t.run(async () => { await until(() => n > 12, "checks"); assert.equal(t.st("x").restarts1h, 0); });
});

test("never two copies: the new one starts only after the old one is gone, also when it ignores SIGTERM", async () => {
  // the check fails only once the current copy has said "up", i.e. its SIGTERM handler is installed, however slow the machine is
  let lines = [];
  const alive = async () => lines.filter((l) => l === "[keeper] up").length < lines.filter((l) => l.startsWith("sup: keeper started")).length;
  const t = make([{ name: "keeper", cmd: node("process.on('SIGTERM',()=>{});setInterval(()=>{},1000);console.log('up')"), alive, graceMs: 0, everyMs: 20, failures: 1, stopMs: 300 }]);
  lines = t.lines;
  const overlaps = [];
  await t.run(async () => {
    const seen = [];
    const end = Date.now() + 8_000;
    while (seen.length < 3 && Date.now() < end) {
      const pid = t.st("keeper").pid;
      if (pid && !seen.includes(pid)) { for (const old of seen) if (!gone(old)) overlaps.push([old, pid]); seen.push(pid); }
      await sleep(5);
    }
    assert.equal(seen.length, 3);
  });
  assert.deepEqual(overlaps, []);
});

test("stop goes phase by phase: the writer is gone before the database copy gets SIGTERM", async () => {
  const lines = [];
  const slowStop = (name, ms) => node(`process.on('SIGTERM',()=>setTimeout(()=>{console.log('${name} out '+Date.now());process.exit(0)},${ms}));console.log('up');setInterval(()=>{},1000)`);
  const sup = new Supervisor([{ name: "litestream", cmd: slowStop("litestream", 10), stopPhase: 2, stopMs: 5_000 }, { name: "indexer", cmd: slowStop("indexer", 250), stopPhase: 1, stopMs: 5_000 }], { log: (l) => lines.push(l), tickMs: 10 });
  sup.start();
  await until(() => lines.filter((l) => l.endsWith(" up")).length === 2, "both up");
  await sup.stop();
  await sleep(50);
  const at = (n) => Number(lines.find((l) => l.includes(`${n} out`)).split(" ").pop());
  assert.ok(at("indexer") <= at("litestream") - 5, lines.join("\n"));
});

test("children get only the environment given, and their output is redacted", async () => {
  process.env.SUP_TEST_LEAK = "leak-value-123456";
  const secret = "s3cr3t-value-abcdef";
  const lines = [];
  const sup = new Supervisor([{ name: "x", env: { A: secret }, cmd: node("console.log('env', JSON.stringify(process.env)); console.error('err', process.env.A); setInterval(()=>{},1000)") }], { log: (l) => lines.push(l), redact: redactor([secret]), tickMs: 10 });
  sup.start();
  await until(() => lines.some((l) => l.startsWith("[x] env")) && lines.some((l) => l.startsWith("[x] err")), "output");
  await sup.stop();
  const all = lines.join("\n");
  assert.ok(!all.includes("leak-value-123456"), "the supervisor's own environment reached a child");
  assert.ok(!all.includes(secret), "a secret reached the log");
  assert.ok(all.includes("err ***"));
});

test("a refused process never starts, raises an alert, and the others run", async () => {
  const t = make([{ name: "keeper", cmd: forever, refused: "a key of the Mac" }, { name: "indexer", cmd: forever }]);
  await t.run(async () => {
    await until(() => t.st("indexer").pid, "indexer");
    await sleep(100);
    assert.equal(t.st("keeper").pid, null);
    assert.ok(t.lines.some((l) => l === "ALERT devnet-one process=keeper refused: a key of the Mac"));
  });
});

test("alerts name what is stuck, and nothing when all is well", async () => {
  const t = make([{ name: "restore", oneShot: true, cmd: forever }, { name: "indexer", after: ["restore"], cmd: forever }], { notes: () => [] });
  await t.run(async () => {
    await until(() => t.st("restore").pid, "restore");
    assert.deepEqual(t.sup.alerts(), []);
    const later = t.sup.alerts(Date.now() + 1_000_000);
    assert.ok(later.includes("process=indexer not running for 5 min") && later.includes("process=restore still running after 15 min"), later.join("; "));
  });
});

test("a command that does not exist is retried, not fatal", async () => {
  const t = make([{ name: "tunnel", cmd: ["/nonexistent-binary"] }, { name: "keeper", cmd: forever }]);
  await t.run(async () => {
    await until(() => t.st("tunnel").restarts1h >= 2, "retries");
    assert.ok(t.st("keeper").pid);
  });
});

test("slow restarts count over an hour, not 15 minutes", async () => {
  const t = make([{ name: "pusher", cmd: forever }]);
  await t.run(async () => {
    await until(() => t.st("pusher").pid, "start");
    const now = Date.now();
    t.sup.procs.get("pusher").restarts = [now - 1_800_000, now - 1_200_000, now - 600_000]; // one every 10 minutes
    assert.match(t.sup.alerts(now)[0], /process=pusher restarted 3 times/);
  });
});
