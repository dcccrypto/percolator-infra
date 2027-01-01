#!/usr/bin/env python3
"""test_part.py MODULE N/OF: every OF-th test of a module, beginning with the N-th, four at a time, each in a process of its own (check.yml: long ones side by side)"""
import concurrent.futures, pathlib, subprocess, sys, time, unittest

here = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(here))
module, (n, of) = sys.argv[1], map(int, sys.argv[2].split("/"))
assert 1 <= n <= of


def tests(suite):
    for t in suite:
        yield from tests(t) if isinstance(t, unittest.TestSuite) else [t]


found = sorted(t.id() for t in tests(unittest.defaultTestLoader.loadTestsFromName(module)) if type(t).__module__ == module)
mine = found[n - 1::of]
print(f"{len(mine)} of {len(found)} tests of {module}", flush=True)
assert mine, "no test in this part"


def one(name):
    began = time.time()
    r = subprocess.run([sys.executable, "-m", "unittest", name], cwd=here, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    good = r.returncode == 0 and "Ran 1 test" in r.stdout and "skipped" not in r.stdout
    return name, good, time.time() - began, r.stdout


bad = 0
with concurrent.futures.ThreadPoolExecutor(4) as pool:
    for name, good, took, text in pool.map(one, mine):
        bad += not good
        print(f"{'ok ' if good else 'BAD'} {name} {took:.0f} s" + ("".join("\n" + x for x in text.splitlines() if x.startswith("== ")) if good else "\n" + text), flush=True)
sys.exit(bad > 0)
