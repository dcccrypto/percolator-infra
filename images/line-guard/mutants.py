#!/usr/bin/env python3
"""One rule taken out of line-guard.mjs each time: a test has to turn red. mutants.py [JOBS] [PART/PARTS or names, a comma between]; exit 1 if one lives."""
import concurrent.futures as cf, os, re, subprocess, sys
D = os.path.dirname(os.path.abspath(__file__)); T = open(f"{D}/line-guard.mjs").read()
M = [
 ("older-slot-is-told", "(slot < t.slot || t.was", "(t.was"),
 ("taken-back-is-not-heard", "else if (t.from !== l.w && (", "else if ((slot < t.slot && t.from === l.w) || t.from !== l.w && ("),
 ("anybody-takes-it-back", "else if (t.from !== l.w && (", "else if (t.from !== l.w && slot === t.slot && ("),
 ("a-new-line-takes-back-what-it-never-said", "from: l.w, closed", "from: l, closed"),
 ("put-right-again-is-lost", "else if (t.from !== l.w && (", "else if (("),
 ("first-state-told-after-the-second", "t.was.get(is) === slot || ", ""),
 ("the-branch-that-was-left-comes-back", "t.was.get(is) === slot || ", "(slot === t.slot && t.was.has(is)) || "),
 ("told-twice", "else if (slot === t.slot && is === t.is) { if (!l.programs) t.from = l.w; return; }", ""),
 ("who-says-the-same-can-not-take-it-back", "{ if (!l.programs) t.from = l.w; return; }", "return;"),
 ("closed-account-comes-back", " || (slot === t.slot && t.closed && l.programs)", ""),
 ("closed-for-ever", "(slot === t.slot && t.closed && l.programs)", "(t.closed && l.programs)"),
 ("older-than-the-servers-own-look", "if (slot < v.since - NEAR) return;", ""),
 ("just-before-the-look-is-lost", "v.since - NEAR", "v.since"),
 ("wrong-for-good", "if (t?.is !== x.is && r.slot >", "if (false && r.slot >"),
 ("the-last-word-too-early", "r.slot > (t?.slot ?? accounts.get(key).since) + NEAR", "r.slot >= (t?.slot ?? accounts.get(key).since)"),
 ("the-last-word-again-and-again", "if (t?.is !== x.is && r.slot", "if (r.slot"),
 ("the-last-word-of-a-line-that-was-silent", "if (l.slot && r.slot > l.slot + NEAR) l.words.clear();", ""),
 ("said-before-its-first-slot-is-lost", "if (l.slot && r.slot > l.slot + NEAR)", "if (r.slot > l.slot + NEAR)"),
 ("the-last-word-of-the-line-before", " l.words.clear(); w.terminate", " w.terminate"),
 ("the-line-of-all-programs-has-the-last-word", "if (!l.programs) l.words.set(key, { is, r });", "l.words.set(key, { is, r });"),
 ("the-last-word-on-an-account-that-was-given-back", " for (const l of lines) l.words.delete(s.key);", ""),
 ("a-slot-of-the-line-before-counts", "l.slot = l.slotAt = 0;", "l.slotAt = 0;"),
 ("well-because-it-was", "l.slot = l.slotAt = 0;", "l.slot = 0;"),
 ("the-same-slot-on-a-new-line-is-life", "if (r.slot !== l.past) {", "{"),
 ("lower-slot-is-told", "(y.slot > x.slot ? y : x)", "l"),
 ("slot-never-goes-down", "if (best.slot !== said) {", "if (best.slot > said) {"),
 ("a-slot-told-twice", "if (best.slot !== said) {", "{"),
 ("logs-told-twice", "if (!had.to.has(s.c)) {", "if (true) {"),
 ("only-one-server-hears-the-logs", "if (!had.to.has(s.c)) {", "if (!had.to.size) {"),
 ("other-branch-is-not-told", "${r.value.signature} ${r.context.slot} ", "${r.value.signature} "),
 ("program-line-tells-no-logs", "l.programs ? \"\" : name.slice(2)", "name.slice(2)"),
 ("a-deaf-line-is-waited-for", " || (!l.spoke && now() - l.openedAt > FIRST_MS)", ""),
 ("refused-not-asked-again", "if (wanted(l, q.name)) ask(l, q.method, q.params, q.name);", ""),
 ("wrong-address-asked-again", "if (j.error?.code === -32602) return;", ""),
 ("missing-is-called-well", "well = (l) => moves(l) && !l.out.size", "well = moves"),
 ("page-says-ok-with-one-missing", "ok: lines.some(well)", "ok: lines.some(moves)"),
 ("asked-for-twice", "if (l.subs.has(name) || [...l.asked.values()].some((q) => q.name === name)) return; const id", "const id"),
 ("asked-for-each-client", "if (v) { v.add(s); return; } all.set(", "if (v) v.add(s); all.set("),
 ("never-given-back", "for (const l of lines) if (!l.programs) drop(l, `${k}:${s.key}`);", ""),
 ("not-wanted-any-more-stays", "if (!wanted(l, q.name)) drop(l, q.name);", ""),
 ("a-client-gone-stays", "c.subs.forEach(none);", ""),
 ("dead-line-stays", "now() - Math.max(l.heardAt, l.openedAt) > DEAD_MS || ", ""),
 ("standing-slot-is-news", "if (r.slot === l.slot) return;", "l.heardAt = now(); if (r.slot === l.slot) return;"),
 ("line-not-made-again", "setTimeout(() => open(l), l.wait);", ""),
 ("key-is-logged", "log(`line ${l.name}: ${why};", "log(`line ${l.name} ${l.url}: ${why};"),
 ("any-encoding", "|| (kind[1] === \"account\" && x.params[1]?.encoding !== \"base64\")", ""),
 ("guest-never-goes-home", "if (cfg.home) setInterval(", "if (false) setInterval("),
 ("own-server-is-let-go-too", "const guests = [...clients].filter((c) => c.guest); if", "const guests = [...clients]; if"),
 ("home-not-looked-at", "if (!h?.ok) { homeAt = 0; return; }", ""),
 ("home-well-for-a-moment", "t - homeAt < HOME_MS || ", ""),
 ("not-in-turn", "Math.floor(t / TURN_MS) % cfg.turn[1] !== cfg.turn[0]", "false"),
 ("no-pause-between-turns", " || t % TURN_MS > TURN_MS / 2", ""),
 ("in-the-middle-of-fills", "if (t - c.busyAt > CALM_MS || t - homeAt > ANYWAY_MS)", "if (true)"),
 ("fill-is-not-seen", "if (method === \"logsNotification\") s.c.busyAt = now();", ""),
 ("new-account-is-not-seen", "c.busyAt = now(); const s = {", "const s = {"),
 ("never-home-when-fills-go-on", " || t - homeAt > ANYWAY_MS)", ")"),
 ("hangs-for-ever", "if (x === was) process.kill", "if (false) process.kill"),
 ("ended-while-it-works", "setInterval(() => Atomics.add(beat, 0, 1), 500);", ""),
]
def one(m):
    name, a, b = m; assert not name or T.count(a) == 1, (name, T.count(a)); f = f"{D}/.mut-{name}.mjs"; open(f, "w").write(T.replace(a, b))
    try: out = subprocess.run(["node", "--test", "--test-reporter=spec", "--test-timeout=60000", f"{D}/line-guard.test.mjs"], env={**os.environ, "GUARD": f}, capture_output=True, text=True, timeout=150).stdout
    except subprocess.TimeoutExpired: out = "  ✖ timeout"
    finally: os.remove(f)
    red = [x for x in re.findall(r"^\s+✖ (.*?)(?: \(|$)", out, re.M)]; return name, red[:1]
if len(sys.argv) > 2: k, _, n = sys.argv[2].partition("/"); M = M[int(k)::int(n)] if n else [m for m in M if m[0] in k.split(",")]
# with nothing taken out all is green: else a red says nothing
if one(("", "nothing at all", ""))[1]: sys.exit("the tests are red with every rule in place")
bad = 0
with cf.ThreadPoolExecutor(int(sys.argv[1]) if len(sys.argv) > 1 else 3) as p:
    for name, red in p.map(one, M): bad += not red; print(f"{'red ' if red else 'LIVES'}\t{name}\t{red[0][:110] if red else ''}", flush=True)
print(f"{len(M)} rules taken out, {bad} live"); sys.exit(1 if bad else 0)
