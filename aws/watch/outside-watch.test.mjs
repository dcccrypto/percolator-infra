import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { judge } from "./outside-watch.mjs";

const cfg = JSON.parse(readFileSync(new URL("./outside-watch.json", import.meta.url), "utf8"));
const good = { markets: [{ id: "M", priceAgeMs: 900 }], peers: 2 };
const seen = (bodies = [good, good, good], over = {}) => ({
  servers: cfg.servers.map((url, i) => (bodies[i] ? { url, body: bodies[i] } : { url, error: "ECONNREFUSED" })),
  indexer: { body: { behind: false, lastPassAgeSec: 20 } }, wallets: cfg.wallets.map((w) => ({ ...w, lamports: 5e9 })), ...over,
});

test("all well says nothing; no market is no old price", () => {
  assert.deepEqual(judge(seen()), []);
  assert.deepEqual(judge(seen([good, good, { markets: [], peers: 1 }])), []);
});

test("one server gone is said; two gone is said first and plainly: orders stand", () => {
  assert.deepEqual(judge(seen([good, good, null])), ["devnet-price-3.percolator.trade: no answer (ECONNREFUSED)"]);
  const two = judge(seen([good, null, null]));
  assert.match(two[0], /ORDERS STAND: 1 of 3/);
});

test("an old price, or a server alone, is not sound", () => {
  const old = judge(seen([good, { markets: [{ id: "M", priceAgeMs: 120_000 }], peers: 2 }, { markets: [{ id: "M", priceAgeMs: null }], peers: 2 }]));
  assert.match(old[0], /ORDERS STAND/);
  assert.equal(old.filter((l) => /younger than 60 s/.test(l)).length, 2);
  assert.match(judge(seen([good, good, { ...good, peers: 0 }])).join(), /no other price server/);
});

test("the indexer and the wallets are watched", () => {
  assert.match(judge(seen(undefined, { indexer: { error: "status 503" } })).join(), /indexer: no answer \(status 503\)/);
  assert.match(judge(seen(undefined, { indexer: { body: { behind: true, lastPassAgeSec: 20 } } })).join(), /indexer: behind/);
  const w = cfg.wallets.map((x, i) => ({ ...x, lamports: i === 0 ? 0.1e9 : i === 3 ? 2e9 : 5e9 }));
  w[1] = { ...cfg.wallets[1], error: "status 429" };
  const out = judge(seen(undefined, { wallets: w })).join("\n");
  assert.match(out, /price key 0: 0\.100 SOL, under 0\.3/);
  assert.match(out, /AWS keeper: 2\.000 SOL, under 3/);
  assert.match(out, /price key 1: its balance could not be read/);
});

test("a keeper that has gone quiet, or cannot be asked about, is said", () => {
  const [mac, aws] = ["mac", "aws"].map((name, i) => ({ role: "saver", name, pubkey: String(i + 1).repeat(44), at: 1_000 }));
  assert.deepEqual(judge(seen(undefined, { keepers: [mac, aws], now: 1_100_000 })), []);
  assert.match(judge(seen(undefined, { keepers: [mac, { ...aws, at: 1_700 }], now: 1_700_000 })).join(), /saver mac .* while aws signs/);
  assert.match(judge(seen(undefined, { keepers: [{ ...mac, at: undefined, error: "status 429" }], now: 1_100_000 })).join(), /saver mac: whether it signs could not be read \(status 429\)/);
});

test("the limit store is asked when it is named, and its silence is said", () => {
  assert.deepEqual(judge(seen(undefined, { limits: { body: { ok: true } } })), []);
  for (const limits of [{ error: "status 502" }, { body: {} }]) assert.match(judge(seen(undefined, { limits })).join(), /limit store: no answer .*faucet is closed/);
});

test("the list names a saver and a helper on each side, and watches the wallet of each one in the main task", () => {
  const named = cfg.keepers.split(",").map((k) => k.split("="));
  assert.deepEqual(named.map(([n]) => n).sort(), ["helper:aws", "helper:mac", "saver:aws", "saver:mac"]);
  for (const [n, address] of named) if (n.endsWith(":aws")) assert.ok(cfg.wallets.some((w) => w.pubkey === address), n);
});

test("the limit store of the site is among the names asked", () => {
  assert.equal(cfg.limits, "https://devnet-limits.percolator.trade/health");
});
