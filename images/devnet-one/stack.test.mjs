// The process table and the secret files of the one-container stack. Runs as a normal user (ownership is checked by smoke.sh in the image).
import { test } from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { adminKeys, base58, buildStack, fileFresh, indexerAlive, pubkeyOf, SECRET_ENV, UID, watchWork, withOptions, wsOf } from "./stack.mjs";

const key = () => {
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const seed = privateKey.export({ format: "der", type: "pkcs8" }).subarray(-32), pub = publicKey.export({ format: "der", type: "spki" }).subarray(-32);
  return { text: JSON.stringify([...seed, ...pub]), pub: base58(pub) };
};
const KEEPER = key(), PUSHER = key(), ADMIN = key(), MAC = key();
const gz = (s) => gzipSync(s).toString("base64");
const manifest = (extra = {}) => gz(JSON.stringify({ network: "devnet", genesisHash: "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG", protocolOwner: "OwnerX", programs: { percolator: { id: "P", upgradeAuthority: ADMIN.pub } }, ...extra }));
const RPC = "https://rpc.example/?api-key=abcdefghijklmnopqrstuvwxyz";
const env = (over = {}) => ({
  MANIFEST_GZ_B64: manifest(), LITESTREAM_GZ_B64: gz("dbs: []\n"), GW_UPSTREAMS: "http://127.0.0.1:9", KEEPER_KEYPAIR: KEEPER.text, KEEPER_PUBKEY: KEEPER.pub,
  PUSHER_KEYPAIR: PUSHER.text, PUSHER_PUBKEY: PUSHER.pub, DENY_PUBKEYS: MAC.pub, HERMES_KEY: "hermes-secret-0123456789", TUNNEL_TOKEN: "tunnel-secret-0123456789",
  RPC_URLS: RPC, PYTH_PUSHER: "on", AWS_CONTAINER_CREDENTIALS_RELATIVE_URI: "/v2/credentials/abc", ...over,
});
const least = (over = {}) => {
  const { PUSHER_KEYPAIR, PUSHER_PUBKEY, HERMES_KEY, TUNNEL_TOKEN, PYTH_PUSHER, ...e } = env();
  return { ...e, ...over };
};
const build = (t, e = env()) => {
  const root = mkdtempSync(join(tmpdir(), "stack-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const out = buildStack(e, { run: join(root, "run"), data: join(root, "data"), tmp: join(root, "tmp"), app: "/app" });
  return { ...out, root, spec: (n) => out.specs.find((s) => s.name === n) };
};

test("addresses: base58 and the key derivation", () => {
  assert.equal(base58(new Uint8Array(32)), "1".repeat(32));
  assert.equal(pubkeyOf(KEEPER.text), KEEPER.pub);
  const a = JSON.parse(KEEPER.text); a[40] ^= 1;
  assert.throws(() => pubkeyOf(JSON.stringify(a)), /do not match/);
  assert.throws(() => pubkeyOf("[1,2,3]"), /64 bytes/);
  assert.throws(() => pubkeyOf("secret"), /not JSON/);
});

test("an indexer that has an init command runs it after the restore and before Litestream and the indexer touch the file", (t) => {
  const app = mkdtempSync(join(tmpdir(), "app-"));
  t.after(() => rmSync(app, { recursive: true, force: true }));
  const make = () => {
    const root = mkdtempSync(join(tmpdir(), "stack-"));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    const { specs } = buildStack(least(), { run: join(root, "run"), data: join(root, "data"), tmp: join(root, "tmp"), app });
    return (n) => specs.find((s) => s.name === n);
  };
  const before = make(); // today's indexer has no such command
  assert.equal(before("init"), undefined);
  assert.deepEqual([before("litestream").after, before("indexer").after], [["restore"], ["restore", "gateway"]]);
  mkdirSync(join(app, "indexer/src/lean"), { recursive: true });
  writeFileSync(join(app, "indexer/src/lean/init.ts"), "");
  const s = make(), init = s("init");
  assert.deepEqual([init.after, init.oneShot, init.uid], [["restore"], true, UID.indexer]);
  assert.deepEqual(init.cmd.slice(1), ["--import", "tsx/esm", "src/lean/init.ts", "--db", s("indexer").cmd[s("indexer").cmd.indexOf("--db") + 1]]);
  assert.equal(init.cwd, s("indexer").cwd);
  assert.deepEqual([s("litestream").after, s("indexer").after], [["init"], ["init", "gateway"]]);
});

test("a first start needs the keeper's key and the keyed RPC url only: no tunnel, no pusher, and it says so", (t) => {
  const s = build(t, least());
  assert.deepEqual(s.specs.map((x) => x.name).sort(), ["gateway", "indexer", "keeper", "litestream", "restore"]);
  assert.deepEqual(s.skipped.map((x) => x.split(" ")[0]).sort(), ["pusher", "pushfeed", "tunnel"]);
  assert.equal(build(t, least({ TUNNEL_TOKEN: " \n" })).spec("tunnel")?.name, undefined, "a blank token is no token");
  assert.ok(build(t, least({ TUNNEL_TOKEN: "tunnel-secret-0123456789" })).spec("tunnel"));
});

test("the price pushers are switches, off by default, and on only with everything they need", (t) => {
  const off = env(); delete off.PYTH_PUSHER;
  assert.equal(build(t, off).spec("pusher")?.name, undefined);
  assert.equal(build(t).spec("pusher").refused, null);
  assert.throws(() => build(t, least({ PYTH_PUSHER: "on" })), /HERMES_KEY is required/);
  assert.throws(() => build(t, env({ PYTH_PUSHER: "yes" })), /PYTH_PUSHER is on or off/);
});

test("the keeper is the launch keeper of the Mac: no takeover portfolio, no money, no websocket unless given", (t) => {
  const k = build(t, least()).spec("keeper"), e = k.env;
  assert.equal(e.LEAN_KEEPER, "launch");
  assert.equal(e.LEAN_MANIFEST, e.LEAN_STACK_MANIFEST);
  assert.equal(e.LEAN_RPC_PER_MIN, "240");
  assert.equal(e.LEAN_MAX_MARKETS, "250");
  assert.equal(e.LEAN_WS_URL, "off");
  assert.ok(!Object.keys(e).some((n) => n.startsWith("LIQ_")));
  assert.match(e.LEAN_RPC_URL, /^http:\/\/127\.0\.0\.1:8821\/keeper$/);
  assert.equal(build(t, least({ KEEPER_WS_URL: "wss://api.devnet.solana.com" })).spec("keeper").env.LEAN_WS_URL, "wss://api.devnet.solana.com");
});

test("keyed RPC: the gateway asks it first at the plan's rate; the websockets use the same key or the indexer's own", (t) => {
  assert.equal(withOptions(RPC), `${RPC};rate=60;notmethods=getProgramAccounts`, "Helius devnet lists can miss accounts");
  assert.equal(withOptions(`${RPC};rate=20, https://other.example/x;notmethods=getBlock\n`), `${RPC};rate=20;notmethods=getProgramAccounts,https://other.example/x;notmethods=getBlock;rate=60`);
  assert.equal(wsOf(`${RPC};rate=20`), "wss://rpc.example/?api-key=abcdefghijklmnopqrstuvwxyz");
  assert.equal(wsOf("http://127.0.0.1:1/x"), "ws://127.0.0.1:1/x");
  const read = (f) => readFileSync(f, "utf8");
  const s = build(t, least({ RPC_URLS: `${RPC}\n` })), g = s.spec("gateway").env, i = s.spec("indexer").env;
  assert.equal(g.GW_KEYED_FIRST, "1");
  assert.equal(read(g.GW_UPSTREAM_FILE), `${RPC};rate=60;notmethods=getProgramAccounts`);
  assert.equal(read(g.GW_WS_URL_FILE), wsOf(RPC));
  assert.equal("LEAN_WS_URL" in i, false, "the keyed url is not in the indexer's environment");
  assert.equal(read(i.LEAN_WS_URL_SECRET_FILE), wsOf(RPC));
  assert.equal(i.LEAN_FAST, "1", "fast orders");
  const own = "wss://rpc.example/?api-key=theindexersownkey0123456789";
  const o = build(t, least({ INDEXER_WS_URL: own }));
  assert.equal(read(o.spec("indexer").env.LEAN_WS_URL_SECRET_FILE), own);
  assert.ok(o.secrets.includes(own) && o.secrets.includes("theindexersownkey0123456789"));
  const none = least(); delete none.RPC_URLS;
  const bare = build(t, none);
  assert.equal(bare.spec("indexer").env.LEAN_WS_URL, "off", "the indexer would else guess a websocket next to the gateway");
  assert.equal("GW_UPSTREAM_FILE" in bare.spec("gateway").env, false);
});

test("the indexer gets LEAN_BACKFILL_PAGES when the task sets it, and its own default when it does not", (t) => {
  const pages = (over) => build(t, least(over)).spec("indexer").env.LEAN_BACKFILL_PAGES;
  assert.equal(pages({ LEAN_BACKFILL_PAGES: "3000" }), "3000");
  assert.equal(pages({}), undefined);
  assert.equal(pages({ LEAN_BACKFILL_PAGES: " " }), undefined, "an empty value would be read as 0 pages");
  for (const bad of ["0", "-1", "3e3", "3000 pages"]) assert.throws(() => pages({ LEAN_BACKFILL_PAGES: bad }), /LEAN_BACKFILL_PAGES/);
});

test("env-from-file.mjs: the secret is in the process's env but not in the one it was started with", async (t) => {
  const { execFileSync } = await import("node:child_process");
  const dir = mkdtempSync(join(tmpdir(), "envf-")); t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, "v"), "the-value-0123456789\n");
  const shim = new URL("./env-from-file.mjs", import.meta.url).href;
  const out = execFileSync(process.execPath, ["--import", shim, "-e", "process.stdout.write(process.env.LEAN_WS_URL)"], { encoding: "utf8", env: { LEAN_WS_URL_SECRET_FILE: join(dir, "v") } });
  assert.equal(out, "the-value-0123456789");
  const x = build(t, least()).spec("indexer");
  assert.equal(x.cmd[x.cmd.indexOf("--import") + 1], "file:///app/sup/env-from-file.mjs");
});

