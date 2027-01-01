"""seed-indexer.py against a stand-in for litestream: a "copy" is a folder that holds one database."""
import importlib.util, json, os, pathlib, shutil, sqlite3, sys, tempfile, unittest
from unittest import mock

HERE = pathlib.Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("seed_indexer", HERE / "seed-indexer.py")
seed = importlib.util.module_from_spec(spec)
spec.loader.exec_module(seed)

FAKE = r'''
import pathlib, sqlite3, sys
a = sys.argv[1:]
def put(src, dst):
    s = sqlite3.connect(src); s.execute("VACUUM INTO ?", (str(dst),)); s.close()
if a[0] == "version":
    print("0.5.21")
elif a[0] == "restore":
    there = pathlib.Path(a[-1]) / "db"
    if there.exists(): put(there, a[a.index("-o") + 1])
elif a[0] == "replicate":
    pathlib.Path(a[-1]).mkdir(parents=True); put(a[-2], pathlib.Path(a[-1]) / "db")
'''
NEW = "lean-0123abcd.sqlite"


def database(path, trades, candles, first, meta=None):
    path.parent.mkdir(parents=True, exist_ok=True)
    db = sqlite3.connect(path)
    db.executescript("""CREATE TABLE trades (tx_signature TEXT, leg_index INTEGER, slab_address TEXT, trader TEXT, side TEXT, size TEXT, price REAL, is_liquidation INTEGER, PRIMARY KEY (tx_signature, leg_index, slab_address));
        CREATE TABLE candles_1m (market TEXT, t INTEGER, c INTEGER, PRIMARY KEY (market, t));
        CREATE TABLE market_state (market TEXT PRIMARY KEY, state TEXT);
        CREATE TABLE meta (k TEXT PRIMARY KEY, v TEXT);""")
    db.executemany("INSERT INTO trades VALUES (?, 0, 'M', ?, 'long', '1', 1.0, 0)", trades)
    db.executemany("INSERT INTO candles_1m VALUES ('M', ?, ?)", candles)
    db.execute("INSERT INTO market_state VALUES ('M', ?)", (json.dumps({"firstMs": first, "mark": "new" if first > 100 else "old"}),))
    db.executemany("INSERT INTO meta VALUES (?, ?)", {"genesis": "g", "dex": "d", "core": "rewrite", "backfilled": "x", "decoder": "1", **(meta or {})}.items())
    db.commit()
    db.close()


