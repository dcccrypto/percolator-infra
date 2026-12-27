// The site's limit store (limits.mjs): the two commands, what it refuses, and that counts and single-use marks outlive a restart.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { main, SCRIPT, server, Store } from "./limits.mjs";

const TOKEN = "t".repeat(40);
let at = 1_800_000_000_000; // a whole number of minutes
const clock = () => at;
const WINDOW = 60_000;
const slide = (store, id, limit, cost = 1, window = WINDOW) => {
  const n = Math.floor(at / window);
  return store.run(["evalsha", SCRIPT, 3, `${id}:${n}`, `${id}:${n - 1}`, "", limit, at, window, cost]);
};

test("the window counts up to the limit and refuses after it", () => {
  const s = new Store({ clock });
  assert.deepEqual([1, 2, 3, 4].map(() => slide(s, "a", 3)[0]), [2, 1, 0, -1]);
  assert.deepEqual(slide(s, "b", 3), [2, 3], "another caller has its own count");
});

test("half of the window before still counts, and an old window does not", () => {
  const s = new Store({ clock });
  at = 1_800_000_000_000;
  for (let i = 0; i < 10; i++) slide(s, "a", 10);
  at += WINDOW + WINDOW / 2;
  assert.deepEqual([1, 2, 3, 4, 5, 6].map(() => slide(s, "a", 10)[0]), [4, 3, 2, 1, 0, -1], "5 of the 10 before still count");
  at += 2 * WINDOW;
  assert.equal(slide(s, "a", 10)[0], 9);
});

test("a count lives two windows and a second from its first call, then it is gone", () => {
  const s = new Store({ clock });
  at = 1_800_000_000_000;
  slide(s, "a", 5);
  at += 50_000;
  slide(s, "a", 5);
  at = 1_800_000_000_000 + 2 * WINDOW + 999;
  s.sweep();
  assert.equal(s.map.size, 1, "a later call does not renew it");
  at += 2;
  s.sweep();
  assert.equal(s.map.size, 0);
});

test("set nx ex: once, until it expires", () => {
  const s = new Store({ clock });
  const set = () => s.run(["set", "pg:handoff:x", 1, "nx", "ex", 90]);
  assert.equal(set(), "OK");
  assert.equal(set(), null);
  at += 90_001;
  assert.equal(set(), "OK");
});

test("nothing else runs: no other command, script, form or number", () => {
  const s = new Store({ clock });
  const ok = ["evalsha", SCRIPT, 3, "c", "p", "", 5, at, WINDOW, 1];
  const with_ = (i, v) => ok.map((x, n) => (n === i ? v : x));
  for (const c of [["get", "c"], ["del", "c"], ["flushall"], ["keys", "*"], ["config", "get", "*"], ["eval", "return 1", 0], ["script", "load", "x"],
    ["set", "k", 1], ["set", "k", 1, "ex", 5, "nx"], ["set", "k", 1, "xx", "ex", 5], ["set", "k", { a: 1 }, "nx", "ex", 5], ["set", "k", 1, "nx", "ex", 0], ["set", "k", 1, "nx", "ex", 700_000],
    with_(1, "0".repeat(40)), with_(2, 2), with_(5, "dyn"), with_(3, ""), with_(3, "k".repeat(513)), with_(3, 7), with_(6, "5"), with_(6, -1), with_(8, 0), with_(8, 1e12), with_(9, 0), with_(9, -5), with_(9, 1.5), [...ok, "x"], ok.slice(0, 9), [], "get", null]) {
    assert.throws(() => s.run(c), /^Error: ERR /, JSON.stringify(c));
  }
  assert.equal(s.map.size, 0);
});

test("full: a new caller is refused, a live count is never dropped, room returns as keys expire", () => {
  const s = new Store({ clock, max: 2 });
  at = 1_800_000_000_000;
  slide(s, "a", 5);
  slide(s, "b", 5);
  assert.throws(() => slide(s, "c", 5), /full/);
  assert.equal(slide(s, "a", 5)[0], 3, "the ones inside go on");
  at += 3 * WINDOW;
  assert.equal(slide(s, "c", 5)[0], 4);
});

test("counts and marks come back from the file; expired ones do not", () => {
  const a = new Store({ clock });
  at = 1_800_000_000_000;
  for (let i = 0; i < 3; i++) slide(a, "a", 3);
  a.run(["set", "once", 1, "nx", "ex", 30]);
  a.run(["set", "short", 1, "nx", "ex", 1]);
  at += 2_000;
  const b = new Store({ clock });
  b.load(a.dump());
  assert.equal(slide(b, "a", 3)[0], -1);
  assert.equal(b.run(["set", "once", 1, "nx", "ex", 30]), null);
  assert.equal(b.run(["set", "short", 1, "nx", "ex", 30]), "OK");
});

