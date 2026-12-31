// A chain with a paid node that can leave accounts out of its lists, a free node that does not, and reads by address. For the tests only.
import { matches, shapeOf } from "./gpa-complete.mjs";
export const PROG = "Prog1111111111111111111111111111111111111111", OTHER = "Other111111111111111111111111111111111111111";
export const name = (i) => `Acc${String(i).padStart(5, "0")}`;
export function chain() {
  const c = { slot: 1000, accs: new Map(), hide: new Set(), hideFree: new Set(), lag: { paid: 0, free: 0, single: 0 }, down: { paid: false, free: false, single: false }, past: new Map(), calls: { paid: 0, free: 0, single: 0, singleKeys: 0 }, on: {}, log: [], singleMin: [], ignoreMin: false };
  c.put = (k, bytes, more = {}) => { c.accs.set(k, { lamports: 1000, data: [Buffer.from(bytes).toString("base64"), "base64"], owner: PROG, executable: false, rentEpoch: 0, space: bytes.length, ...more }); return c; };
  c.keep = () => c.past.set(c.slot, new Map(c.accs));       // a state to come back to for a node that lags
  c.tick = (n = 1) => { c.keep(); c.slot += n; };
  const at = (lag) => (lag ? c.past.get(c.slot - lag) ?? c.accs : c.accs), old = { code: -32016, message: "Minimum context slot has not been reached" };
  const list = (node, hide) => (params) => {
    c.calls[node]++; c.log.push(node); c.on[node]?.(c.calls[node]); if (c.down[node]) return { error: { code: -32603, message: `${node} down` } };
    const slot = c.slot - c.lag[node], [p, o] = params, s = shapeOf([p, { ...o, encoding: "base64" }]); if (o.minContextSlot > slot) return { error: old };
    const value = [...at(c.lag[node])].filter(([k, a]) => a.owner === p && !hide.has(k) && (s?.tests ?? []).length >= 0 && matches(Buffer.from(a.data[0], "base64"), s?.tests ?? []))
      .map(([pubkey, a]) => ({ pubkey, account: { ...a, data: [o.dataSlice ? Buffer.from(a.data[0], "base64").subarray(o.dataSlice.offset, o.dataSlice.offset + o.dataSlice.length).toString("base64") : a.data[0], o.encoding ?? "base58"] } }));
    return { result: o.withContext ? { context: { slot, apiVersion: "x" }, value } : value };
  };
  c.paid = list("paid", c.hide); c.free = list("free", c.hideFree);
  c.single = ([keys, o]) => {
    c.calls.single++; c.calls.singleKeys += keys.length; c.log.push("single"); c.on.single?.(c.calls.single); if (keys.length > 100) return { error: { code: -32602, message: "Too many inputs provided; max 100" } }; if (c.down.single) return { error: { code: -32603, message: "single down" } };
    const slot = c.slot - c.lag.single; c.singleMin.push(o?.minContextSlot); if (!c.ignoreMin && o?.minContextSlot > slot) return { error: old };
    return { result: { context: { slot, apiVersion: "x" }, value: keys.map((k) => at(c.lag.single).get(k) ?? null) } };
  };
  return c;
}