test("the processes of the stack, and what waits for what", (t) => {
  const s = build(t);
  assert.deepEqual(s.specs.map((x) => x.name).sort(), ["gateway", "indexer", "keeper", "litestream", "pusher", "restore", "tunnel"]);
  assert.deepEqual(s.spec("indexer").after, ["restore", "gateway"]);
  assert.deepEqual(s.spec("litestream").after, ["restore"]);
  assert.deepEqual(s.spec("keeper").after, ["gateway"]);
  assert.ok(s.spec("restore").oneShot);
  assert.ok(s.spec("litestream").stopPhase > s.spec("indexer").stopPhase, "the copy outlives the writer");
  const phases = {}; // the phases stop one after another, the processes of one side by side
  for (const x of s.specs) phases[x.stopPhase] = Math.max(phases[x.stopPhase] ?? 0, x.stopMs ?? 20_000);
  assert.ok(Object.values(phases).reduce((a, b) => a + b, 0) <= 110_000, "a stop fits into the task's stopTimeout");
});

test("secrets: one 0400 file for the one process that needs it, never in an environment or a command line", (t) => {
  const e = env({ SENTRY_DSN: "https://k@sentry.example/1" }), s = build(t, e);
  const f = (p) => join(s.root, "run/secrets", p);
  const want = { "keeper/keypair.json": KEEPER.text, "pusher/keypair.json": PUSHER.text, "pusher/hermes.key": e.HERMES_KEY, "tunnel/tunnel.token": e.TUNNEL_TOKEN, "gateway/rpc.urls": `${e.RPC_URLS};rate=60;notmethods=getProgramAccounts`, "gateway/rpc.ws": wsOf(e.RPC_URLS), "indexer/ws.url": wsOf(e.RPC_URLS) };
  for (const [p, v] of Object.entries(want)) {
    assert.equal(readFileSync(f(p), "utf8"), v, p);
    assert.equal(statSync(f(p)).mode & 0o777, 0o400, p);
    assert.equal(statSync(f(p.split("/")[0])).mode & 0o777, 0o700, p);
  }
  const visible = JSON.stringify(s.specs.map((x) => [x.cmd, x.env]));
  for (const n of SECRET_ENV) if (e[n]) assert.ok(!visible.includes(e[n]), `${n} is in an environment or command line`);
  assert.ok(!visible.includes("abcdefghijklmnopqrstuvwxyz"), "the RPC key is in an environment or command line");
  for (const x of s.specs) {
    for (const v of Object.values(x.env)) if (v.startsWith(join(s.root, "run/secrets"))) assert.ok(v.startsWith(f(`${x.name}/`)), `${x.name} is pointed at another process's secret`);
    assert.equal(x.uid, x.name === "restore" || x.name === "litestream" ? UID.indexer : UID[x.name]);
  }
  for (const n of SECRET_ENV) if (e[n]) assert.ok(s.secrets.includes(e[n]), `${n} is not redacted`);
  assert.ok(s.secrets.includes("abcdefghijklmnopqrstuvwxyz"), "the key inside an RPC url is redacted too");
});

