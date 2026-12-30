#!/usr/bin/env node
// Before anything is uploaded: check-keys.mjs DIR [variables.tf] [manifest]. Refuses a key of the Mac, an admin, funder or upgrade key, and one
// key used twice, for every *-keypair file in DIR. Prints addresses only. (The plan and the container check the same again.)
// A price seat that takes over a Mac price seat: SEAT_TAKES_OVER="<address> ..." lets that key pass, for seat files only, and only if movable_pubkeys has it.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { adminKeys, pubkeyOf, refusal } from "../../images/devnet-one/stack.mjs";

const here = (p) => new URL(p, import.meta.url).pathname;
const [dir, vars = here("../devnet/variables.tf"), manifest = here("../../hosts/manifest/devnet2/stack-manifest.public.json")] = process.argv.slice(2);
if (!dir) { console.error("usage: check-keys.mjs DIR"); process.exit(2); }
const list = /variable "mac_pubkeys"[\s\S]*?default = \[([\s\S]*?)\]/.exec(readFileSync(vars, "utf8"));
const addresses = (block) => [...(block?.[1] ?? "").matchAll(/"([1-9A-HJ-NP-Za-km-z]{32,44})"/g)].map((m) => m[1]);
const deny = new Set(addresses(list));
if (!deny.size) { console.error(`no mac_pubkeys found in ${vars}`); process.exit(2); }
// the price set's admin and guardian never go up either
const others = addresses(/^watch_pubkeys[ \t]*=[ \t]*\[([\s\S]*?)\]/m.exec(existsSync(join(vars, "../devnet.tfvars")) ? readFileSync(join(vars, "../devnet.tfvars"), "utf8") : ""));
for (const a of addresses(/variable "push_admin_pubkeys"[\s\S]*?default = \[([\s\S]*?)\]/.exec(readFileSync(vars, "utf8")))) deny.add(a);
const movable = new Set(addresses(/variable "movable_pubkeys"[\s\S]*?default = \[([\s\S]*?)\]/.exec(readFileSync(vars, "utf8"))));
const takesOver = (process.env.SEAT_TAKES_OVER ?? "").split(/[\s,]+/).filter((a) => movable.has(a));
const admin = adminKeys(JSON.parse(readFileSync(manifest, "utf8"))), used = [];
let bad = 0;
for (const name of ["keeper-keypair", "pusher-keypair", "pushfeed-keypair", "seat-a-keypair", "seat-b-keypair", "helper-keypair"]) {
  const path = join(dir, name);
  if (!existsSync(path)) continue;
  const text = readFileSync(path, "utf8").trim();
  const allowed = name.startsWith("seat-") ? new Set([...deny].filter((a) => !takesOver.includes(a))) : deny;
  // the helper is a second one beside the Mac's: a key that another keeper signs with (watch_pubkeys) is refused too
  const why = refusal(text, { deny: name === "helper-keypair" ? new Set([...allowed, ...others]) : allowed, admin, others: used });
  if (why) { console.error(`${name} refused: ${why}`); bad++; } else { used.push(pubkeyOf(text)); console.log(`${name}: ${pubkeyOf(text)} ok`); }
}
process.exit(bad ? 1 : 0);