const listen = (s) => new Promise((done) => s.listen(0, "127.0.0.1", () => done(`http://127.0.0.1:${s.address().port}`)));
const post = (url, path, body, auth = `Bearer ${TOKEN}`) => fetch(`${url}${path}`, { method: "POST", headers: auth ? { authorization: auth } : {}, body: typeof body === "string" ? body : JSON.stringify(body) })
  .then(async (r) => ({ status: r.status, body: await r.json() }));

test("over HTTP: the token, the two paths, the sizes and the rate", async (t) => {
  let now = 0;
  const srv = server(new Store(), TOKEN, { rate: 10, clock: () => now });
  t.after(() => { srv.close(); srv.closeAllConnections(); });
  const url = await listen(srv), set = (k) => ["set", k, 1, "nx", "ex", 60];
  assert.deepEqual(await post(url, "/pipeline", [set("a"), set("a"), ["get", "a"]]), { status: 200, body: [{ result: "OK" }, { result: null }, { error: "ERR only the app's two commands" }] });
  assert.deepEqual(await post(url, "/", set("b")), { status: 200, body: { result: "OK" } });
  assert.equal((await post(url, "/", ["flushall"])).status, 400);
  for (const auth of ["", "Bearer ", `Bearer ${TOKEN}x`, `Bearer ${TOKEN.slice(1)}`, `bearer ${TOKEN}`, TOKEN]) assert.equal((await post(url, "/pipeline", [set("x")], auth)).status, 401, auth);
  const health = await fetch(`${url}/health`);
  assert.equal(health.status, 200);
  assert.equal(health.headers.get("connection"), "close", "an asker without the token keeps no connection");
  for (const [method, path] of [["GET", "/"], ["GET", "/pipeline"], ["POST", "/health"], ["POST", "/multi-exec"], ["PUT", "/"], ["POST", "/pipeline?x=1"]]) assert.equal((await fetch(`${url}${path}`, { method })).status, 404, `${method} ${path}`);
  assert.equal((await post(url, "/pipeline", "{")).status, 400);
  assert.equal((await post(url, "/pipeline", "5")).status, 400);
  assert.equal((await post(url, "/pipeline", Array(101).fill(set("y")))).status, 400);
  assert.equal((await post(url, "/pipeline", [set("y".repeat(70_000))])).status, 413);
  now += 60_000;
  assert.equal((await post(url, "/pipeline", Array(20).fill(set("z")))).status, 200, "twice the rate at once");
  assert.equal((await post(url, "/pipeline", [set("z")])).status, 429);
  now += 100;
  assert.equal((await post(url, "/pipeline", [set("z")])).status, 200);
});

test("a short token is not a token", () => {
  for (const t of ["", "short", undefined]) assert.throws(() => server(new Store(), t), /32 characters/);
});

test("the process: writes its file, starts again from it, and starts empty from a broken one", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "limits-")), tokenFile = join(dir, "token"), file = join(dir, "store.json");
  writeFileSync(tokenFile, `${TOKEN}\n`);
  const env = { LIMITS_TOKEN_FILE: tokenFile, LIMITS_FILE: file, LIMITS_PORT: "0" }, lines = [];
  const start = async () => { const app = main(env, (l) => lines.push(l)); await new Promise((done) => app.srv.once("listening", done)); return { app, url: `http://127.0.0.1:${app.srv.address().port}` }; };
  const once = [["set", "once", 1, "nx", "ex", 60]];
  const first = await start();
  assert.equal((await post(first.url, "/pipeline", once)).body[0].result, "OK");
  await new Promise((done) => setTimeout(done, 1_300));
  assert.match(readFileSync(file, "utf8"), /"once"/, "written while running, not only on the way out");
  await post(first.url, "/pipeline", [["set", "late", 1, "nx", "ex", 60]]);
  first.app.stop();
  assert.match(readFileSync(file, "utf8"), /"late"/);
  const second = await start();
  assert.equal((await post(second.url, "/pipeline", once)).body[0].result, null);
  second.app.stop();
  writeFileSync(file, "not a store");
  const third = await start();
  t.after(() => third.app.stop());
  assert.equal((await post(third.url, "/pipeline", once)).body[0].result, "OK");
  assert.ok(lines.some((l) => l.includes("starting empty")));
});
