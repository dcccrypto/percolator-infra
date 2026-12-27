// The app's own clients against the store, and the library's own script against the store's copy of it.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";
import fengari from "fengari";
import { SCRIPT, server, Store } from "../limits.mjs";

const TOKEN = "s".repeat(64);
const up = (store, port = 0) => new Promise((done) => {
  const srv = server(store, TOKEN, { rate: 5_000 });
  srv.listen(port, "127.0.0.1", () => done({ srv, port: srv.address().port, url: `http://127.0.0.1:${srv.address().port}`, down: () => new Promise((d) => { srv.close(d); srv.closeAllConnections(); }) }));
});
/** one Vercel instance: its own client and its own limiter, as app/lib/upstash-rate-limit.ts makes them */
const instance = (url, limit) => {
  const redis = new Redis({ url, token: TOKEN });
  return { redis, limiter: new Ratelimit({ redis, limiter: Ratelimit.slidingWindow(limit, "60 s"), prefix: "rl:test", analytics: false }) };
};
/** the window turns over on the whole minute: stay clear of it */
const calm = async () => { const left = 60_000 - (Date.now() % 60_000); if (left < 8_000) await new Promise((r) => setTimeout(r, left + 100)); };

test("20 instances at once share one count, and one single-use mark", async () => {
  await calm();
  const s = await up(new Store());
  const all = Array.from({ length: 20 }, () => instance(s.url, 30));
  const calls = await Promise.all(all.flatMap((i) => Array.from({ length: 5 }, () => i.limiter.limit("203.0.113.7"))));
  assert.equal(calls.filter((c) => c.success).length, 30);
  assert.ok(calls.every((c) => c.reason === undefined), "answered by the store, not let through by a time limit");
  const marks = await Promise.all(all.map((i) => i.redis.set("pg:handoff:abc", 1, { nx: true, ex: 90 })));
  assert.deepEqual(marks.filter((m) => m !== null), ["OK"]);
  assert.equal((await instance(s.url, 30).limiter.limit("203.0.113.8")).remaining, 29);
  await s.down();
});

test("a restart keeps the counts and the marks", async () => {
  await calm();
  const first = new Store();
  let s = await up(first);
  const i = instance(s.url, 3);
  for (let n = 0; n < 3; n++) assert.equal((await i.limiter.limit("a")).success, true);
  assert.equal(await i.redis.set("mark", 1, { nx: true, ex: 90 }), "OK");
  await s.down();
  const second = new Store();
  second.load(first.dump());
  s = await up(second, s.port);
  const j = instance(s.url, 3);
  assert.equal((await j.limiter.limit("a")).success, false);
  assert.equal(await j.redis.set("mark", 1, { nx: true, ex: 90 }), null);
  await s.down();
});

test("the store away: the clients get an error, never an answer of yes", async () => {
  const s = await up(new Store());
  await s.down();
  const redis = new Redis({ url: s.url, token: TOKEN, retry: { retries: 1, backoff: () => 50 } });
  await assert.rejects(redis.set("mark", 1, { nx: true, ex: 90 }));
  await assert.rejects(new Ratelimit({ redis, limiter: Ratelimit.slidingWindow(3, "60 s"), prefix: "rl:test", analytics: false }).limit("a"));
});

test("a wrong token gets an error", async () => {
  const s = await up(new Store());
  await assert.rejects(new Redis({ url: s.url, token: "x".repeat(64) }).set("mark", 1, { nx: true, ex: 90 }), /unauthorised/);
  await s.down();
});

// ---- the script itself, in a Lua machine -----------------------------------------------------------------------------------------------------
const lib = createRequire(import.meta.url).resolve("@upstash/ratelimit").replace(/index\.js$/, "index.mjs");
const text = /var slidingWindowLimitScript = `([\s\S]*?)`;/.exec(readFileSync(lib, "utf8"))[1];

test("the hash the store answers to is the hash of the pinned library's script", () => {
  assert.equal(createHash("sha1").update(text).digest("hex"), SCRIPT);
});

const { lua, lauxlib, lualib, to_luastring, to_jsstring } = fengari;
/** runs the script as Redis would: GET gives a string or false, INCRBY a number, numbers in the answer are cut to integers */
function runScript(data, keys, args, now) {
  const L = lauxlib.luaL_newstate();
  lualib.luaL_openlibs(L);
  const list = (name, values) => { lua.lua_newtable(L); values.forEach((v, n) => { lua.lua_pushstring(L, to_luastring(String(v))); lua.lua_rawseti(L, -2, n + 1); }); lua.lua_setglobal(L, to_luastring(name)); };
  list("KEYS", keys);
  list("ARGV", args);
  lua.lua_newtable(L);
  lua.lua_pushcfunction(L, () => {
    const a = Array.from({ length: lua.lua_gettop(L) }, (_, n) => to_jsstring(lauxlib.luaL_tolstring(L, n + 1)));
    const [cmd, k, v] = [a[0], a[1], a[2]];
    const e = data.get(k), live = e && e[1] > now ? e : undefined;
    if (cmd === "GET") { if (live) lua.lua_pushstring(L, to_luastring(String(live[0]))); else lua.lua_pushboolean(L, 0); } else if (cmd === "INCRBY") {
      const value = (live?.[0] ?? 0) + Number(v);
      data.set(k, [value, live?.[1] ?? Infinity]);
      lua.lua_pushnumber(L, value);
    } else if (cmd === "PEXPIRE") { data.get(k)[1] = now + Number(v); lua.lua_pushnumber(L, 1); } else throw new Error(`unexpected ${cmd}`);
    return 1;
  });
  lua.lua_setfield(L, -2, to_luastring("call"));
  lua.lua_setglobal(L, to_luastring("redis"));
  if (lauxlib.luaL_dostring(L, to_luastring(text)) !== lua.LUA_OK) throw new Error(to_jsstring(lua.lua_tostring(L, -1)));
  const out = [1, 2].map((n) => { lua.lua_rawgeti(L, -1, n); const x = Math.trunc(lua.lua_tonumber(L, -1)); lua.lua_pop(L, 1); return x; });
  lua.lua_close(L);
  return out;
}

test("the store answers as the library's script does, on 5,000 calls", () => {
  let now = 1_800_000_000_000, seed = 7;
  const rand = (n) => { seed = (seed * 48_271) % 2_147_483_647; return seed % n; };
  const store = new Store({ clock: () => now }), data = new Map();
  const seen = new Set();
  for (let n = 0; n < 5_000; n++) {
    const window = [1_000, 60_000, 3_600_000][rand(3)], limit = rand(12), cost = 1 + rand(rand(20) ? 2 : 9), id = `id${rand(3)}:${window}`;
    now += rand(20) ? rand(window / 8) : rand(window * 4);
    const bucket = Math.floor(now / window), keys = [`${id}:${bucket}`, `${id}:${bucket - 1}`, ""], args = [limit, now, window, cost];
    const want = runScript(data, keys, args, now);
    const got = store.run(["evalsha", SCRIPT, 3, ...keys, ...args]);
    assert.deepEqual(got, want, `call ${n}: ${JSON.stringify({ keys, args })}`);
    seen.add(got[0] === -1 ? "refused" : got[0] < 0 ? "over" : got[0] === 0 ? "last" : "room");
    for (const k of keys.slice(0, 2)) assert.equal(store.get(k), data.get(k)?.[1] > now ? data.get(k)[0] : undefined, `call ${n}: what ${k} holds`);
  }
  assert.deepEqual([...seen].sort(), ["last", "over", "refused", "room"], "all four kinds of answer were met");
});