test("the limit store runs only with its token: its own user and file, on 127.0.0.1, and a short token is refused", (t) => {
  assert.equal(build(t, least()).spec("limits")?.name, undefined);
  assert.equal(build(t, least({ LIMITS_TOKEN: " \n" })).spec("limits")?.name, undefined, "a blank token is no token");
  const token = "0123456789abcdef".repeat(4), s = build(t, least({ LIMITS_TOKEN: `${token}\n` })), l = s.spec("limits");
  assert.equal(l.uid, UID.limits);
  assert.equal(new Set(Object.values(UID)).size, Object.keys(UID).length, "no two processes share a user");
  assert.equal(l.refused, null);
  assert.deepEqual(l.cmd.slice(1), ["/app/sup/limits.mjs"]);
  assert.equal(readFileSync(l.env.LIMITS_TOKEN_FILE, "utf8"), token);
  assert.equal(statSync(l.env.LIMITS_TOKEN_FILE).mode & 0o777, 0o400);
  assert.equal(l.env.LIMITS_FILE, join(s.root, "data/limits/store.json"));
  assert.equal(statSync(join(s.root, "data/limits")).mode & 0o777, 0o700);
  assert.ok(!JSON.stringify(s.specs.map((x) => [x.cmd, x.env])).includes(token));
  assert.ok(SECRET_ENV.includes("LIMITS_TOKEN") && s.secrets.includes(token));
  assert.match(build(t, least({ LIMITS_TOKEN: "x".repeat(31) })).spec("limits").refused, /shorter than 32/);
});

