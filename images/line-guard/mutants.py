#!/usr/bin/env python3
"""One rule taken out of line-guard.mjs each time: a test has to turn red. mutants.py [JOBS] [PART/PARTS or names, a comma between]; exit 1 if one lives."""
import concurrent.futures as cf, os, re, subprocess, sys
D = os.path.dirname(os.path.abspath(__file__)); T = open(f"{D}/line-guard.mjs").read()
M = [
 ("older-slot-is-told", "if (slot < t.slot && !(own > slot)) return;", ""),
 ("taken-back-is-not-heard", "if (slot < t.slot && !(own > slot)) return;", "if (slot < t.slot) return;"),
 ("a-new-line-takes-back-what-it-never-said", "l.out.clear(); l.last.clear();", "l.out.clear();"),
 ("older-than-the-servers-own-look", "if (slot < v.since - NEAR) return;", ""),
 ("just-before-the-look-is-lost", "if (slot < v.since - NEAR) return;", "if (slot < v.since) return;"),
 ("second-state-of-a-slot-lost", "if (slot === t.slot && ((t.all.has(is) && t.from !== l) || (t.closed && l.programs))) return;", "if (slot === t.slot) return;"),
 ("first-state-told-after-the-second", "(t.all.has(is) && t.from !== l) || ", ""),
 ("put-right-again-is-lost", "(t.all.has(is) && t.from !== l)", "t.all.has(is)"),
 ("closed-account-comes-back", " || (t.closed && l.programs)", ""),
 ("closed-for-ever", "(t.closed && l.programs)))", "false)) return; if (t.closed && (slot === t.slot ? l.programs : true))"),
 ("logs-told-twice", "if (!had.to.has(s.c)) {", "if (true) {"),
 ("only-one-server-hears-the-logs", "if (!had.to.has(s.c)) {", "if (!had.to.size) {"),
 ("other-branch-is-not-told", "${r.value.signature} ${r.context.slot} ", "${r.value.signature} "),
 ("program-line-tells-no-logs", "l.programs ? \"\" : name.slice(2)", "name.slice(2)"),
 ("lower-slot-is-told", "if (l.odd || (goes && !y.odd && r.slot <= y.slot)) return;", "if (l.odd) return;"),
 ("higher-only-also-from-the-dead", "const goes = !!y && y.up && y.slot > 0 && l.run < STILL;", "const goes = !!y && y.slot > 0;"),
 ("ahead-is-believed", "l.odd = goes && r.slot > Math.max(y.slot, most) + NEAR && (l.odd || jump > step + NEAR);", "l.odd = false;"),
 ("ahead-only-for-a-moment", "(l.odd || jump > step + NEAR)", "(jump > step + NEAR)"),
 ("silent-is-taken-for-ahead", "|| jump > step + NEAR", "|| jump > NEAR"),
 ("a-leap-before-the-other-speaks-is-believed", "|| jump > step + NEAR", "|| (step > 0 && jump > step + NEAR)"),
 ("on-time-is-taken-for-ahead", "Math.max(y.slot, most) + NEAR", "y.slot + NEAR"),
 ("an-old-leap-hides-the-next", "most = goes && Math.abs(top - y.slot) <= NEAR ? top : Math.max(most, top);", "most = Math.max(most, top);"),
 ("thrown-away-instead-of-waiting", "l.held.push({ slot, go });", ""),
 ("back-from-ahead-is-told-when-alone", "(!goes && !back)", "!goes"),
 ("an-old-state-that-waited-is-told", "(waited || slot <= t.high)", "(slot <= t.high)"),
 ("an-old-state-in-slots-taken-is-told", "(waited || slot <= t.high)", "(waited)"),
 ("true-news-looks-old-after-a-wrong-slot", "if (r.slot < top - NEAR) for", "if (false) for"),
 ("agrees-with-a-silent-line", "most = goes && ", "most = y && "),
 ("far-ahead-is-told", "if (slot > most + NEAR) {", "if (false) {"),
 ("only-a-line-that-is-ahead-waits", "if (slot > most + NEAR) {", "if (l.odd && slot > most + NEAR) {"),
 ("right-again-is-not-heard", "if (slot > most + NEAR) {", "if (l.odd || slot > most + NEAR) {"),
 ("beyond-its-own-slot-is-told-later", "if (x.slot <= r.slot + NEAR) x.go(true);", "x.go(true);"),
 ("an-old-state-from-ahead-is-told", "go(l.odd); });", "go(); });"),
 ("a-new-line-counts-as-the-old-one", "l.said = false; l.held = [];", "l.held = [];"),
 ("waits-for-ever", "if (!was || (!goes && !back)) for", "if (!was) for"),
 ("said-from-ahead-is-told-later", "if (!was || (!goes && !back)) for", "for"),
 ("a-deaf-line-is-waited-for", " || (!l.spoke && now() - l.openedAt > FIRST_MS)", ""),
 ("ahead-holds-the-other-back", "goes && !y.odd && r.slot", "goes && r.slot"),
 ("refused-not-asked-again", "if (wanted(l, q.name)) ask(l, q.method, q.params, q.name);", ""),
 ("wrong-address-asked-again", "if (j.error?.code === -32602) return;", ""),
 ("missing-is-called-well", "well: moves(l) && !l.out.size,", "well: moves(l),"),
 ("page-says-ok-with-one-missing", "ok: lines.some((l) => moves(l) && !l.out.size) ||", "ok: lines.some(moves) ||"),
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
