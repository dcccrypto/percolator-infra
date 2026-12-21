/**
 * Lease arbiter for redundant keepers (see docs/LEASE-DESIGN.md).
 * One Durable Object per lease name; a DO is single-threaded and its storage writes are durable before a reply leaves (output gate),
 * so acquire / renew / release are linearizable. The arbiter decides WHO may sign and carries the epoch's block-height ceiling into
 * the next epoch's drain floor; it never sees a key or a transaction.
 *
 * Auth: every request body is HMAC-SHA256(secret of the lease's environment) in header x-lease-sig (hex). Body fields ts (ms) and
 * nonce (string) are required: a body older/newer than 30 s or a nonce seen in the last 2 min is refused.
 * Lease names: "<env>/<name>", env in ENVS; the secret is env var LEASE_HMAC_<ENV upper>.
 */
export interface Env {
  LEASE: DurableObjectNamespace;
  [k: string]: unknown;
}

const ENVS = ["devnet", "mainnet", "test"] as const;
const SKEW_MS = 30_000;
const NONCE_KEEP_MS = 120_000;
const TTL_MIN = 5_000, TTL_MAX = 60_000;
const NAME_RE = /^(devnet|mainnet|test)\/[a-z0-9][a-z0-9-]{0,62}$/;
const HOLDER_RE = /^[A-Za-z0-9._:\/-]{1,120}$/;

type Op = "acquire" | "renew" | "release" | "status";
interface Body { holder?: string; epoch?: number; ceiling?: number; ttlMs?: number; ts: number; nonce: string }
interface State { holder: string | null; epoch: number; expiresAt: number; ceiling: number; drainFloor: number; ttlMs: number; changes: number }

const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");

async function hmacOk(secret: string, raw: string, sig: string | null): Promise<boolean> {
  if (!sig || !/^[0-9a-f]{64}$/.test(sig)) return false;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  const bytes = new Uint8Array(sig.match(/../g)!.map((h) => parseInt(h, 16)));
  return crypto.subtle.verify("HMAC", key, bytes, new TextEncoder().encode(raw)); // constant-time compare
}
const isInt = (x: unknown): x is number => typeof x === "number" && Number.isSafeInteger(x) && x >= 0;

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname === "/health") return json({ ok: true });
    const m = /^\/v1\/lease\/([a-z]+)\/([a-z0-9-]+)\/(acquire|renew|release|status)$/.exec(url.pathname);
    if (!m || req.method !== "POST") return json({ error: "not found" }, 404);
    const name = `${m[1]}/${m[2]}`, op = m[3] as Op;
    if (!NAME_RE.test(name)) return json({ error: "bad lease name" }, 400);
    const envName = m[1] as (typeof ENVS)[number];
    const secret = env[`LEASE_HMAC_${envName.toUpperCase()}`];
    if (typeof secret !== "string" || secret.length < 32) return json({ error: "lease env not configured" }, 503);
    const raw = await req.text();
    if (raw.length > 2048) return json({ error: "body too large" }, 413);
    if (!(await hmacOk(secret, `${name}\n${op}\n${raw}`, req.headers.get("x-lease-sig")))) return json({ error: "bad signature" }, 401);
    const stub = env.LEASE.get(env.LEASE.idFromName(name));
    return stub.fetch(`https://lease/${op}`, { method: "POST", body: raw });
  },
};

export class Lease {
  constructor(private readonly ctx: DurableObjectState, _env: Env) {}

  private async load(): Promise<State> {
    return (await this.ctx.storage.get<State>("s")) ?? { holder: null, epoch: 0, expiresAt: 0, ceiling: 0, drainFloor: 0, ttlMs: 15_000, changes: 0 };
  }

  /** replay guard: a nonce is accepted once within NONCE_KEEP_MS; ts must be within SKEW_MS of the arbiter clock */
  private async fresh(b: Body, now: number): Promise<boolean> {
    if (!isInt(b.ts) || Math.abs(now - b.ts) > SKEW_MS || typeof b.nonce !== "string" || !/^[A-Za-z0-9-]{8,64}$/.test(b.nonce)) return false;
    const seen = (await this.ctx.storage.get<Record<string, number>>("n")) ?? {};
    if (seen[b.nonce] !== undefined) return false;
    for (const [k, t] of Object.entries(seen)) if (now - t > NONCE_KEEP_MS) delete seen[k];
    seen[b.nonce] = now;
    await this.ctx.storage.put("n", seen);
    return true;
  }

  async fetch(req: Request): Promise<Response> {
    const op = new URL(req.url).pathname.slice(1) as Op;
    let b: Body;
    try { b = JSON.parse(await req.text()); } catch { return json({ error: "bad json" }, 400); }
    const now = Date.now();
    if (!(await this.fresh(b, now))) return json({ error: "stale or replayed request" }, 409);
    const s = await this.load();
    const view = (extra: Record<string, unknown> = {}) => ({ holder: s.holder, epoch: s.epoch, expiresInMs: Math.max(0, s.expiresAt - now), ceiling: s.ceiling, drainFloor: s.drainFloor, ...extra });
    if (op === "status") return json(view());
    if (typeof b.holder !== "string" || !HOLDER_RE.test(b.holder)) return json({ error: "bad holder" }, 400);

    if (op === "acquire") {
      const ttl = b.ttlMs;
      if (!isInt(ttl) || ttl < TTL_MIN || ttl > TTL_MAX) return json({ error: "bad ttlMs" }, 400);
      const free = s.holder === null || now > s.expiresAt;
      if (!free && s.holder !== b.holder) return json(view({ granted: false }));
      if (s.holder !== b.holder) {
        // a new holder = a new epoch; everything the previous epochs could have signed has lastValid <= their acked ceiling
        s.drainFloor = Math.max(s.drainFloor, s.ceiling);
        s.epoch += 1; s.holder = b.holder; s.changes += 1;
      }
      s.ttlMs = ttl; s.expiresAt = now + ttl;
      await this.ctx.storage.put("s", s);
      return json(view({ granted: true }));
    }
    if (op === "renew") {
      if (s.holder !== b.holder || b.epoch !== s.epoch || now > s.expiresAt) return json(view({ granted: false, lost: true }));
      if (!isInt(b.ceiling)) return json({ error: "bad ceiling" }, 400);
      s.ceiling = Math.max(s.ceiling, b.ceiling); s.expiresAt = now + s.ttlMs;
      await this.ctx.storage.put("s", s);
      return json(view({ granted: true }));
    }
    if (op === "release") {
      if (s.holder === b.holder && b.epoch === s.epoch) { s.expiresAt = 0; await this.ctx.storage.put("s", s); return json(view({ released: true })); }
      return json(view({ released: false }));
    }
    return json({ error: "bad op" }, 400);
  }
}
