#!/usr/bin/env python3
"""One rule of gateway.mjs taken out each time: a test of second-node.test.mjs has to turn red. mutants.py [JOBS] [a name]; exit 1 if one lives."""
import concurrent.futures as cf, os, re, shutil, subprocess, sys, tempfile
G = os.path.dirname(os.path.abspath(__file__)); T = open(f"{G}/gateway.mjs").read()
M = [
 ("node-error-is-an-answer", "const nodeError = (c) => ", "const nodeError = (c) => false && "),
 ("old-block-blames", "const NOT_HERE = new Set([-32004, -32016]);", "const NOT_HERE = new Set(); const nodeError0 = nodeError;"),
 ("no-way-back", "q.tried.clear(); q.back = true; }", "q.back = true; }"),
 ("rests-with-nobody-to-take-over", ".trial || ups.some((x) => x !== u && ", ".trial || true || ups.some((x) => x !== u && "),
 ("rests-though-the-others-have-no-budget", " && u.n >= 1 && bucket(u, q.method).n >= 1;", ";"),
 ("lists-rest-after-all", "if (m === PAID_LIST) return;", ""),
 ("resting-node-takes-all-comers", "(u.away.get(keyOf(q)).trial || ", "("),
 ("no-rounds-after-the-last-resort", "(!q.tried.has(x) || isAway(x, keyOf(q)))", "!q.tried.has(x)"),
 ("never-away", "if (++a.n < cfg.awayAfter) return;", "return;"),
 ("no-doubling", "a.ms ? a.ms * 2 : cfg.awayMs", "cfg.awayMs"),
 ("all-try-at-once", "(cfg.now() < a.until || a.trial)", "cfg.now() < a.until"),
 ("blame-without-another", "fine(u, mk); if (q.failed)", "fine(u, mk); if (false)"),
 ("away-counts-as-there", "if (ups.some((x) => !q.tried.has(x) && usable(x, q))) { queue.push(q); pump(); return; }", "if (ups.some((x) => !q.tried.has(x) && could(x, q))) { queue.push(q); pump(); return; }"),
 ("down-counts-as-there", "if (!ups.some((x) => !q.tried.has(x) && usable(x, q))) { later(q); return; }", "if (!ups.some((x) => !q.tried.has(x) && could(x, q))) { later(q); return; }"),
 ("no-rounds", "(q.rounds = (q.rounds ?? 0) + 1) <= 3", "false"),
 ("key-refused-is-an-answer", " || res.status === 401 || res.status === 402 || res.status === 403) {", ") {"),
 ("page-is-an-answer", "(q.failed ??= new Set()).add(u); next(q, u, { error: { code: -32603, message: \"rpc-gateway: upstream sent invalid JSON\" } }); return;", "q.done({ error: { code: -32603, message: \"x\" } }); return;"),
 ("heavy-takes-the-node", "if (HEAVY.has(q.method)) {", "if (false) {"),
 ("silent-no-doubling", "u.quiet + 1 : 1;", "1 : 1;"),
 ("silent-all-try", "if (first) u.downUntil = cfg.now() + cfg.upstreamTimeoutMs + 1000;", ""),
 ("one-wrong-key-for-all", "if (v.error && v.error.code === -32602 && pks.length > 1) {", "if (false) {"),
 ("ws-one-address", "return l.length ? l[wsp.line % l.length] : null;", "return l.length ? l[0] : null;"),
 ("ws-old-slots-are-none", "t0 - Math.max(wsp.saidAt, wsp.openedAt) > 5000", "t0 - Math.max(wsp.confirmedAt, wsp.openedAt) > 5000"),
 ("ws-lie-stands", "wsp.confirmedSlot = 0; }", "}"),
 ("ws-never-opens", "else if (wsp.ws && !wsp.up && t0 - wsp.askedAt > 5000)", "else if (false)"),
 ("silent-for-a-minute", "Math.min(10_000, 5000 * 2", "Math.min(60_000, 5000 * 2"),
 ("silence-blames-the-method", "if (!u.quiet) (q.failed", "(q.failed"),
 ("oldest-order-first", "(a, b) => b.at - a.at", "(a, b) => a.at - b.at"),
 ("newest-first-for-all", "q.label === \"orders\" && q.method === \"sendTransaction\"", "q.method === \"sendTransaction\""),
 ("held-for-a-node-that-is-down", "if (wait && ups.some", "if (ups.some"),
 ("known-transaction-leaves-the-cache", " || /already been processed/.test(v.error?.message)", ""),
 ("not-here-is-not-asked-elsewhere", "if (ups.some((x) => !q.tried.has(x) && usable(x, q))) { queue.push(q); pump(); return; }\n", "if (wait && ups.some((x) => !q.tried.has(x) && usable(x, q))) { queue.push(q); pump(); return; }\n"),
 ("away-for-five-minutes", "\"GW_AWAY_MAX_MS\", 60_000", "\"GW_AWAY_MAX_MS\", 300_000"),
 ("cut-answer-leaves-silent", "if (u.quiet) { u.quiet = 0; u.downUntil = 0; } /* it spoke", "/* it spoke"),
 ("cut-answer-goes-on", 'odd(q, u, "was cut off"); return; }\n        st.upstreamErr++; u.why', '}\n        st.upstreamErr++; u.why'),
]
def one(m):
    n, a, b = m; assert T.count(a) == 1, (n, T.count(a)); s = T.replace(a, b)
    if n == "old-block-blames": s = s.replace("c === -32601 ||", "c === -32601 || c === -32004 ||")
    with tempfile.TemporaryDirectory() as d:
        for f in os.listdir(G):
            if f.endswith((".mjs", ".json")): shutil.copy(f"{G}/{f}", d)
        open(f"{d}/gateway.mjs", "w").write(s); o = subprocess.run(["node", "--test", "--test-reporter=spec", "--test-timeout=60000", "second-node.test.mjs"], cwd=d, capture_output=True, text=True).stdout
    return n, sorted(set(int(x) for x in re.findall(r"^\s*✖ (\d+) ", o, re.M)))
if len(sys.argv) > 2: M = [m for m in M if m[0] == sys.argv[2]]
bad = 0
with cf.ThreadPoolExecutor(int(sys.argv[1]) if len(sys.argv) > 1 else 4) as p:
    for n, red in p.map(one, M): bad += not red; print(f"{'red ' if red else 'LIVES'}\t{n}\t{' '.join(f'test {x};' for x in red)}", flush=True)
print(f"{len(M)} rules taken out, {bad} live"); sys.exit(1 if bad else 0)
