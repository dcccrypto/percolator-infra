/** The set-up and the price robots agree in every number, by the robots' own program; and the spread that stays for ever rests on a measurement. No chain. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { Keypair } from "@solana/web3.js";
import * as R from "../clients/sol-robot.mjs";
import { FRESH, PROGRAMS, checkPlan, makePlan } from "../lib/plan.mjs";
import { EXAMPLE, robotsText } from "../lib/robots.mjs";

const at = (f) => new URL(`../${f}`, import.meta.url), json = (f) => JSON.parse(readFileSync(at(f))), k = () => Keypair.generate().publicKey.toBase58(), of = (names) => Object.fromEntries(names.map((n) => [n, k()]));
/** the example of this repository, with what a person fills in */
const settings = (edit = () => {}) => { const s = { ...json("settings.mainnet.example.json"), setupKey: k() }, voters = [k(), k(), k()]; for (const n of ["upgrade", "admin", "guardian"]) Object.assign(s.roles[n], { multisig: k(), voters }); s.roles.pausers = [k(), k()]; s.roles.pushers = [k(), k(), k()]; s.priceLag = { seconds: 2, hours: 48, day: "2026-12-30", how: "invented for a test, measured by nobody" }; edit(s); return s; };
const plan = (edit, robots) => makePlan(settings(edit), of(FRESH), of(PROGRAMS), json("programs.json").programs, robots), code = (want, f, text = /./) => assert.throws(f, (e) => { assert.equal(e.code, want, `${e.code}: ${e.message}`); assert.match(e.message, text); return true; });

test("the robots' code is what was built from their repository, to the byte", () => {
  const files = json("clients/ROBOT.json").files; assert.equal(Object.keys(files).length, 4); for (const [n, h] of Object.entries(files)) assert.equal(createHash("sha256").update(readFileSync(at(`${/main|kit/.test(n) ? "rehearse" : "clients"}/${n}`))).digest("hex"), h, n);
});
test("our example of the settings is one that the robots run with, and what they need comes from their own file", () => {
  const p = plan(), s = R.parseSettings(JSON.parse(robotsText(p))); assert.equal(s.cluster, "mainnet-beta"); assert.deepEqual(s.robots.map((r) => r.key), p.roles.pushers); assert.equal(s.feed, p.accounts.feed); assert.equal(p.feed.unitExp, -6); assert.equal(p.feed.policyHash, R.policyOf(s).hashHex);
  const other = EXAMPLE(); other.policy.moveBps = 6; assert.notEqual(plan(() => {}, other).feed.policyHash, p.feed.policyHash);
});
test("a price set that the robots would not run on is refused, with their own words", () => {
  for (const [edit, text] of [[(s) => { s.pushSet.confCapBps = 50; }, /confCapBps/], [(s) => { s.pushSet.bandBps = 50; }, /bandBps/], [(s) => { s.pushSet.maxAgeSlots = 100; }, /maxAgeSlots/], [(s) => { s.pushSet.maxAgeSecs = 20; }, /maxAgeSecs/]]) code("robots-refuse", () => plan(edit), text);
  code("robots-refuse", () => plan((s) => { s.genesis = "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG"; }), /genesisHash/); // devnet: this robot does not run there
});
test("unit and rule are not typed: not in the settings, and a plan with others is refused", () => {
  code("bad-settings", () => plan((s) => { s.feed.unitExp = -6; })); code("bad-settings", () => plan((s) => { s.feed.policyHash = "ab".repeat(32); }));
  for (const edit of [(p) => { p.feed.unitExp = 0; }, (p) => { p.feed.policyHash = "ab".repeat(32); }, (p) => { p.robots.policy.moveBps = 7; }, (p) => { p.robots.robots[0].key = k(); }, (p) => { p.robots.feed = k(); }, (p) => { p.robots.set = p.accounts.feed; }, (p) => { p.robots.policy.unitExp = -8; }, (p) => { delete p.robots.fee; }]) { const p = plan(); checkPlan(p); edit(p); code("robots-refuse", () => checkPlan(p)); }
  const p = plan(); delete p.robots; code("bad-settings", () => checkPlan(p));
});
test("a robots' file for another set-up is refused", () => {
  const f = (edit) => { const x = EXAMPLE(); edit(x); return x; }; for (const x of [f((x) => { x.robots[1].key = k(); }), f((x) => { x.program = k(); }), f((x) => { x.feed = k(); }), f((x) => { x.robots.pop(); }), f((x) => { x.policy.unitExp = 0; }), f((x) => { x.genesisHash = k(); }), f((x) => { x.policy.maxSpreadBps = 101; }), f((x) => { x.new = 1; })]) code("robots-refuse", () => plan(() => {}, x));
});
test("the spread stays for ever: no pool without the measured lateness of the price, and above 4 s it is 2 %", () => {
  for (const edit of [(s) => { delete s.priceLag; }, (s) => { s.priceLag = json("settings.mainnet.example.json").priceLag; }, (s) => { s.priceLag.hours = 2; }, (s) => { s.priceLag.how = "measured"; }, (s) => { s.priceLag.seconds = 0; }, (s) => { s.priceLag.seconds = "2"; }, (s) => { s.priceLag.day = "soon"; }]) code("no-measurement", () => plan(edit));
  code("spread-too-small", () => plan((s) => { s.priceLag.seconds = 4.1; })); code("spread-too-small", () => plan((s) => { s.priceLag.seconds = 9; s.spreadBps = 199; })); code("price-too-late", () => plan((s) => { s.priceLag.seconds = 11; s.spreadBps = 300; }));
  plan((s) => { s.priceLag.seconds = 4; }); plan((s) => { s.priceLag.seconds = 9; s.spreadBps = 200; });
});
