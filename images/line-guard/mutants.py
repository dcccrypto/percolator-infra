#!/usr/bin/env python3
"""One rule taken out of line-guard.mjs each time: a test has to turn red. mutants.py [JOBS] [PART/PARTS or a name]; exit 1 if one lives."""
import concurrent.futures as cf, os, re, subprocess, sys
D = os.path.dirname(os.path.abspath(__file__)); T = open(f"{D}/line-guard.mjs").read()
M = [
 ("refused-is-taken", "if (q.whole && lines.some(", "if (false && lines.some("),
 ("wrong-address-ends-the-line", "if (j.error?.code === -32602) return; l.refused++;", "l.refused++;"),
 ("later-refusal-ends-the-line", "if (q.whole && lines.some(", "if (lines.some("),
 ("ended-with-no-other-line", "if (q.whole && lines.some((x) => x !== l && x.wellSince)) {", "if (q.whole) {"),
 ("asked-again-as-a-later-one", "ask(l, q.method, q.params, q.name, q.whole); }, 1000)", "ask(l, q.method, q.params, q.name); }, 1000)"),
 ("slot-not-asked-again", "q.name === \"slot\" || ", ""),
 ("never-asked-again", "if (!over && (l.programs || ", "if (false && (l.programs || "),
 ("open-is-well", "l.up && l.whole && now() - l.slotAt < STALE_MS", "l.up"),
 ("silent-is-well", "l.up && l.whole && now() - l.slotAt < STALE_MS", "l.up && l.whole"),
 ("standing-slot-is-well", "if (r.slot > l.slot || now() - l.slotAt > DEAD_MS)", "if (true)"),
 ("no-grace", "now() - illAt < GRACE_MS", "false"),
 ("back-at-once", "now() - x.wellSince > BACK_MS", "true"),
 ("never-back", "now() - x.wellSince > BACK_MS", "false"),
 ("accounts-not-caught-up", "for (const [key, r] of l.kept) if", "for (const [key, r] of []) if"),
 ("logs-not-caught-up", "for (const s of l.said) if", "for (const s of []) if"),
 ("logs-told-twice", "&& !toldLogs.has(s.r.value.signature)", ""),
 ("older-state-told-again", "accounts.has(key) && untold(key, r)", "accounts.has(key)"),
 ("second-change-in-a-slot-lost", "|| (r.context.slot === t.context.slot && ", "|| (false && "),
 ("same-state-of-a-slot-told-again", "(r.value.data[0] !== t.value.data[0] || r.value.lamports !== t.value.lamports)", "true"),
 ("held-back-by-slot", "const v = accounts.get(key); if (!v) return; told.set", "const v = accounts.get(key); if (!v || r.context.slot < told.get(key)?.context.slot) return; told.set"),
 ("both-lines-told", "const name = l.ids.get(j.params?.subscription), r = j.params?.result; if (!name || !r) return; const used = lines[at] === l;", "const name = l.ids.get(j.params?.subscription), r = j.params?.result; if (!name || !r) return; const used = true;"),
 ("asked-for-each-client", "if (v) { v.add(s); return; } all.set(key, new Set([s]));", "if (v) v.add(s); else all.set(key, new Set([s]));"),
 ("never-given-back", "for (const l of lines) if (!l.programs) drop(l, `${k}:${s.key}`);", ""),
 ("a-client-gone-stays", "c.subs.forEach(none);", ""),
 ("key-is-logged", "log(`line ${l.name}: ${why};", "log(`line ${l.name} ${l.url}: ${why};"),
 ("any-encoding", "|| (kind[1] === \"account\" && x.params[1]?.encoding !== \"base64\")", ""),
 ("clients-are-cut", "illAt = 0; changes++; caughtUp();", "illAt = 0; changes++; caughtUp(); for (const c of clients) c.w.terminate();"),
 ("line-not-made-again", "setTimeout(() => open(l), l.wait);", ""),
]
def one(m):
    name, a, b = m; assert T.count(a) == 1, (name, T.count(a)); f = f"{D}/.mut-{name}.mjs"; open(f, "w").write(T.replace(a, b))
    try: out = subprocess.run(["node", "--test", "--test-reporter=spec", "--test-timeout=25000", f"{D}/line-guard.test.mjs"], env={**os.environ, "GUARD": f}, capture_output=True, text=True, timeout=60).stdout
    except subprocess.TimeoutExpired: out = "  ✖ timeout"
    finally: os.remove(f)
    red = [x for x in re.findall(r"^\s+✖ (.*?)(?: \(|$)", out, re.M)]; return name, red[:1]
if len(sys.argv) > 2: k, _, n = sys.argv[2].partition("/"); M = M[int(k)::int(n)] if n else [m for m in M if m[0] == k]
bad = 0
with cf.ThreadPoolExecutor(int(sys.argv[1]) if len(sys.argv) > 1 else 3) as p:
    for name, red in p.map(one, M): bad += not red; print(f"{'red ' if red else 'LIVES'}\t{name}\t{red[0][:110] if red else ''}", flush=True)
print(f"{len(M)} rules taken out, {bad} live"); sys.exit(1 if bad else 0)
