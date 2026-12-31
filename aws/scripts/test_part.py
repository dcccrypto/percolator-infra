#!/usr/bin/env python3
"""test_part.py MODULE N/OF: every OF-th test of a module, beginning with the N-th, so that check.yml can run a long one side by side"""
import importlib, pathlib, sys, unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
module = importlib.import_module(sys.argv[1])
n, of = map(int, sys.argv[2].split("/"))
assert 1 <= n <= of


def tests(suite):
    for t in suite:
        yield from tests(t) if isinstance(t, unittest.TestSuite) else [t]


found = sorted((t for t in tests(unittest.defaultTestLoader.loadTestsFromModule(module)) if type(t).__module__ == module.__name__), key=lambda t: t.id())
mine = found[n - 1::of]
print(f"{len(mine)} of {len(found)} tests of {sys.argv[1]}", flush=True)
assert mine, "no test in this part"
sys.exit(not unittest.TextTestRunner(verbosity=2).run(unittest.TestSuite(mine)).wasSuccessful())
