// The gateway against stand-in nodes (no network): a node that says it cannot serve a read must not be the last word.
import test from "node:test";
import assert from "node:assert/strict";
import { makeGateway } from "./gateway.mjs";

const UNAVAILABLE = { code: -32005, message: "IMAX backend unavailable" };
/** nodes "a" (first) and "b"; `ill(host, method)` = that node answers UNAVAILABLE */
function rig({ ill = () => false, nodes = ["a", "b"] } = {}) {
  const asked = [];
  let ahead = 0;
  const gw = makeGateway({
    upstreams: nodes.map((n) => `http://${n}.invalid;rate=1000`), upstreamFile: "", featuresFile: "/nonexistent", WebSocketImpl: null,
    methodRate: 1000, burstCap: 100, maxInflight: 16, deadlineMs: 2000, batchMs: 0, log: () => {}, now: () => Date.now() + ahead,
    request: async (url, body) => {
      const host = new URL(url).host[0], { method } = JSON.parse(body);
      asked.push(`${host} ${method}`);
      return { status: 200, text: JSON.stringify(ill(host, method) ? { jsonrpc: "2.0", id: 1, error: UNAVAILABLE } : { jsonrpc: "2.0", id: 1, result: { node: host } }) };
    },
  });
  let n = 0;
  return { asked, later: (ms) => { ahead += ms; }, ask: (method = "getMultipleAccounts") => gw.submit("indexer", method, [[`k${n++}`]]) };
}

test("a read that the first node cannot serve is answered by the other one", async () => {
  const r = rig({ ill: (host, method) => host === "a" && method === "getMultipleAccounts" });
  assert.deepEqual(await r.ask(), { result: { node: "b" } });
  assert.deepEqual(r.asked, ["a getMultipleAccounts", "b getMultipleAccounts"]);
});

test("that node is left alone for that method for a while, not for the others, and asked again later", async () => {
  let well = false;
  const r = rig({ ill: (host, method) => !well && host === "a" && method === "getMultipleAccounts" });
  await r.ask();
  r.asked.length = 0;
  await r.ask();
  assert.deepEqual(r.asked, ["b getMultipleAccounts"]); // one call, not two
  await r.ask("getSignaturesForAddress");
  assert.equal(r.asked.at(-1), "a getSignaturesForAddress");
  well = true; r.later(31_000); r.asked.length = 0;
  assert.deepEqual(await r.ask(), { result: { node: "a" } });
});

test("when no node can serve it, the client gets the node's own error, each asked once", async () => {
  const r = rig({ ill: () => true });
  assert.deepEqual(await r.ask(), { error: UNAVAILABLE });
  assert.deepEqual(r.asked, ["a getMultipleAccounts", "b getMultipleAccounts"]);
});

test("with one node only, its error is passed on and it is asked again the next time", async () => {
  const r = rig({ ill: () => true, nodes: ["a"] });
  assert.deepEqual(await r.ask(), { error: UNAVAILABLE });
  assert.deepEqual(await r.ask(), { error: UNAVAILABLE });
  assert.equal(r.asked.length, 2);
});

test("a send is not sent again on that answer", async () => {
  const r = rig({ ill: () => true });
  assert.deepEqual(await r.ask("sendTransaction"), { error: UNAVAILABLE });
  assert.deepEqual(r.asked, ["a sendTransaction"]);
});
