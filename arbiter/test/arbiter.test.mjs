// Black-box tests of the lease arbiter against `wrangler dev` (local workerd + DO storage). Run: npm test
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { writeFileSync, rmSync } from "node:fs";

// ARBITER_URL + ARBITER_TEST_SECRET: run against a deployed arbiter (lease env "test") instead of a local wrangler dev
const REMOTE = process.env.ARBITER_URL;
const PORT = 8799 + Math.floor(Math.random() * 100), BASE = REMOTE ?? `http://127.0.0.1:${PORT}`;
const SECRET = REMOTE ? process.env.ARBITER_TEST_SECRET : randomBytes(32).toString("hex");
const RUN = randomUUID().slice(0, 8); // fresh lease names per run (remote state persists)
let dev;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function call(name, op, body, { secret = SECRET, nonce = randomUUID(), ts = Date.now(), raw } = {}) {
  const b = raw ?? JSON.stringify({ ...body, ts, nonce });
  const sig = createHmac("sha256", secret).update(`${name}\n${op}\n${b}`).digest("hex");
  const r = await fetch(`${BASE}/v1/lease/${name}/${op}`, { method: "POST", body: b, headers: { "x-lease-sig": sig } });
  return { status: r.status, body: await r.json() };
}

before(async () => {
  if (REMOTE) return;
  writeFileSync(".dev.vars", `LEASE_HMAC_TEST=${SECRET}\n`);
  rmSync(".wrangler/state", { recursive: true, force: true });
  dev = spawn("npx", ["wrangler", "dev", "--port", String(PORT), "--ip", "127.0.0.1"], { stdio: "ignore", detached: true });
  for (let i = 0; i < 120; i++) { try { if ((await fetch(`${BASE}/health`)).ok) return; } catch {} await sleep(500); }
  throw new Error("wrangler dev did not start");
});
after(() => { if (REMOTE) return; try { process.kill(-dev.pid, "SIGTERM"); } catch {} rmSync(".dev.vars", { force: true }); });

test("acquire, exclusivity, ceiling monotone, expiry -> new epoch with drainFloor = old ceiling", async () => {
  const L = `test/k1-${RUN}`;
  let r = await call(L, "acquire", { holder: "A/1", ttlMs: 5000 });
  assert.equal(r.status, 200); assert.equal(r.body.granted, true); assert.equal(r.body.epoch, 1); assert.equal(r.body.drainFloor, 0);
  r = await call(L, "acquire", { holder: "B/1", ttlMs: 5000 });
  assert.equal(r.body.granted, false); assert.equal(r.body.holder, "A/1");
  r = await call(L, "renew", { holder: "A/1", epoch: 1, ceiling: 1000 });
  assert.equal(r.body.granted, true); assert.equal(r.body.ceiling, 1000);
  r = await call(L, "renew", { holder: "A/1", epoch: 1, ceiling: 900 });
  assert.equal(r.body.ceiling, 1000, "ceiling never decreases");
  r = await call(L, "renew", { holder: "A/1", epoch: 2, ceiling: 5000 });
  assert.equal(r.body.granted, false, "wrong epoch refused"); assert.equal(r.body.ceiling, 1000);
  await sleep(5600);
  r = await call(L, "renew", { holder: "A/1", epoch: 1, ceiling: 2000 });
  assert.equal(r.body.granted, false, "renew after expiry refused"); assert.equal(r.body.ceiling, 1000);
  r = await call(L, "acquire", { holder: "B/1", ttlMs: 5000 });
  assert.equal(r.body.granted, true); assert.equal(r.body.epoch, 2); assert.equal(r.body.drainFloor, 1000);
  r = await call(L, "renew", { holder: "A/1", epoch: 1, ceiling: 3000 });
  assert.equal(r.body.granted, false, "old holder cannot renew after takeover"); assert.equal(r.body.lost, true);
  r = await call(L, "status", {});
  assert.equal(r.body.ceiling, 1000, "old epoch could not raise the ceiling after takeover");
});

test("release -> next holder gets a new epoch and still drains", async () => {
  const L = `test/k2-${RUN}`;
  await call(L, "acquire", { holder: "A/1", ttlMs: 30000 });
  await call(L, "renew", { holder: "A/1", epoch: 1, ceiling: 777 });
  let r = await call(L, "release", { holder: "B/x", epoch: 1 });
  assert.equal(r.body.released, false, "only the holder releases");
  r = await call(L, "release", { holder: "A/1", epoch: 1 });
  assert.equal(r.body.released, true);
  r = await call(L, "acquire", { holder: "B/1", ttlMs: 30000 });
  assert.equal(r.body.granted, true); assert.equal(r.body.epoch, 2); assert.equal(r.body.drainFloor, 777);
});

test("concurrent acquires on a free lease: exactly one winner", async () => {
  const L = `test/k3-${RUN}`;
  const rs = await Promise.all(Array.from({ length: 12 }, (_, i) => call(L, "acquire", { holder: `H/${i}`, ttlMs: 30000 })));
  assert.equal(rs.filter((r) => r.body.granted).length, 1);
  assert.equal(new Set(rs.map((r) => r.body.holder)).size, 1);
});

test("auth: bad signature, wrong secret, replayed nonce, stale ts, bad name, bad ttl", async () => {
  const L = `test/k4-${RUN}`;
  assert.equal((await call(L, "acquire", { holder: "A/1", ttlMs: 5000 }, { secret: "x".repeat(64) })).status, 401);
  const nonce = randomUUID(), ts = Date.now();
  assert.equal((await call(L, "acquire", { holder: "A/1", ttlMs: 5000 }, { nonce, ts })).status, 200);
  assert.equal((await call(L, "acquire", { holder: "A/1", ttlMs: 5000 }, { nonce, ts })).status, 409, "replay refused");
  assert.equal((await call(L, "acquire", { holder: "A/1", ttlMs: 5000 }, { ts: Date.now() - 60000 })).status, 409, "stale refused");
  assert.equal((await call(`mainnet/k4-${RUN}`, "acquire", { holder: "A/1", ttlMs: 5000 })).status, 503, "env without secret (mainnet not configured) refused");
  assert.equal((await call(L, "acquire", { holder: "A/1", ttlMs: 999999 })).status, 400);
  assert.equal((await call(L, "acquire", { holder: "bad holder!", ttlMs: 5000 })).status, 400);
  const r = await fetch(`${BASE}/v1/lease/test/k4-${RUN}/acquire`, { method: "POST", body: "{}" });
  assert.equal(r.status, 401, "unsigned refused");
});
