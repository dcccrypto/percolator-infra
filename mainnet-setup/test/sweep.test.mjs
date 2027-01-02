/** No row of the read-back stays right whatever happens, and ROWS.md says what makes each one red. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { sweep, text } from "./sweep.mjs";

test("every byte of a finished set-up changed, one at a time: every row turns red by something, and ROWS.md names it", () => {
  const found = sweep(), now = text(found); let was = ""; try { was = readFileSync(new URL("ROWS.md", import.meta.url), "utf8"); } catch { /* not made yet */ }
  if (now !== was) console.log(`ROWS.md is not this:\n<<<<\n${now}\n>>>>`);
  for (const day of ["first", "later"]) assert.deepEqual([...found.rows].filter(([, v]) => Object.keys(v[day]).length === 0).map(([k]) => k), [], `rows that nothing makes red (${day})`);
  assert.ok(!now.includes("| ? |"), "bytes that no row reads and nobody has explained"); assert.ok(now === was, "ROWS.md is old: node test/sweep.mjs");
});