test("only the database copy gets the task role's credentials", (t) => {
  const s = build(t);
  for (const x of s.specs) assert.equal("AWS_CONTAINER_CREDENTIALS_RELATIVE_URI" in x.env, x.name === "restore" || x.name === "litestream", x.name);
});

test("nothing signs unless LIVE=on", (t) => {
  for (const [value, live] of [[undefined, false], ["off", false], ["on", true]]) {
    const s = build(t, env(value ? { LIVE: value } : {}));
    for (const n of ["keeper", "pusher"]) assert.equal(s.spec(n).cmd.includes("--live"), live, `${n} LIVE=${value}`);
  }
  assert.throws(() => build(t, env({ LIVE: "1" })), /LIVE is on or off/);
});

test("a key of the Mac, an admin key, another key or a shared key is refused; the rest still runs", (t) => {
  const refused = (over) => build(t, env(over)).spec("keeper").refused;
  assert.equal(refused({}), null);
  assert.match(refused({ KEEPER_KEYPAIR: MAC.text, KEEPER_PUBKEY: MAC.pub }), /key of the Mac/);
  assert.match(refused({ KEEPER_KEYPAIR: ADMIN.text, KEEPER_PUBKEY: ADMIN.pub }), /admin, funder or upgrade/);
  assert.match(refused({ KEEPER_PUBKEY: PUSHER.pub }), /settings expect/);
  assert.match(build(t, env({ PUSHER_KEYPAIR: KEEPER.text, PUSHER_PUBKEY: KEEPER.pub })).spec("pusher").refused, /already used/);
  assert.match(build(t, env({ PUSHER_KEYPAIR: MAC.text, PUSHER_PUBKEY: MAC.pub })).spec("pusher").refused, /key of the Mac/);
  const s = build(t, env({ KEEPER_KEYPAIR: "garbage" }));
  assert.match(s.spec("keeper").refused, /not JSON/);
  assert.equal(s.spec("indexer").refused, undefined);
});

test("admin keys are read from the manifest", () => {
  const m = { protocolOwner: "a", funder: "b", faucet: "c", relayRegistrar: "d", programs: { x: { upgradeAuthority: "e" } }, markets: { BTC: { guardian: "f", admin: "g", market: "no" } }, pythFeeds: { BTC: { owner: "no2" } } };
  assert.deepEqual([...adminKeys(m)].sort(), ["a", "b", "c", "d", "e", "f", "g"]);
});

