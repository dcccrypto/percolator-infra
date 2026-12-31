// The devnet stack in one container: which processes run, with which settings, and which secret each of them may read.
// Everything comes from the environment the task definition sets; secrets arrive as env vars (ECS reads them from SSM Parameter Store),
// are written to 0400 files of the one process that needs them, and are never handed on in an environment.
// The least that starts it: the keeper's key and the keyed RPC url. No tunnel token = no tunnel; the price pushers are switches, both off.
// LIMITS_TOKEN = the site's limit store runs too.
// KEEPER=saver runs the keeper of #612 (a saver with its own nodes, and the outsider that says whether it does its work) in place of the launch keeper.
// HELPER=on runs #612's helper beside them with a key of its own: a second one beside the Mac's. QUIET_KEEPERS says which keepers to miss (quiet.mjs).
// ROLE=seat is another task from the same image: ONE home of one price key outside the Mac. Gateway, the node shim, the price robot (#610), the
// orders feed, one price server (percolator-lean orders-server) and its tunnel; nothing else of the stack.
import { createPrivateKey, createPublicKey, generateKeyPairSync } from "node:crypto";
import { chmodSync, chownSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { parseKeepers, quietWatch } from "./quiet.mjs";

export const UID = { gateway: 10001, keeper: 10002, pusher: 10003, indexer: 10004, tunnel: 10005, pushfeed: 10006, saver: 10007, outsider: 10008, shim: 10009, limits: 10010, helper: 10011 };
const MAINNET_GENESIS = "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d";
/** the options of the Mac's keyed upstream, for one that names none: without a rate the gateway gives it 1 request a second; and Helius devnet leaves
 *  accounts out of getProgramAccounts with no error, so lists are not simply asked of it (the gateway's gpaComplete puts them together) */
const KEYED = { rate: "60", notmethods: "getProgramAccounts" };
/** a price seat asks it for lists too: from AWS the free node refuses them (429), and gpaComplete gives none out before the free node has given one once
 *  (the outsider of 29 Dec saw nothing for hours). Its two readers of lists, the robot and the orders feed, take what a list shows and never what it
 *  leaves out: a market is proven by one sight of its record, and a place is lost only after eleven checks in a row without its market */
const KEYED_SEAT = { rate: "60" };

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

// ---- the keyed RPC --------------------------------------------------------------------------------------------------------------------------
const entries = (urls) => urls.split(/[\s,]+/).filter(Boolean);
const asksLists = (e) => e.replace(/;notmethods=([^;]*)/, (_, m) => { const rest = m.split("+").filter((x) => x !== "getProgramAccounts"); return rest.length ? `;notmethods=${rest.join("+")}` : ""; });
export const withOptions = (urls, seat = false) => entries(urls).map((x) => (seat ? asksLists(x) : x)).map((e) => Object.entries(seat ? KEYED_SEAT : KEYED).reduce((out, [k, v]) => (out.includes(`;${k}=`) ? out : `${out};${k}=${v}`), e)).join(",");
/** the websocket of each keyed endpoint, in the order given: the same url with ws(s) for http(s), as Helius and Alchemy serve it */
export const wsAll = (urls) => entries(urls).map((e) => e.split(";")[0].replace(/^http/, "ws"));
export const wsOf = (urls) => wsAll(urls)[0];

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
export function watchWork({ keeperHealth, pusherHealth, keeperFaultMs = 600_000, born = Date.now() }) {
  let upToDate = born, keeperBad = null;
  const json = (path) => { try { return JSON.parse(readFileSync(path, "utf8")); } catch { return null; } };
  return {
    indexer(h, now = Date.now()) { if (h && h.backfilled !== null && h.behind !== true && h.lastPassAgeSec !== null && h.lastPassAgeSec < 1800) upToDate = now; },
    notes(now) {
      const out = [];
      if (now - upToDate > 3_600_000) out.push("process=indexer has not been up to date for 60 min (still reading history, or stuck)");
      const k = json(keeperHealth)?.health;
      if (k?.code >= 2) { keeperBad ??= now; if (now - keeperBad >= keeperFaultMs) out.push(`process=keeper has reported a fault for ${keeperFaultMs / 60_000} min: ${String(k.reasons?.[0] ?? "").slice(0, 200)}`); } else keeperBad = null;
      const p = json(pusherHealth);
      if (p?.consecutiveFails >= 10) out.push(`process=pusher failed ${p.consecutiveFails} times in a row: ${String(p.lastError).slice(0, 200)}`);
      return out;
    },
  };
}

const readJson = (path) => { try { return JSON.parse(readFileSync(path, "utf8")); } catch { return null; } };

/** The saver: its health file is written every 2 s by a timer, so the file alone does not show that it works; `sinceLookMs` does (keeper#612). */
export const saverAlive = (path) => (p) => {
  if (!fileFresh(path, 60_000)(p)) return false;
  const h = readJson(path);
  return !h || Date.parse(h.writtenAt) < p.startedAt || Date.now() - p.startedAt < 120_000 || !(h.health?.sinceLookMs >= 60_000);
};

/** A price seat: a robot that stops counting is silent until the other home dies, so it is said while both still work. */
export function watchRobot({ healthFile, live, born = Date.now() }) {
  let landed = born, priced = born, serving = born, count = 0, seated = false;
  return (now) => {
    const h = readJson(healthFile);
    if (!h) return now - born >= 600_000 ? ["process=pushfeed has written no health for 10 min"] : [];
    if (h.stopped === "no_list") return ["process=pushfeed does not start: it has no list of who has a place (aws/RUNBOOK.md, the list)"];
    const out = [], markets = Object.values(h.markets ?? {});
    const hasKey = h.keyIdx !== null && h.keyIdx !== undefined;
    if (hasKey) seated = true;
    else if (seated) out.push("process=pushfeed the key is no longer in the price set");
    // no market awake = nothing to read and nothing to post. For long it means that the seat cannot list them (an empty disk after a restart)
    if (markets.length) serving = now;
    if (now - serving >= 1_800_000) out.push("process=pushfeed has served no market for 30 min: it may not be able to list them");
    if (!markets.length || markets.some((m) => m.lastValue && now / 1000 - m.lastValue.atSec < 120)) priced = now;
    if (!markets.length || !hasKey || !live || h.txLanded !== count) landed = now;
    count = h.txLanded;
    if (now - priced >= 600_000) out.push(`process=pushfeed has read no price for 10 min (${markets.length} markets): ${String(h.lastError ?? "").slice(0, 200)}`);
    if (now - landed >= 600_000) out.push(`process=pushfeed has landed no price for 10 min: ${String(h.lastError ?? "").slice(0, 200)}`);
    if (h.payerLow) out.push("process=pushfeed the price key is low on SOL");
    return out;
  };
}

/** The robot's health file in one log line: whether it signs, who has a place with it, and whether it knows the markets by now. Whoever takes a robot off the
 *  Mac compares `held` (the first letters of each feed) with the Mac's own file first: a robot that serves fewer would leave a token with one price of three. */
export function robotLine(h, now = Date.now()) {
  if (!h) return "sup: robot has written no health yet";
  const held = h.tokens?.served ?? [], c = h.tokens?.checks ?? {};
  return `sup: robot idx=${h.keyIdx ?? "none"} mode=${h.dryRun === false ? "live" : "dryrun"} age=${Math.round((now - Date.parse(h.at)) / 1000)} places=${held.length} good=${c.good ?? 0} lastcheck=${c.at > (c.failed ?? 0) ? "good" : "failed"} landed=${h.txLanded ?? 0} failedtx=${h.txFailed ?? 0} sol=${((h.payerLamports ?? 0) / 1e9).toFixed(3)} held=${held.map((f) => String(f).slice(0, 6)).sort().join(",")}`;
}

/** The price server's own answer in one log line: what an operator can see of a seat whose public name does not point at it yet. */
export function serverLine(h) {
  if (!h) return "sup: price server does not answer";
  const markets = h.markets ?? [], fresh = markets.filter((m) => m.priceAgeMs !== null && m.priceAgeMs < 30_000).length;
  return `sup: price server slot=${h.slot} peers=${h.peers} markets=${markets.length} fresh=${fresh} websocket=${h.ws}`;
}

/** The price server of the seat, by its own answer: an old price for orders, or (live) no other server with it. */
export function watchServer({ live, born = Date.now() }) {
  let fresh = born, met = born;
  return { see(h, now = Date.now()) {
    if (!h) return;
    if (!h.markets?.length || h.markets.some((m) => m.priceAgeMs !== null && m.priceAgeMs < 30_000)) fresh = now;
    if (!live || h.peers >= 1) met = now;
  }, notes(now) {
    const out = [];
    if (now - fresh >= 300_000) out.push("process=orders has had no fresh price for any market for 5 min");
    if (now - met >= 300_000) out.push("process=orders has had no other price server with it for 5 min: no order can fill through it");
    return out;
  } };
}

/**
 * The three providers of the tokens' pools (keeper#610, lean/price/settings.ts), from a template of the settings: an entry names its key by the
 * name of a secret ("key": "POOL_KEY_1"), which becomes a file of the robot's user. No key is ever in the template or in a url.
 */
export function providers(template, secretFile) {
  let list;
  try { list = JSON.parse(template); } catch { throw new Error("the providers setting is not JSON"); }
  if (!Array.isArray(list) || list.length !== 3) throw new Error("the providers setting needs exactly three entries");
  return JSON.stringify(list.map((p) => {
    if (p.keyFile !== undefined) throw new Error("a providers setting names a key by `key`, never by `keyFile`");
    const { key, ...rest } = p;
    if (key === undefined) return rest;
    if (!/^POOL_KEY_[1-9]$/.test(key)) throw new Error("a provider's `key` is POOL_KEY_<n>");
    return { ...rest, keyFile: secretFile(key) };
  }));
}

// ---- the process table ----------------------------------------------------------------------------------------------------------------------
/** Writes the files and returns { specs, secrets, notes }. `env` is the container's environment, `root` the writable root (tests use a temp dir). */
export function buildStack(env, { run = "/run/sup", data = "/data", app = "/app", tmp = "/tmp", bin = {} } = {}) {
  const need = (n) => { const v = env[n]?.trim(); if (!v) throw new Error(`${n} is required`); return v; };
  const asRoot = process.getuid?.() === 0;
  const unz = (n) => gunzipSync(Buffer.from(need(n), "base64")).toString("utf8");
  const manifestText = unz("MANIFEST_GZ_B64"), manifest = JSON.parse(manifestText);
  if (manifest.network !== "devnet" || !manifest.genesisHash || manifest.genesisHash === MAINNET_GENESIS) throw new Error("this image runs devnet only");
  const flag = (n) => { const v = env[n]?.trim() ?? "off"; if (v !== "on" && v !== "off") throw new Error(`${n} is on or off`); return v === "on"; };
  const live = flag("LIVE") ? ["--live"] : [];
  const skipped = [];
  const role = env.ROLE?.trim() || "all";
  if (role !== "all" && role !== "seat") throw new Error("ROLE is all or seat");
  const seat = role === "seat";
  const keeperKind = env.KEEPER?.trim() || "launch";
  if (keeperKind !== "launch" && keeperKind !== "saver") throw new Error("KEEPER is launch or saver");
  const helper = !seat && env.HELPER?.trim() === "on";
  if (helper && keeperKind !== "saver") throw new Error("HELPER=on goes with KEEPER=saver: the helper is its second process");

  const secrets = [];
  const dir = (path, mode, uid) => { mkdirSync(path, { recursive: true }); chmodSync(path, mode); if (asRoot && uid !== undefined) chownSync(path, uid, uid); return path; };
  const file = (path, text, mode, uid) => { rmSync(path, { force: true }); writeFileSync(path, text, { mode: 0o600 }); chmodSync(path, mode); if (asRoot && uid !== undefined) chownSync(path, uid, uid); return path; };
  dir(run, 0o755); dir(tmp, 0o1777);
  const cfgDir = dir(join(run, "config"), 0o755), secretRoot = dir(join(run, "secrets"), 0o755);
  const manifestFile = file(join(cfgDir, "stack-manifest.public.json"), manifestText, 0o444);
  const litestreamFile = seat ? "" : file(join(cfgDir, "litestream.yml"), unz("LITESTREAM_GZ_B64"), 0o444);
  /** one directory per process, readable by its uid only */
  const secret = (proc, name, value) => {
    const d = dir(join(secretRoot, proc), 0o700);
    const path = file(join(d, name), value, 0o400, UID[proc]);
    if (asRoot) chownSync(d, UID[proc], UID[proc]);
    secrets.push(value);
    return path;
  };
  const state = (name) => dir(join(data, name), 0o700, UID[name]);
  const keeperData = !seat && keeperKind === "launch" ? state("keeper") : "", indexerData = seat ? "" : state("indexer");

  const base = { PATH: env.PATH ?? "/usr/local/bin:/usr/bin:/bin", HOME: tmp, TSX_DISABLE_CACHE: "1", NODE_NO_WARNINGS: "1" };
  const gw = (label) => `http://127.0.0.1:${env.GW_PORT ?? 8821}/${label}`;
  const node = bin.node ?? process.execPath;

  // optional Sentry: the DSN is a file, obs.mjs reads it in-process
  const sentry = (proc, entry, e) => {
    if (!env.SENTRY_DSN) return e;
    const f = secret(proc, "sentry-dsn", env.SENTRY_DSN.trim());
    return { ...e, SENTRY_DSN_FILE: f, OBS_COMPONENT: proc, OBS_ENV: "devnet", OBS_ENTRY_MATCH: entry, NODE_OPTIONS: `--import file://${join(app, "obs.mjs")}` };
  };

  // gateway: the only process that talks to the RPC over HTTP, with the settings of the Mac's gateway
  const rpcUrls = env.RPC_URLS?.trim();
  const redacted = (url) => secrets.push(url, ...url.split(/[/?&=]/).filter((x) => x.length >= 16));
  let keyed = {};
  if (rpcUrls) {
    keyed = { GW_UPSTREAM_FILE: secret("gateway", "rpc.urls", withOptions(rpcUrls, seat)), GW_WS_URL_FILE: secret("gateway", "rpc.ws", wsAll(rpcUrls).join("\n")), GW_KEYED_FIRST: "1" };
    for (const e of entries(rpcUrls)) redacted(e.split(";")[0]);
    for (const u of wsAll(rpcUrls)) redacted(u);
  }
  const gwPort = env.GW_PORT ?? "8821";
  const specs = [{
    name: "gateway", uid: UID.gateway, cmd: [node, join(app, "gateway/gateway.mjs")], cwd: app, stopPhase: 3,
    env: sentry("gateway", "gateway\\.mjs$", {
      ...base, GW_PORT: gwPort, GW_UPSTREAMS: need("GW_UPSTREAMS"), GW_RATE: env.GW_RATE ?? "1.9", GW_METHOD_RATE: env.GW_METHOD_RATE ?? "40", GW_BURST_CAP: "20", GW_GPA_RATE: "0.4",
      GW_INFLIGHT: "24", GW_SOCKETS: "16", GW_DEADLINE_MS: "30000", GW_ACCT_MAX: "600", GW_SEND_FAILOVER: "1", GW_LABEL_RATES: seat ? "orders=30,pushfeed=6" : "keeper=20,indexer=8,pusher=8,pushfeed=6,outsider=8", ...keyed,
    }),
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
  const tunnel = () => {
    const token = env.TUNNEL_TOKEN?.trim();
    if (token) specs.push({ name: "tunnel", uid: UID.tunnel, cmd: [bin.cloudflared ?? "cloudflared", "tunnel", "--no-autoupdate", "run", "--token-file", secret("tunnel", "tunnel.token", token)], env: base, stopPhase: 0 });
    return !!token;
  };
  if (seat) return buildSeat();


  // the launch keeper (KEEPER=launch): no takeover portfolio, no money of ours, no journal. Another one runs on the Mac with its own key: a price or a
  // closing that both send lands once, the program refuses or ignores the second. No websocket here by default, so this one finds a price in its
  // next round (1 to 5 s), after the one that was told at once has moved the mark: it mostly watches while the other one works.
  let outsiderHealth;
  if (keeperKind === "saver") {
    // keeper#612: the saver keeps the pools' money and signs with the AWS keeper's key; the outsider signs nothing and says whether savers do their work.
    // Each has nodes of its own (not this task's gateway): one process, one worker a node, so one good node is enough.
    const k = signer("saver", "KEEPER_KEYPAIR", "KEEPER_PUBKEY");
    const nodes = (n) => (env[n] ?? "").split(",").map((u) => u.trim()).filter(Boolean);
    // without the options that the gateway takes after a url (";rate=50"): the saver asks the node itself
    const keyedFirst = (proc, name) => { const u = env[name]?.trim().split(";")[0]; if (!u) return undefined; redacted(u); return secret(proc, "rpc.url", u); };
    const part = (proc, kind, keyedUrl, free, extra, more = []) => {
      if (free.length + (keyedUrl ? 1 : 0) < (kind === "saver" ? 3 : 2)) throw new Error(`the ${kind} needs at least ${kind === "saver" ? "three" : "two"} nodes`);
      const health = join(state(proc), "health.json"), [first, ...rest] = keyedUrl ? [undefined, ...free, ...more] : [...free, ...more];
      specs.push({
        name: proc, uid: UID[proc], cwd: join(app, "saver"), after: more.length ? ["gateway"] : [], stopPhase: 0, stopMs: 10_000,
        cmd: [node, "--import", `file://${join(app, "sup/env-from-file.mjs")}`, "--import", "tsx/esm", "src/lean-keeper.ts", ...(kind === "saver" ? live : [])],
        env: sentry(proc, "lean-keeper\\.ts$", {
          ...base, LEAN_KEEPER: kind, LEAN_CLUSTER: "devnet", LEAN_STACK_MANIFEST: manifestFile,
          ...(keyedUrl ? { LEAN_RPC_URL_SECRET_FILE: keyedUrl } : { LEAN_RPC_URL: first }), LEAN_RPC_FALLBACKS: rest.join(","), LEAN_HEALTH_FILE: health, ...extra,
        }),
        ...(kind === "saver" ? { refused: k.refused, alive: saverAlive(health) } : { alive: fileFresh(health, 60_000) }), graceMs: 120_000, everyMs: 10_000, failures: 3,
      });
      return health;
    };
    part("saver", "saver", keyedFirst("saver", "SAVER_RPC_URL"), nodes("SAVER_NODES"), { LEAN_KEYPAIR: k.keyFile, LEAN_RPC_PER_MIN: env.LEAN_RPC_PER_MIN ?? "240", LEAN_FEE_MAX: env.LEAN_FEE_MAX ?? "100000", LEAN_PAYER_WARN_SOL: "3", LEAN_PAYER_CRIT_SOL: "1" });
    // The outsider asks a keyed node itself too (its own, else the saver's): from AWS the free ones refuse lists (429), and this task's gateway asks
    // the paid node for a list only after a free one has given one, so it saw nothing (29 Dec). Without a keyed node it reads through the gateway.
    const own = keyedFirst("outsider", "OUTSIDER_RPC_URL"), keyed = own ?? keyedFirst("outsider", "SAVER_RPC_URL"), free = nodes("OUTSIDER_NODES");
    if (!own && free.length < 2) throw new Error("the outsider needs at least two nodes");
    outsiderHealth = part("outsider", "outsider", keyed, free, { LEAN_WATCH_KEYS: need("KEEPER_KEYS"), LEAN_PAYER_WARN_SOL: "3", LEAN_PAYER_CRIT_SOL: "1" }, keyed ? [] : [gw("outsider")]);
    if (helper) {
      // The helper lives off lists. From AWS the free nodes refuse them (429), and this task's gateway asks the paid node for a list only after a
      // free one has given one: so, like the outsider, it asks the keyed node itself. That node's lists can miss accounts; the keeper keeps what it
      // has seen until a read by address says that it is gone, so a miss only delays. It signs only when LIVE and HELPER_LIVE both say so.
      // Two helpers do the same work; the programs take the first. Its key is its own: not the saver's, not one that another keeper signs with.
      const h = signer("helper", "HELPER_KEYPAIR", "HELPER_PUBKEY"), url = keyedFirst("helper", "SAVER_RPC_URL");
      if (!url) throw new Error("the helper needs the keyed node (SAVER_RPC_URL): from AWS the free ones refuse lists");
      const health = join(state("helper"), "health.json"), signs = live.length > 0 && env.HELPER_LIVE?.trim() === "on";
      specs.push({
        name: "helper", uid: UID.helper, cwd: join(app, "saver"), stopPhase: 0, stopMs: 10_000,
        cmd: [node, "--import", `file://${join(app, "sup/env-from-file.mjs")}`, "--import", "tsx/esm", "src/lean-keeper.ts", ...(signs ? live : [])],
        env: sentry("helper", "lean-keeper\\.ts$", {
          ...base, LEAN_KEEPER: "helper", LEAN_CLUSTER: "devnet", LEAN_STACK_MANIFEST: manifestFile, LEAN_KEYPAIR: h.keyFile, LEAN_HEALTH_FILE: health,
          LEAN_RPC_URL_SECRET_FILE: url, LEAN_RPC_FALLBACKS: nodes("HELPER_NODES").join(",") || "off", LEAN_RPC_PER_MIN: env.HELPER_RPC_PER_MIN ?? "120",
        }),
        // the keeper begins a worker anew after a minute without a look, so only a process that writes nothing can be told from here; a blind one
        // shows as a quiet keeper
        refused: h.refused, alive: fileFresh(health, 300_000), graceMs: 180_000, everyMs: 15_000, failures: 3,
      });
    }
  } else {
    const k = signer("keeper", "KEEPER_KEYPAIR", "KEEPER_PUBKEY");
    specs.push({
      name: "keeper", uid: UID.keeper, cmd: [node, "--import", "tsx/esm", "src/lean-keeper.ts", ...live], cwd: join(app, "keeper"), after: ["gateway"], stopPhase: 0, stopMs: 25_000,
      env: sentry("keeper", "lean-keeper\\.ts$", {
        ...base, ...signing, LEAN_MANIFEST: manifestFile, LEAN_KEEPER: "launch", SVC_DIR: keeperData, LEAN_KEYPAIR: k.keyFile,
        LEAN_RPC_URL: gw("keeper"), LEAN_RPC_FALLBACKS: "off", LEAN_RPC_PER_MIN: env.LEAN_RPC_PER_MIN ?? "240", LEAN_MAX_MARKETS: "250", LEAN_WS_URL: env.KEEPER_WS_URL?.trim() || "off",
        LEAN_PAYER_WARN_SOL: "0.3", LEAN_PAYER_CRIT_SOL: "0.1", LEAN_KEEPER_NAME: "lean-keeper-rewrite",
        LEAN_HEALTH_FILE: join(keeperData, "health.json"), LEAN_INFLIGHT_FILE: join(keeperData, "takeovers.json"),
      }),
      refused: k.refused, alive: fileFresh(join(keeperData, "health.json"), 180_000), graceMs: 300_000, everyMs: 10_000, failures: 1,
    });
  }

  // Pyth BTC, SOL, ETH: off unless switched on. The closed dex reads the feeds that Pyth sponsors on devnet.
  let pusherHealth;
  if (flag("PYTH_PUSHER")) {
    const pusherData = state("pusher");
    pusherHealth = join(pusherData, "health.json");
    const hermes = secret("pusher", "hermes.key", need("HERMES_KEY"));
    const p = signer("pusher", "PUSHER_KEYPAIR", "PUSHER_PUBKEY");
    specs.push({
      name: "pusher", uid: UID.pusher, cmd: [node, "--import", "tsx/esm", "src/lean-pyth-pusher.ts", ...live], cwd: join(app, "keeper"), after: ["gateway"], stopPhase: 0,
      env: sentry("pusher", "lean-pyth-pusher\\.ts$", {
        ...base, ...signing, LEAN_KEYPAIR: p.keyFile, HERMES_KEY_FILE: hermes, LEAN_RPC_URL: gw("pusher"), LEAN_RPC_FALLBACKS: "",
        PUSH_FEEDS: env.PUSH_FEEDS ?? "BTC,SOL,ETH", PUSH_EVERY_MS: env.PUSH_EVERY_MS ?? "30000", PUSH_HEALTH_FILE: pusherHealth,
      }),
      refused: p.refused, alive: fileFresh(pusherHealth, 600_000), graceMs: 600_000, everyMs: 60_000, failures: 1,
    });
  } else skipped.push("pusher off (PYTH_PUSHER=off)");

  // long-tail prices (PushFeed): off unless switched on. A price needs two of the three signers that the set on chain names; an AWS key is none of them yet.
  if (flag("PUSHFEED")) {
    if (!manifest.programs?.push_feed) throw new Error("PUSHFEED=on but the manifest names no push_feed program");
    const data_ = state("pushfeed"), policy = dir(join(data_, "policy"), 0o700, UID.pushfeed);
    const f = signer("pushfeed", "PUSHFEED_KEYPAIR", "PUSHFEED_PUBKEY");
    const own = Object.fromEntries(Object.entries(env).filter(([n]) => n.startsWith("PFP_")));
    specs.push({
      name: "pushfeed", uid: UID.pushfeed, cmd: [node, "--import", "tsx/esm", "src/lean-pushfeed-pusher.ts", ...live], cwd: join(app, "keeper"), after: ["gateway"], stopPhase: 0,
      env: {
        ...base, PFP_PROGRAM_ID: manifest.programs.push_feed.id, PFP_SET: manifest.singletons?.pushSet ?? "", PFP_CORE_PROGRAM: manifest.programs.percolator?.id ?? "",
        PFP_RELAY_PROGRAM: manifest.programs.feed_relay?.id ?? "", PFP_USER_FEEDS: "1", PFP_TICK_MS: "10000", PFP_LAND_WAIT_MS: "5000", PFP_LOW_BALANCE_SOL: "0.05",
        PFP_POOL_RPC_URL: "https://api.mainnet-beta.solana.com,https://solana-rpc.publicnode.com|10", PFP_POLICY_DIR: policy, PFP_USER_FEEDS_STATE: join(data_, "user-feeds.json"), PFP_LUT_FILE: join(data_, "lut.json"), PFP_ARCHIVE_DIR: join(data_, "archive"),
        PFP_SOURCE_CACHE_DIR: join(data_, "source-cache"), ...own, PFP_KEYPAIR: f.keyFile, PFP_RPC_URL: gw("pushfeed"), PFP_EXPECT_GENESIS: manifest.genesisHash,
        ...(env.HERMES_KEY ? { HERMES_KEY_FILE: secret("pushfeed", "hermes.key", env.HERMES_KEY.trim()) } : {}), PFP_HEALTH_FILE: join(data_, "health.json"),
      },
      refused: f.refused,
    });
  } else skipped.push("pushfeed off (PUSHFEED=off)");

  // indexer and its database copy. The indexer and the copy start only after the restore: an empty database must never replace the copy.
  const port = env.INDEXER_PORT ?? "8791"; // the tunnel's public hostnames point at it
  const db = join(indexerData, "lean.sqlite");
  const litestream = bin.litestream ?? "litestream";
  const s3env = Object.fromEntries(["AWS_CONTAINER_CREDENTIALS_RELATIVE_URI", "AWS_REGION", "AWS_DEFAULT_REGION"].filter((n) => env[n]).map((n) => [n, env[n]]));
  specs.push({
    name: "restore", uid: UID.indexer, oneShot: true, cmd: [litestream, "restore", "-config", litestreamFile, "-if-db-not-exists", "-if-replica-exists", db], env: { ...base, ...s3env }, stopPhase: 1,
  });
  // percolator-indexer#597: it opens only a file with its mark. `init` makes one where nothing lies, before Litestream can put anything there, and
  // leaves a restored one alone. An indexer without the command (the one of before) starts as it did.
  const init = existsSync(join(app, "indexer/src/lean/init.ts"));
  const fileReady = init ? "init" : "restore";
  if (init) specs.push({ name: "init", uid: UID.indexer, after: ["restore"], oneShot: true, cwd: join(app, "indexer"), cmd: [node, "--import", "tsx/esm", "src/lean/init.ts", "--db", db], env: base, stopPhase: 1 });
  specs.push({ name: "litestream", uid: UID.indexer, after: [fileReady], cmd: [litestream, "replicate", "-config", litestreamFile], env: { ...base, ...s3env }, stopPhase: 2, stopMs: 30_000 });
  // its websocket is keyed (its own key if INDEXER_WS_URL is set, else the gateway's): read from a file in-process, never put in the environment
  const wsUrl = env.INDEXER_WS_URL?.trim() || (rpcUrls ? wsOf(rpcUrls) : "");
  if (wsUrl) redacted(wsUrl);
  const ws = wsUrl ? { LEAN_WS_URL_SECRET_FILE: secret("indexer", "ws.url", wsUrl) } : { LEAN_WS_URL: "off" };
  // pages of 1000 signatures the indexer may read back per program in a full pass. Its own number is 300
  const pages = env.LEAN_BACKFILL_PAGES?.trim() || "3000";
  if (!/^[1-9]\d*$/.test(pages)) throw new Error("LEAN_BACKFILL_PAGES is a whole number of pages, 1 or more");
  specs.push({
    name: "indexer", uid: UID.indexer, after: [fileReady, "gateway"], cwd: join(app, "indexer"), stopPhase: 1, stopMs: 15_000,
    cmd: [node, "--import", `file://${join(app, "sup/env-from-file.mjs")}`, "--import", "tsx/esm", "src/lean/service.ts", "--stack", manifestFile, "--db", db, "--port", port, "--poll-ms", "60000"],
    env: sentry("indexer", "service\\.ts$", { ...base, LEAN_CLUSTER: "devnet", LEAN_RPC_URL: gw("indexer"), LEAN_RPC_FALLBACKS: "", LEAN_INDEXER_HOST: "127.0.0.1", LEAN_FAST: "1", LEAN_BACKFILL_PAGES: pages, ...ws }),
    alive: httpOk(`http://127.0.0.1:${port}/health`, indexerAlive), graceMs: 300_000, everyMs: 60_000, failures: 5,
  });

  if (!tunnel()) skipped.push("tunnel off (no TUNNEL_TOKEN): the indexer answers inside the task only");
  // the site's store for its limits (limits.mjs), in place of Upstash: on 127.0.0.1 only, the tunnel gives it a public name of its own
  const limitsToken = env.LIMITS_TOKEN?.trim();
  if (limitsToken) {
    const limitsData = state("limits"), limitsPort = env.LIMITS_PORT ?? "24880";
    specs.push({
      name: "limits", uid: UID.limits, cmd: [node, join(app, "sup/limits.mjs")], cwd: join(app, "sup"), stopPhase: 1,
      env: { ...base, LIMITS_TOKEN_FILE: secret("limits", "token", limitsToken), LIMITS_FILE: join(limitsData, "store.json"), LIMITS_PORT: limitsPort },
      refused: limitsToken.length < 32 ? "the limits store's token is shorter than 32 characters" : null,
      alive: httpOk(`http://127.0.0.1:${limitsPort}/health`, (_b, s) => s === 200), graceMs: 30_000, everyMs: 15_000, failures: 3,
    });
  }

  // dry, the outsider's code 2 is expected (no market with a seat yet): said in its own lines, never held on the one process alarm
  const watch = watchWork({ keeperHealth: outsiderHealth ? (live.length ? outsiderHealth : undefined) : join(keeperData, "health.json"), keeperFaultMs: outsiderHealth ? 120_000 : 600_000, pusherHealth });
  setInterval(() => { void fetch(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(8_000) }).then((r) => r.json()).then((h) => watch.indexer(h)).catch(() => {}); }, 60_000).unref();
  const notes = (now) => watch.notes(now);
  // a keeper that has gone quiet: a line of its own, with an alarm of its own, so that it neither hides nor is hidden by the process alarm
  let keepers = [];
  // a wrong setting of the watch must never stop the task: it is said, and the rest runs
  try { keepers = parseKeepers(env.QUIET_KEEPERS); } catch (e) { console.log(`ALERT devnet-one process=keeper-watch is off: ${e.message}`); }
  if (keepers.length) {
    const look = quietWatch({ keepers, rpc: gw("keeper") });
    setInterval(() => { void look().then((found) => { for (const line of found) console.log(`KEEPER-QUIET ${line}`); }); }, 60_000).unref();
  }

  return { specs, secrets, notes, skipped };

  function buildSeat() {
    for (const n of ["push_feed", "feed_relay", "risk_controller", "percolator"]) if (!manifest.programs?.[n]) throw new Error(`the manifest names no ${n} program`);
    // both exchanges of the stack: the robot and the feed count only the markets that these files prove (keeper#654, #655). With one of them the other's
    // markets would lose their places, so the second is a setting that has to be given; "none" says that there is no other
    const more = need("MANIFEST_MORE_GZ_B64") === "none" ? null : unz("MANIFEST_MORE_GZ_B64"), theirs = more && JSON.parse(more);
    if (theirs) for (const n of ["push_feed", "feed_relay", "risk_controller", "percolator", "launcher"]) if (theirs.programs?.[n]?.id !== manifest.programs?.[n]?.id) throw new Error(`the two manifests are not of one stack (${n})`);
    const manifests = [manifestFile, ...(more ? [file(join(cfgDir, "stack-manifest.earlier.public.json"), more, 0o444)] : [])].join(",");
    const idx = Number(need("SEAT_IDX")), keys = need("SET_KEYS").split(",").map((x) => x.trim()), orders = env.ORDERS?.trim() || "dry";
    if (idx !== 1 && idx !== 2) throw new Error("SEAT_IDX is 1 or 2: the Mac keeps 0");
    if (keys.length !== 3 || new Set(keys).size !== 3) throw new Error("SET_KEYS names the three keys of the price set, in the set's order");
    if (orders !== "dry" && orders !== "live") throw new Error("ORDERS is dry or live");
    // one key, one user: the robot posts prices with it and the price server signs fills with it (as on the Mac)
    const f = signer("pushfeed", "PUSHFEED_KEYPAIR", "PUSHFEED_PUBKEY");
    const mine = need("PUSHFEED_PUBKEY");
    const refused = f.refused ?? (keys[idx] !== mine ? `the set's key ${idx} is ${keys[idx]}, the seat's key is ${mine}` : null);
    const robotDir = state("pushfeed"), shimDir = state("shim");
    const free = (n) => Object.fromEntries(Object.entries(env).filter(([k]) => k.startsWith(n)));
    const poolFile = (name) => { const v = need(name).trim(); redacted(v); return secret("pushfeed", `${name}.key`, v); };
    const robotProviders = file(join(cfgDir, "providers.json"), providers(need("ROBOT_PROVIDERS"), poolFile), 0o444);
    const feedProviders = file(join(cfgDir, "providers-feed.json"), providers(need("FEED_PROVIDERS"), poolFile), 0o444);
    const wsKey = secret("pushfeed", "ws.key", need("ORDERS_WS_KEY").trim()), shimKey = secret("shim", "ws.key", need("ORDERS_WS_KEY").trim());

    const subs = [["risk_controller", 0], ["feed_relay", 352], ["percolator", 0], ["push_feed", 0]].map(([k, size]) => ({ program: manifest.programs[k].id, size }));
    const shimPort = env.SHIM_PORT ?? "24870", feedPort = env.FEED_PORT ?? "24860", port = Number(env.ORDERS_PORT ?? 24851 + idx);
    specs.push({
      name: "shim", uid: UID.shim, cmd: [node, join(app, "orders/shim.mjs")], cwd: join(app, "orders"), after: ["gateway"], stopPhase: 2,
      env: { ...base, PORT: shimPort, UP: gw("orders"), CAP: "30", BURST: "60", RESEND: "1000", WSS_KEY: shimKey, SUBS: JSON.stringify(subs), LISTS: join(shimDir, "shim-lists.json"), ...(env.SNAP_URL ? { SNAP: env.SNAP_URL } : {}), ...(env.ORDERS_WSS ? { WSS: env.ORDERS_WSS } : {}), ...(env.ORDERS_WSS_PAID ? { WSS_PAID: env.ORDERS_WSS_PAID } : {}) },
      ready: httpOk(`http://127.0.0.1:${shimPort}/`), alive: httpOk(`http://127.0.0.1:${shimPort}/`), graceMs: 60_000, everyMs: 15_000, failures: 4,
    });

    // what must outlive a task, whose /data is empty when it starts: the robot's list of who has a place (keeper#610) and what the price server has
    // answered (lean#104). SEAT_KEEP_DIR and SEAT_COPY_DIR are two disks of their own, made for this user (seats.tf); without them /data (a test)
    const keep = env.SEAT_KEEP_DIR?.trim() || robotDir, copy = env.SEAT_COPY_DIR?.trim(), listFrom = env.SEAT_LIST_FROM?.trim();
    const phase = need("PFP_TICK_PHASE_MS"), health = join(robotDir, "health.json"), feedsState = join(keep, "user-feeds.json");
    // SEAT_LIST_FROM: this run only gives the robot a list from that file; it sends nothing and ends
    if (listFrom) skipped.push(`pushfeed takes its list from ${listFrom} and stops: take SEAT_LIST_FROM out afterwards`);
    specs.push({
      name: "pushfeed", uid: UID.pushfeed, cmd: [node, "--import", "tsx/esm", "src/lean-pushfeed-pusher.ts", ...(listFrom ? ["--list", listFrom] : live)], cwd: join(app, "price"), after: ["gateway"], stopPhase: 0,
      env: {
        ...base, PFP_TICK_MS: "10000", PFP_USER_FEEDS_MS: "3000", PFP_LAND_WAIT_MS: "5000", PFP_LOW_BALANCE_SOL: "0.3", ...free("PFP_"),
        PFP_TICK_PHASE_MS: phase, PFP_PROGRAM_ID: manifest.programs.push_feed.id, PFP_SET: manifest.singletons?.pushSet ?? "", PFP_CORE_PROGRAM: manifest.programs.percolator.id,
        PFP_RELAY_PROGRAM: manifest.programs.feed_relay.id, PFP_MANIFEST: manifests, PFP_PROVIDERS: robotProviders, PFP_USER_FEEDS_STATE: feedsState, PFP_LUT_FILE: join(keep, "lut.json") /* or every start of a signing seat makes and pays another table */,
        PFP_HEALTH_FILE: health, PFP_KEYPAIR: f.keyFile, PFP_RPC_URL: gw("pushfeed"), PFP_EXPECT_GENESIS: manifest.genesisHash,
        ...(copy ? { PFP_USER_FEEDS_COPY: join(copy, "user-feeds.json") } : {}),
      },
      refused, ...(listFrom ? { oneShot: true } : { alive: fileFresh(health, 180_000), graceMs: 300_000, everyMs: 10_000, failures: 1 }),
    });

    const markets = join(robotDir, "markets.json");
    specs.push({
      name: "feed", uid: UID.pushfeed, cmd: [node, "--import", "tsx/esm", "src/lean-orders-feed.ts"], cwd: join(app, "price"), after: ["shim"], stopPhase: 1,
      env: { ...base, ...free("OF_"), OF_RPC_URL: `http://127.0.0.1:${shimPort}`, OF_PROVIDERS: feedProviders, OF_MANIFEST: manifests, OF_FEEDS: feedsState, OF_MARKETS: markets, OF_PORT: feedPort },
      ready: httpOk(`http://127.0.0.1:${feedPort}/`), alive: httpOk(`http://127.0.0.1:${feedPort}/`), graceMs: 180_000, everyMs: 15_000, failures: 4,
    });

    // the price server. Live: the three public names and the set's keys, so it finds the other two wherever they run. Dry: no other server to call, and
    // strangers' keys in their two places, so whoever calls it as one of them (with a real key of the set, too) is refused and nothing gets two signatures
    const peers = orders === "live" ? need("ORDERS_PEERS").split(",").map((x) => x.trim()) : ["ws://127.0.0.1:1", "ws://127.0.0.1:1", "ws://127.0.0.1:1"];
    if (peers.length !== 3) throw new Error("ORDERS_PEERS names the three servers, in the set's order");
    const stranger = () => base58(generateKeyPairSync("ed25519").publicKey.export({ format: "der", type: "spki" }).subarray(-32));
    const serverKeys = orders === "live" ? keys : keys.map((k, i) => (i === idx ? k : stranger()));
    const wsFree = env.ORDERS_WSS ?? "wss://api.devnet.solana.com";
    // further keyed entries of RPC_URLS are further lines for the price server too (between ORDERS_WS_KEY's and the free one). Each address holds its
    // key, so it is a file of its own that the server reads, never a word of the settings. A server without `wssMore` ignores it.
    const wssMore = (env.RPC_URLS?.trim() ? wsAll(env.RPC_URLS).slice(1) : []).map((u, i) => ({ url: "", keyFile: secret("pushfeed", `ws-more-${i + 1}.url`, u) }));
    const cfg = file(join(cfgDir, "orders.json"), JSON.stringify({ idx, host: "127.0.0.1", port, peers, rpc: `http://127.0.0.1:${shimPort}`, wss: wsFree, ...(wssMore.length && { wssMore }), wssKeyFile: wsKey, wssPaid: env.ORDERS_WSS_PAID,
      feed: `http://127.0.0.1:${feedPort}`, markets, keys: serverKeys, keyFile: f.keyFile, via: "cf-connecting-ip", memory: join(keep, "orders.slot") }), 0o444);
    specs.push({
      name: "orders", uid: UID.pushfeed, cmd: [node, join(app, "orders/orders-server.mjs")], cwd: join(app, "orders"), after: ["shim", "feed"], stopPhase: 0,
      env: { ...base, CFG: cfg }, refused, alive: httpOk(`http://127.0.0.1:${port}/`, (b) => JSON.parse(b).slot !== undefined), graceMs: 120_000, everyMs: 15_000, failures: 4,
    });
    if (!tunnel()) skipped.push("tunnel off (no TUNNEL_TOKEN): the price server answers inside the task only");

    const robot = watchRobot({ healthFile: health, live: live.length > 0 }), server = watchServer({ live: orders === "live" });
    let polls = 0;
    setInterval(() => console.log(robotLine(readJson(health))), 60_000).unref();
    setInterval(() => { void fetch(`http://127.0.0.1:${port}/`, { signal: AbortSignal.timeout(8_000) }).then((r) => r.json()).catch(() => null).then((h) => { server.see(h); if (polls++ % 10 === 1) console.log(serverLine(h)); }); }, 30_000).unref();
    return { specs, secrets, skipped, notes: (now) => [...robot(now), ...server.notes(now)] };
  }
}

/** The names of the environment variables that carry secrets: the entry point drops them as soon as the files are written. */
export const SECRET_ENV = ["KEEPER_KEYPAIR", "PUSHER_KEYPAIR", "PUSHFEED_KEYPAIR", "HERMES_KEY", "TUNNEL_TOKEN", "RPC_URLS", "INDEXER_WS_URL", "SENTRY_DSN",
  "SAVER_RPC_URL", "OUTSIDER_RPC_URL", "HELPER_KEYPAIR", "ORDERS_WS_KEY", "POOL_KEY_1", "POOL_KEY_3", "LIMITS_TOKEN"];
export const readManifest = (path) => JSON.parse(readFileSync(path, "utf8"));