class Seed(unittest.TestCase):
    def setUp(self):
        self.tmp = pathlib.Path(tempfile.mkdtemp())
        self.root, self.bucket = self.tmp / "checkout", self.tmp / "bucket"
        (self.root / "aws/devnet").mkdir(parents=True)
        (self.root / "aws/devnet/devnet.tfvars").write_text('run = true\n')
        (self.tmp / "ls.py").write_text(FAKE)
        env = mock.patch.dict(os.environ, {"SEED_LITESTREAM": f"{sys.executable} {self.tmp}/ls.py", "SEED_REPLICA": str(self.bucket)})
        env.start()
        self.addCleanup(env.stop)
        database(self.bucket / "lean-rewrite.sqlite/db", [("a", "w"), ("b", "seat")], [(1, 10), (2, 20), (5, 50), (7, 70)], 100)
        self.filled = self.tmp / "filled.sqlite"

    def run_seed(self, name=NEW):
        said = []
        with mock.patch.object(seed.step, "say", said.append):
            return seed.main([name, str(self.filled)], root=self.root), "\n".join(said)

    def rows(self, sql):
        db = sqlite3.connect(self.bucket / NEW / "db")
        try:
            return db.execute(sql).fetchall()
        finally:
            db.close()

    def test_the_new_copy_has_its_own_trades_and_the_old_prices(self):
        database(self.filled, [("a", "w"), ("b", "w2"), ("c", "w")], [(5, 55), (6, 60)], 200)
        before = (self.bucket / "lean-rewrite.sqlite/db").read_bytes(), self.filled.read_bytes()
        code, out = self.run_seed()
        self.assertEqual(code, 0, out)
        self.assertEqual(self.rows("SELECT tx_signature, trader FROM trades ORDER BY 1"), [("a", "w"), ("b", "w2"), ("c", "w")])
        self.assertEqual(self.rows("SELECT t, c FROM candles_1m ORDER BY t"), [(1, 10), (2, 20), (5, 55), (6, 60)])
        self.assertEqual(json.loads(self.rows("SELECT state FROM market_state")[0][0]), {"firstMs": 200, "mark": "new"}, "since when this file has watched")
        self.assertEqual(before, ((self.bucket / "lean-rewrite.sqlite/db").read_bytes(), self.filled.read_bytes()), "something that is only read changed")
        self.assertIn("1 read differently", out)

    def refused(self, words, name=NEW):
        code, out = self.run_seed(name)
        self.assertEqual(code, 2, out)
        self.assertIn(words, out)

    def test_a_lacking_trade_is_refused(self):
        database(self.filled, [("a", "w")], [], 200)
        self.refused("lacks 1 trade")
        self.assertFalse((self.bucket / NEW).exists())

    def test_a_file_that_is_not_read_full_is_refused(self):
        database(self.filled, [("a", "w"), ("b", "w")], [], 200, {"backfilled": None})
        self.refused("not read the history")

    def test_a_file_of_an_older_indexer_is_refused(self):
        database(self.filled, [("a", "w"), ("b", "w")], [], 200, {"decoder": None})
        self.refused("no decoder mark")

    def test_another_stack_is_refused(self):
        database(self.filled, [("a", "w"), ("b", "w")], [], 200, {"dex": "other"})
        self.refused("another stack")

    def test_a_copy_is_never_written_over(self):
        database(self.filled, [("a", "w"), ("b", "w")], [], 200)
        self.assertEqual(self.run_seed()[0], 0)
        self.refused("already holds a copy")
        self.refused("It is WHOLE: 2 trades")  # an earlier run was cut off after the upload
        self.refused("never the current one", "lean-rewrite.sqlite")
        (self.root / "aws/devnet/devnet.tfvars").write_text(f'indexer_copy = "{NEW}"\n')
        self.refused("never the current one")

    def test_a_copy_that_the_main_task_has_run_on(self):
        """sent, indexer-new, then the way back: the name is not used up, and nothing is seeded again"""
        database(self.filled, [("a", "w"), ("b", "w")], [], 200)
        self.assertEqual(self.run_seed()[0], 0)
        db = sqlite3.connect(self.bucket / NEW / "db")
        db.execute("INSERT INTO trades VALUES ('later', 0, 'M', 'w', 'long', '1', 1.0, 0)")
        db.commit()
        self.refused("It is NOT WHOLE")  # no step of this checkout brought it there
        (self.root / "aws/devnet/.ecs-journal.jsonl").write_text("".join(json.dumps({"step": s, "before": "x"}) + "\n" for s in (["look"], ["indexer-new", "sha256:1", NEW])))
        self.refused("The main task HAS RUN on it")
        self.refused(f"indexer-new {NEW} goes on with it")
        self.refused("its prices end at 01 Jan 00:00Z")  # who goes on with it is told from when on the charts have a gap
        prices = db.execute("SELECT * FROM candles_1m").fetchall()
        db.execute("DELETE FROM candles_1m WHERE t > 1")  # prices are only ever added: fewer than were sent is another file
        db.commit()
        self.refused("It is NOT WHOLE")
        db.executemany("INSERT OR IGNORE INTO candles_1m VALUES (?, ?, ?)", prices)
        db.commit()
        self.refused("The main task HAS RUN on it")
        db.execute("DELETE FROM trades WHERE tx_signature IN ('later', 'a')")
        db.commit()
        db.close()
        self.refused("It is NOT WHOLE")

    def test_a_name_that_holds_half_a_copy_is_told(self):
        database(self.filled, [("a", "w"), ("b", "w")], [], 200)
        self.assertEqual(self.run_seed()[0], 0)
        f = self.bucket / NEW / "db"
        whole = f.read_bytes()
        db = sqlite3.connect(f)
        db.execute("DELETE FROM meta WHERE k = 'backfilled'")
        db.commit()
        db.close()
        self.refused("It is NOT WHOLE")
        f.write_bytes(whole[:len(whole) // 2])
        self.refused("can not be read back")

    def test_a_run_that_does_not_find_the_copy_whole_takes_the_word_back(self):
        """indexer-new goes by the record: what the last run said of the copy is what stands in it, good or not"""
        database(self.filled, [("a", "w"), ("b", "w")], [], 200)
        whole = lambda: json.loads((self.root / f"aws/devnet/.step-seed-{NEW}.json").read_text())["whole"]
        self.assertEqual((self.run_seed()[0], whole()), (0, True))
        f = self.bucket / NEW / "db"
        sound = f.read_bytes()
        f.write_bytes(sound[:len(sound) // 2])
        self.refused("can not be read back")
        self.assertIs(whole(), False)
        f.write_bytes(sound)
        self.refused("It is WHOLE")
        self.assertIs(whole(), True)
        db = sqlite3.connect(f)
        db.execute("INSERT INTO trades VALUES ('later', 0, 'M', 'w', 'long', '1', 1.0, 0)")
        db.commit()
        db.close()
        self.refused("It is NOT WHOLE")
        self.assertIs(whole(), False)
        (self.root / "aws/devnet/.ecs-journal.jsonl").write_text(json.dumps({"step": ["indexer-new", "sha256:1", NEW], "before": "x"}) + "\n")
        self.refused("The main task HAS RUN on it")
        self.assertIs(whole(), True)

    def test_a_copy_that_came_back_different_is_never_called_whole(self):
        """the first run refused what it got back: the next one may not send anybody on with it"""
        database(self.filled, [("a", "w"), ("b", "w"), ("c", "w")], [], 200)
        f = self.tmp / "ls.py"
        f.write_text(FAKE + "    s = sqlite3.connect(pathlib.Path(a[-1]) / 'db'); s.execute(\"DELETE FROM trades WHERE tx_signature IN ('b','c')\"); s.commit()\n")
        self.refused("do not run the step")
        f.write_text(FAKE)
        for _ in range(2):
            self.refused("It stays refused")
            self.assertNotIn("WHOLE", self.run_seed()[1])
        shutil.rmtree(self.bucket / NEW)  # also when somebody empties the name
        self.refused("It stays refused")
        self.assertFalse((self.bucket / NEW).exists())
        self.assertEqual(self.run_seed("lean-4567abcd.sqlite")[0], 0, "another name is free")

    def test_a_copy_that_this_script_did_not_send_is_never_called_whole(self):
        database(self.filled, [("a", "w"), ("b", "w")], [], 200)
        for meta in ({"dex": "other", "genesis": "other"}, {}):
            shutil.rmtree(self.bucket / NEW, ignore_errors=True)
            database(self.bucket / NEW / "db", [("a", "w"), ("b", "w")], [], 200, meta)
            self.refused("It is NOT WHOLE")

    def test_an_upload_of_which_nothing_comes_back_stays_refused(self):
        database(self.filled, [("a", "w"), ("b", "w")], [], 200)
        f = self.tmp / "ls.py"
        f.write_text(FAKE.replace("put(a[-2], pathlib.Path(a[-1]) / 'db')".replace("'", '"'), "pass"))
        self.refused("nothing can be restored")
        f.write_text(FAKE)
        self.refused("It stays refused")

    def test_a_copy_cut_off_before_it_was_read_back(self):
        """the upload was whole, the run was cut before its last look: the next run finds it whole"""
        database(self.filled, [("a", "w"), ("b", "w")], [], 200)
        f = self.tmp / "ls.py"
        f.write_text(FAKE.replace('elif a[0] == "restore":\n', 'elif a[0] == "restore":\n    if "back" in a[a.index("-o") + 1]: sys.exit(1)\n'))
        self.refused("litestream restore")
        record = self.root / f"aws/devnet/.step-seed-{NEW}.json"
        self.assertIs(json.loads(record.read_text())["whole"], False)
        f.write_text(FAKE)
        self.refused("It is WHOLE: 2 trades")
        self.assertIs(json.loads(record.read_text())["whole"], True)


if __name__ == "__main__":
    unittest.main()
