/**
 * The price robots for SOL and the set-up have to agree in every number, or no post ever arrives: the feed's unit and rule are written once (the unit for good). So nothing of theirs is typed here a second time:
 * their settings file is part of the plan, and their own program (clients/sol-robot.mjs, built from its repository at the commit in clients/ROBOT.json) reads it and checks the price set.
 */
import { readFileSync } from "node:fs";
import * as R from "../clients/sol-robot.mjs";
import { need, refuse } from "./words.mjs";

/** the robots' own example, with the addresses still open */
export const EXAMPLE = () => JSON.parse(readFileSync(new URL("../clients/sol-robot.settings.json", import.meta.url), "utf8"));
const open = (v) => v === undefined || /^<.*>$/.test(v), said = (what, f) => { try { return f(); } catch (e) { return refuse("robots-refuse", `the price robots would not run with this set-up (${what}): ${e.message}`); } };
/** the robots' file for this plan: chain, addresses and keys are the plan's; what stands there already has to be the same */
export function fillRobots(file, { genesis, mainnet, pushers, program, set, feed }) {
  const s = structuredClone(file), put = (o, k, v, what) => { need(open(o[k]) || o[k] === v, "robots-refuse", `the robots' settings file has another ${what} (${o[k]}) than this set-up (${v})`); o[k] = v; };
  need(Array.isArray(s.robots) && s.robots.length === pushers.length, "robots-refuse", `the robots' settings file has ${s.robots?.length ?? "no"} robots, roles.pushers has ${pushers.length} keys`); s.robots.forEach((r, i) => put(r, "key", pushers[i], `key ${i + 1}`));
  put(s, "program", program, "price program"); put(s, "set", set, "price set"); put(s, "feed", feed, "feed"); if (!mainnet) { s.cluster = "local"; s.genesisHash = genesis; } put(s, "genesisHash", genesis, "chain"); return s;
}
/** The file as every robot gets it, to the byte: an approval of the robots names its hash. */
export const robotsText = (plan) => `${JSON.stringify(plan.robots, null, 2)}\n`;
/** what the feed has to carry */
export const ruleOf = (robots) => said("their settings", () => { const s = R.parseSettings(robots), p = R.policyOf(s); return { policyHash: p.hashHex, unitExp: s.policy.unitExp }; });
/** Would the robots start on this set, and serve it? `set` as their own reader shows it. Says "yes" or their reason. */
export function takes(robots, set, power) { try { const without = R.checkSet(R.parseSettings(robots), set, power); return without.length ? `no key in the set: ${without.join(", ")}` : "yes"; } catch (e) { return e.message; } }
export const setOf = (data) => R.parseSet(data);
/** the plan's set, before it is on a chain */
export function checkRobots(plan, params, power) {
  const s = said("their settings", () => R.parseSettings(plan.robots)), a = plan.accounts;
  need(s.genesis === plan.genesis && s.program === plan.programs.push_feed.id && s.set === a.set && s.feed === a.feed && s.robots.map((r) => r.key).join() === plan.roles.pushers.join(), "robots-refuse", "the robots' settings file in the plan is for other addresses or keys than the plan");
  const rule = ruleOf(plan.robots); need(rule.policyHash === plan.feed.policyHash && rule.unitExp === plan.feed.unitExp, "robots-refuse", `the feed would get the unit ${plan.feed.unitExp} and the rule ${plan.feed.policyHash}; the robots ask for ${rule.unitExp} and ${rule.policyHash}`);
  const why = takes(plan.robots, { nLive: plan.roles.pushers.length, params, keys: plan.roles.pushers.map((k) => ({ key: { toBase58: () => k }, live: true })) }, power); need(why === "yes", "robots-refuse", `the price robots would not run with this set-up (pushSet): ${why}`);
}