test("long-tail pushers: off by default; on only with a manifest that names the program", (t) => {
  assert.equal(build(t).spec("pushfeed")?.name, undefined);
  assert.throws(() => build(t, env({ PUSHFEED: "on" })), /names no push_feed program/);
  const own = key();
  const closed = gz(readFileSync(new URL("../../hosts/manifest/devnet2/stack-manifest.public.json", import.meta.url), "utf8"));
  const s = build(t, env({ PUSHFEED: "on", MANIFEST_GZ_B64: closed, PUSHFEED_KEYPAIR: own.text, PUSHFEED_PUBKEY: own.pub, PFP_TICK_MS: "20000" }));
  assert.equal(s.spec("pushfeed").refused, null);
  for (const n of ["PFP_PROGRAM_ID", "PFP_SET", "PFP_CORE_PROGRAM", "PFP_RELAY_PROGRAM", "PFP_POOL_RPC_URL"]) assert.ok(s.spec("pushfeed").env[n], `${n}: the pusher does not start without it`);
  assert.equal(s.spec("pushfeed").env.PFP_USER_FEEDS, "1", "without it the pusher wants policy files");
  assert.equal(s.spec("pushfeed").env.PFP_TICK_MS, "20000", "a setting of one's own wins");
  assert.ok(!s.spec("pushfeed").cmd.includes("--live"));
  for (const n of ["PFP_LUT_FILE", "PFP_ARCHIVE_DIR", "PFP_SOURCE_CACHE_DIR", "PFP_HEALTH_FILE"]) assert.ok(s.spec("pushfeed").env[n].startsWith(join(s.root, "data/pushfeed")), `${n}: the root filesystem is read-only`);
});

test("the manifest of the image is the closed dex that the test site runs", () => {
  const m = JSON.parse(readFileSync(new URL("../../hosts/manifest/devnet2/stack-manifest.public.json", import.meta.url), "utf8"));
  assert.equal(m.network, "devnet");
  assert.equal(m.coreRules, "rewrite-v1");
  assert.equal(m.dexClosed, true, "the launch keeper serves a closed dex only");
});

test("devnet only", (t) => {
  assert.throws(() => build(t, env({ MANIFEST_GZ_B64: manifest({ genesisHash: "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d" }) })), /devnet only/);
  assert.throws(() => build(t, env({ MANIFEST_GZ_B64: manifest({ network: "mainnet-beta" }) })), /devnet only/);
});

test("liveness: a slow first indexer pass is alive, a silent keeper is not", (t) => {
  assert.equal(indexerAlive('{"lastPassAgeSec":null,"ok":false}'), true);
  assert.equal(indexerAlive('{"lastPassAgeSec":1700,"ok":false}'), true);
  assert.equal(indexerAlive('{"lastPassAgeSec":1801}'), false);
  assert.equal(indexerAlive('{"lastPassAgeSec":1860,"backfilled":null,"behind":false}'), true, "a pass stopped early: the history is still being read");
  assert.equal(indexerAlive('{"lastPassAgeSec":1860,"backfilled":"2026-12-24","behind":true}'), true, "catching up");
  assert.equal(indexerAlive('{"lastPassAgeSec":1860,"backfilled":"2026-12-24","behind":false}'), false);
  const dir = mkdtempSync(join(tmpdir(), "fresh-")); t.after(() => rmSync(dir, { recursive: true, force: true }));
  const f = join(dir, "health.json"), alive = fileFresh(f, 60_000);
  assert.equal(alive({ startedAt: Date.now() }), true, "just started, no file yet");
  assert.equal(alive({ startedAt: Date.now() - 61_000 }), false);
  writeFileSync(f, "{}");
  assert.equal(alive({ startedAt: Date.now() - 61_000 }), true);
  utimesSync(f, new Date(Date.now() - 61_000), new Date(Date.now() - 61_000));
  assert.equal(alive({ startedAt: Date.now() - 120_000 }), false);
});

test("the restart rules of each process", (t) => {
  const s = build(t);
  assert.ok(s.spec("indexer").graceMs >= 300_000 && s.spec("indexer").failures >= 5);
  assert.ok(s.spec("keeper").graceMs >= 300_000 && s.spec("keeper").alive);
});

