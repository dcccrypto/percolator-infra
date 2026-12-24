// The devnet stack in one container: which processes run, with which settings, and which secret each of them may read.
// Everything comes from the environment the task definition sets; secrets arrive as env vars (ECS reads them from SSM Parameter Store),
// are written to 0400 files of the one process that needs them, and are never handed on in an environment.
import { createPrivateKey, createPublicKey } from "node:crypto";
import { chmodSync, chownSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";

export const UID = { gateway: 10001, keeper: 10002, pusher: 10003, indexer: 10004, tunnel: 10005, pushfeed: 10006 };
const MAINNET_GENESIS = "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d";

// ---- public keys ---------------------------------------------------------------------------------------------------------------------------
const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
export function base58(buf) {
  let n = BigInt("0x" + (Buffer.from(buf).toString("hex") || "0")), out = "";
  while (n > 0n) { out = B58[Number(n % 58n)] + out; n /= 58n; }
  for (const b of buf) { if (b !== 0) break; out = "1" + out; }
  return out;
}

/** The address a Solana key file signs as. Derived from the seed, and checked against the second half of the file. */
export function pubkeyOf(text) {
  let a;
  try { a = JSON.parse(text); } catch { throw new Error("the key file is not JSON"); }
  if (!Array.isArray(a) || a.length !== 64 || !a.every((b) => Number.isInteger(b) && b >= 0 && b < 256)) throw new Error("the key file is not 64 bytes");
  const seed = Buffer.from(a.slice(0, 32));
  const key = createPrivateKey({ key: Buffer.concat([Buffer.from("302e020100300506032b657004220420", "hex"), seed]), format: "der", type: "pkcs8" });
  const pub = createPublicKey(key).export({ format: "der", type: "spki" }).subarray(-32);
  if (!pub.equals(Buffer.from(a.slice(32)))) throw new Error("the key file's two halves do not match");
  return base58(pub);
}

/** Addresses that must never sign here: every admin, funder and upgrade authority the manifest names. */
export function adminKeys(manifest) {
  const out = new Set();
  const walk = (v, k) => {
    if (typeof v === "string") { if (/^(protocolOwner|funder|faucet|relayRegistrar|upgradeAuthority|[a-z]*(admin|guardian))$/i.test(k)) out.add(v); return; }
    if (v && typeof v === "object") for (const [key, x] of Object.entries(v)) walk(x, key);
  };
  walk(manifest, "");
  return out;
}

/** Why this key may not sign here, or null. */
export function refusal(keyText, { expected, deny, admin, others = [] }) {
  let pub;
  try { pub = pubkeyOf(keyText); } catch (e) { return e.message; }
  if (admin.has(pub)) return `${pub} is an admin, funder or upgrade key: it never runs on AWS`;
  if (deny.has(pub)) return `${pub} is a key of the Mac: AWS must have its own`;
  if (expected && pub !== expected) return `the key is ${pub}, the settings expect ${expected}`;
  if (others.includes(pub)) return `${pub} is already used by another process`;
  return null;
}

// ---- health probes --------------------------------------------------------------------------------------------------------------------------
export const httpOk = (url, ok = () => true) => async () => {
  const r = await fetch(url, { signal: AbortSignal.timeout(8_000) });
  return ok(await r.text(), r.status);
};
/** Alive while the process rewrites its health file. A stale feed or a slow RPC does not stop the writes, so it restarts nothing. */
export const fileFresh = (path, maxAgeMs) => ({ startedAt }) => {
  let t = 0;
  try { t = statSync(path).mtimeMs; } catch { /* not written yet */ }
  return Date.now() - Math.max(t, startedAt) < maxAgeMs; // a file left by the previous run counts from this start
};
/** The indexer: it answers, and it finished a pass in the last 30 min, or it is still reading history (first pass, backfill not finished, or
 *  catching up: such a pass can take very long on a free RPC and a restart would only start it again). Its own /health turns 503 after 5 min,
 *  so the status code is not used. What this leaves alone, `watchWork` reports. */
export const indexerAlive = (body) => {
  const h = JSON.parse(body);
  return h.lastPassAgeSec === null || h.backfilled === null || h.behind === true || h.lastPassAgeSec < 1800;
};

/** Processes that run but do no work: said in the log (an e-mail), never restarted for it. */
export function watchWork({ keeperHealth, pusherHealth, born = Date.now() }) {
  let upToDate = born, keeperBad = null;
  const json = (path) => { try { return JSON.parse(readFileSync(path, "utf8")); } catch { return null; } };
  return {
    indexer(h, now = Date.now()) { if (h && h.backfilled !== null && h.behind !== true && h.lastPassAgeSec !== null && h.lastPassAgeSec < 1800) upToDate = now; },
    notes(now) {
      const out = [];
      if (now - upToDate > 3_600_000) out.push("process=indexer has not been up to date for 60 min (still reading history, or stuck)");
      const k = json(keeperHealth)?.health;
      if (k?.code >= 2) { keeperBad ??= now; if (now - keeperBad >= 600_000) out.push(`process=keeper has reported a fault for 10 min: ${String(k.reasons?.[0] ?? "").slice(0, 200)}`); } else keeperBad = null;
      const p = json(pusherHealth);
      if (p?.consecutiveFails >= 10) out.push(`process=pusher failed ${p.consecutiveFails} times in a row: ${String(p.lastError).slice(0, 200)}`);
      return out;
    },
  };
}

// ---- the process table ----------------------------------------------------------------------------------------------------------------------
/** Writes the files and returns { specs, secrets, notes }. `env` is the container's environment, `root` the writable root (tests use a temp dir). */
export function buildStack(env, { run = "/run/sup", data = "/data", app = "/app", tmp = "/tmp", bin = {} } = {}) {
  const need = (n) => { const v = env[n]?.trim(); if (!v) throw new Error(`${n} is required`); return v; };
  const asRoot = process.getuid?.() === 0;
  const unz = (n) => gunzipSync(Buffer.from(need(n), "base64")).toString("utf8");
  const manifestText = unz("MANIFEST_GZ_B64"), manifest = JSON.parse(manifestText);
  if (manifest.network !== "devnet" || !manifest.genesisHash || manifest.genesisHash === MAINNET_GENESIS) throw new Error("this image runs devnet only");
  const liveText = env.LIVE?.trim() ?? "off";
  if (liveText !== "on" && liveText !== "off") throw new Error("LIVE is on or off");
  const live = liveText === "on" ? ["--live"] : [];

  const secrets = [];
  const dir = (path, mode, uid) => { mkdirSync(path, { recursive: true }); chmodSync(path, mode); if (asRoot && uid !== undefined) chownSync(path, uid, uid); return path; };
  const file = (path, text, mode, uid) => { rmSync(path, { force: true }); writeFileSync(path, text, { mode: 0o600 }); chmodSync(path, mode); if (asRoot && uid !== undefined) chownSync(path, uid, uid); return path; };
  dir(run, 0o755); dir(tmp, 0o1777);
  const cfgDir = dir(join(run, "config"), 0o755), secretRoot = dir(join(run, "secrets"), 0o755);
  const manifestFile = file(join(cfgDir, "stack-manifest.public.json"), manifestText, 0o444);
  const litestreamFile = file(join(cfgDir, "litestream.yml"), unz("LITESTREAM_GZ_B64"), 0o444);
  /** one directory per process, readable by its uid only */
  const secret = (proc, name, value) => {
    const d = dir(join(secretRoot, proc), 0o700);
    const path = file(join(d, name), value, 0o400, UID[proc]);
    if (asRoot) chownSync(d, UID[proc], UID[proc]);
    secrets.push(value);
    return path;
  };
  const state = (name) => dir(join(data, name), 0o700, UID[name]);
  const keeperData = state("keeper"), pusherData = state("pusher"), indexerData = state("indexer");

  const base = { PATH: env.PATH ?? "/usr/local/bin:/usr/bin:/bin", HOME: tmp, TSX_DISABLE_CACHE: "1", NODE_NO_WARNINGS: "1" };
  const gw = (label) => `http://127.0.0.1:${env.GW_PORT ?? 8821}/${label}`;
  const node = bin.node ?? process.execPath;

  // optional Sentry: the DSN is a file, obs.mjs reads it in-process
  const sentry = (proc, entry, e) => {
    if (!env.SENTRY_DSN) return e;
    const f = secret(proc, "sentry-dsn", env.SENTRY_DSN.trim());
    return { ...e, SENTRY_DSN_FILE: f, OBS_COMPONENT: proc, OBS_ENV: "devnet", OBS_ENTRY_MATCH: entry, NODE_OPTIONS: `--import file://${join(app, "obs.mjs")}` };
  };

  // gateway: the only process that talks to the RPC over HTTP
  const rpcUrls = env.RPC_URLS?.trim();
  const rpcFile = rpcUrls ? secret("gateway", "rpc.urls", rpcUrls) : null;
  if (rpcUrls) for (const u of rpcUrls.split(/[\s,]+/)) { const url = u.split(";")[0]; secrets.push(url, ...url.split(/[/?&=]/).filter((x) => x.length >= 16)); }
  const gwPort = env.GW_PORT ?? "8821";
  const specs = [{
    name: "gateway", uid: UID.gateway, cmd: [node, join(app, "gateway/gateway.mjs")], cwd: app, stopPhase: 3,
    env: sentry("gateway", "gateway\\.mjs$", { ...base, GW_PORT: gwPort, GW_UPSTREAMS: need("GW_UPSTREAMS"), GW_RATE: env.GW_RATE ?? "1.9", GW_METHOD_RATE: env.GW_METHOD_RATE ?? "1.2", ...(rpcFile ? { GW_UPSTREAM_FILE: rpcFile } : {}) }),
    ready: httpOk(`http://127.0.0.1:${gwPort}/health`, (_b, s) => s === 200), alive: httpOk(`http://127.0.0.1:${gwPort}/health`, (_b, s) => s === 200),
    graceMs: 30_000, everyMs: 15_000, failures: 4,
  }];

  // signers: each its own key, none of them a Mac key or an admin key
  const admin = adminKeys(manifest);
  const deny = new Set((env.DENY_PUBKEYS ?? "").split(",").map((s) => s.trim()).filter(Boolean));
  const used = [];
  const signer = (proc, envName, expectedName) => {
    const text = need(envName), expected = need(expectedName);
    const why = refusal(text, { expected, deny, admin, others: used });
    if (!why) used.push(expected);
    return { refused: why, keyFile: secret(proc, "keypair.json", text) };
  };
  const signing = { LEAN_CLUSTER: "devnet", LEAN_STACK_MANIFEST: manifestFile, LEAN_RPC_HOST_SCALE: "127.0.0.1=20" };

  const k = signer("keeper", "KEEPER_KEYPAIR", "KEEPER_PUBKEY");
  specs.push({
    name: "keeper", uid: UID.keeper, cmd: [node, "--import", "tsx/esm", "src/lean-keeper.ts", ...live], cwd: join(app, "keeper"), after: ["gateway"], stopPhase: 0, stopMs: 25_000,
    env: sentry("keeper", "lean-keeper\\.ts$", {
      ...base, ...signing, SVC_DIR: keeperData, LEAN_KEYPAIR: k.keyFile, LIQ_PORTFOLIOS: env.LIQ_PORTFOLIOS ?? "",
      LEAN_RPC_URL: gw("relay"), LEAN_RPC_FALLBACKS: "off", LEAN_RPC_PER_MIN: env.LEAN_RPC_PER_MIN ?? "60", LEAN_USER_CAP_USD: env.LEAN_USER_CAP_USD ?? "1000",
      LEAN_PAYER_WARN_SOL: "0.5", LEAN_PAYER_CRIT_SOL: "0.1", LEAN_KEEPER_NAME: "lean-keeper-rewrite",
      LEAN_HEALTH_FILE: join(keeperData, "health.json"), LEAN_INFLIGHT_FILE: join(keeperData, "takeovers.json"),
    }),
    refused: k.refused, alive: fileFresh(join(keeperData, "health.json"), 180_000), graceMs: 300_000, everyMs: 10_000, failures: 1,
  });

  const hermes = secret("pusher", "hermes.key", need("HERMES_KEY"));
  const p = signer("pusher", "PUSHER_KEYPAIR", "PUSHER_PUBKEY");
  specs.push({
    name: "pusher", uid: UID.pusher, cmd: [node, "--import", "tsx/esm", "src/lean-pyth-pusher.ts", ...live], cwd: join(app, "keeper"), after: ["gateway"], stopPhase: 0,
    env: sentry("pusher", "lean-pyth-pusher\\.ts$", {
      ...base, ...signing, LEAN_KEYPAIR: p.keyFile, HERMES_KEY_FILE: hermes, LEAN_RPC_URL: gw("pusher"), LEAN_RPC_FALLBACKS: "",
      PUSH_FEEDS: env.PUSH_FEEDS ?? "BTC,SOL,ETH", PUSH_EVERY_MS: env.PUSH_EVERY_MS ?? "30000", PUSH_HEALTH_FILE: join(pusherData, "health.json"),
    }),
    refused: p.refused, alive: fileFresh(join(pusherData, "health.json"), 600_000), graceMs: 600_000, everyMs: 60_000, failures: 1,
  });

  // long-tail prices (PushFeed): off unless switched on. The new stack cannot read PushFeed prices yet, so the manifest has to name the program first.
  const pushfeed = env.PUSHFEED?.trim() ?? "off";
  if (pushfeed !== "on" && pushfeed !== "off") throw new Error("PUSHFEED is on or off");
  if (pushfeed === "on") {
    if (!manifest.programs?.pushfeed) throw new Error("PUSHFEED=on but the manifest names no pushfeed program");
    const data_ = state("pushfeed"), policy = dir(join(data_, "policy"), 0o700, UID.pushfeed);
    const f = signer("pushfeed", "PUSHFEED_KEYPAIR", "PUSHFEED_PUBKEY");
    const own = Object.fromEntries(Object.entries(env).filter(([n]) => n.startsWith("PFP_")));
    specs.push({
      name: "pushfeed", uid: UID.pushfeed, cmd: [node, "--import", "tsx/esm", "src/lean-pushfeed-pusher.ts", ...live], cwd: join(app, "keeper"), after: ["gateway"], stopPhase: 0,
      env: { ...base, PFP_POLICY_DIR: policy, PFP_USER_FEEDS_STATE: join(data_, "user-feeds.json"), ...own, PFP_KEYPAIR: f.keyFile, PFP_RPC_URL: gw("pusherb"), PFP_EXPECT_GENESIS: manifest.genesisHash, HERMES_KEY_FILE: secret("pushfeed", "hermes.key", need("HERMES_KEY")), PFP_HEALTH_FILE: join(data_, "health.json") },
      refused: f.refused,
    });
  }

  // indexer and its database copy. The indexer and the copy start only after the restore: an empty database must never replace the copy.
  const port = env.INDEXER_PORT ?? "8791"; // the tunnel's public hostnames point at it
  const db = join(indexerData, "lean.sqlite");
  const litestream = bin.litestream ?? "litestream";
  const s3env = Object.fromEntries(["AWS_CONTAINER_CREDENTIALS_RELATIVE_URI", "AWS_REGION", "AWS_DEFAULT_REGION"].filter((n) => env[n]).map((n) => [n, env[n]]));
  specs.push({
    name: "restore", uid: UID.indexer, oneShot: true, cmd: [litestream, "restore", "-config", litestreamFile, "-if-db-not-exists", "-if-replica-exists", db], env: { ...base, ...s3env }, stopPhase: 1,
  });
  specs.push({ name: "litestream", uid: UID.indexer, after: ["restore"], cmd: [litestream, "replicate", "-config", litestreamFile], env: { ...base, ...s3env }, stopPhase: 2, stopMs: 30_000 });
  specs.push({
    name: "indexer", uid: UID.indexer, after: ["restore", "gateway"], cwd: join(app, "indexer"), stopPhase: 1, stopMs: 15_000,
    cmd: [node, "--import", "tsx/esm", "src/lean/service.ts", "--stack", manifestFile, "--db", db, "--port", port, "--poll-ms", "60000"],
    env: sentry("indexer", "service\\.ts$", { ...base, LEAN_CLUSTER: "devnet", LEAN_RPC_URL: gw("indexer"), LEAN_RPC_FALLBACKS: "", LEAN_INDEXER_HOST: "127.0.0.1", ...(env.LEAN_WS_URL ? { LEAN_WS_URL: env.LEAN_WS_URL } : {}) }),
    alive: httpOk(`http://127.0.0.1:${port}/health`, indexerAlive), graceMs: 300_000, everyMs: 60_000, failures: 5,
  });

  const token = secret("tunnel", "tunnel.token", need("TUNNEL_TOKEN").trim());
  specs.push({ name: "tunnel", uid: UID.tunnel, cmd: [bin.cloudflared ?? "cloudflared", "tunnel", "--no-autoupdate", "run", "--token-file", token], env: base, stopPhase: 0 });

  const watch = watchWork({ keeperHealth: join(keeperData, "health.json"), pusherHealth: join(pusherData, "health.json") });
  setInterval(() => { void fetch(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(8_000) }).then((r) => r.json()).then((h) => watch.indexer(h)).catch(() => {}); }, 60_000).unref();
  const notes = (now) => watch.notes(now);

  return { specs, secrets, notes };
}

/** The names of the environment variables that carry secrets: the entry point drops them as soon as the files are written. */
export const SECRET_ENV = ["KEEPER_KEYPAIR", "PUSHER_KEYPAIR", "PUSHFEED_KEYPAIR", "HERMES_KEY", "TUNNEL_TOKEN", "RPC_URLS", "SENTRY_DSN"];
export const readManifest = (path) => JSON.parse(readFileSync(path, "utf8"));