test("new-keys.mjs: two different 0600 key files, only addresses printed, nothing overwritten", async (t) => {
  const { execFileSync } = await import("node:child_process");
  const dir = mkdtempSync(join(tmpdir(), "keys-")); t.after(() => rmSync(dir, { recursive: true, force: true }));
  const script = new URL("../../aws/scripts/new-keys.mjs", import.meta.url).pathname;
  const run = (...names) => execFileSync(process.execPath, [script, dir, ...names], { encoding: "utf8" });
  run();
  assert.deepEqual(readdirSync(dir), ["keeper-keypair"], "a first start needs the keeper's key only");
  const out = run("keeper-keypair", "pusher-keypair"), files = ["keeper-keypair", "pusher-keypair"].map((n) => readFileSync(join(dir, n), "utf8"));
  for (const [i, n] of ["keeper-keypair", "pusher-keypair"].entries()) {
    assert.equal(statSync(join(dir, n)).mode & 0o777, 0o600);
    assert.ok(out.includes(`${n}: ${pubkeyOf(files[i])}`));
    assert.ok(!out.includes(files[i].slice(1, 40)));
  }
  assert.notEqual(files[0], files[1]);
  assert.equal(run("keeper-keypair", "pusher-keypair"), out, "a second run keeps the keys");
  assert.throws(() => run("admin-keypair"), /usage/);
});

test("a process that runs but does no work is reported", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "work-")); t.after(() => rmSync(dir, { recursive: true, force: true }));
  const keeperHealth = join(dir, "k.json"), pusherHealth = join(dir, "p.json");
  const w = watchWork({ keeperHealth, pusherHealth, born: 0 });
  assert.deepEqual(w.notes(1_000_000), [], "no files yet");
  assert.match(w.notes(3_600_001)[0], /indexer has not been up to date/);
  w.indexer({ backfilled: "x", behind: true, lastPassAgeSec: 1 }, 3_600_000);
  assert.equal(w.notes(3_600_001).length, 1, "catching up is not up to date");
  w.indexer({ backfilled: "x", behind: false, lastPassAgeSec: 1 }, 3_600_000);
  assert.deepEqual(w.notes(3_600_001), []);
  writeFileSync(keeperHealth, JSON.stringify({ health: { code: 2, reasons: ["payer low"] } }));
  writeFileSync(pusherHealth, JSON.stringify({ consecutiveFails: 9, lastError: "HTTP 401" }));
  assert.deepEqual(w.notes(3_700_000), [], "not yet 10 minutes, not yet 10 failures");
  writeFileSync(pusherHealth, JSON.stringify({ consecutiveFails: 10, lastError: "HTTP 401" }));
  const out = w.notes(4_300_000);
  assert.ok(out.some((x) => x.includes("keeper") && x.includes("payer low")) && out.some((x) => x.includes("pusher") && x.includes("HTTP 401")), out.join("; "));
  writeFileSync(keeperHealth, JSON.stringify({ health: { code: 1, reasons: [] } }));
  assert.ok(!w.notes(4_400_000).some((x) => x.includes("keeper")));
});

test("check-keys.mjs refuses a Mac key, an admin key and one key twice, before anything is uploaded", async (t) => {
  const { spawnSync } = await import("node:child_process");
  const dir = mkdtempSync(join(tmpdir(), "check-")); t.after(() => rmSync(dir, { recursive: true, force: true }));
  const script = new URL("../../aws/scripts/check-keys.mjs", import.meta.url).pathname;
  const vars = join(dir, "variables.tf"), man = join(dir, "manifest.json");
  writeFileSync(vars, `variable "mac_pubkeys" {\n  type = list(string)\n  default = [\n    "${MAC.pub}",\n  ]\n}\n`);
  writeFileSync(man, JSON.stringify({ funder: ADMIN.pub }));
  const run = (keeper, pusher) => {
    writeFileSync(join(dir, "keeper-keypair"), keeper.text); writeFileSync(join(dir, "pusher-keypair"), pusher.text);
    return spawnSync(process.execPath, [script, dir, vars, man], { encoding: "utf8" });
  };
  assert.equal(run(KEEPER, PUSHER).status, 0);
  for (const [k, p, why] of [[MAC, PUSHER, /key of the Mac/], [KEEPER, ADMIN, /admin, funder or upgrade/], [KEEPER, KEEPER, /already used/]]) {
    const r = run(k, p);
    assert.equal(r.status, 1); assert.match(r.stderr, why);
    assert.ok(!(r.stdout + r.stderr).includes(k.text.slice(1, 40)));
  }
});
