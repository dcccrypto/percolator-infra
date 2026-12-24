#!/usr/bin/env node
// Make the NEW signer keys for AWS: node new-keys.mjs DIR. Writes DIR/keeper-keypair and DIR/pusher-keypair (Solana key file format, mode 0600),
// prints only the public addresses, and never overwrites a key.
import { generateKeyPairSync } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pubkeyOf } from "../../images/devnet-one/stack.mjs";

const dir = process.argv[2];
if (!dir) { console.error("usage: new-keys.mjs DIR"); process.exit(2); }
mkdirSync(dir, { recursive: true, mode: 0o700 });
for (const name of ["keeper-keypair", "pusher-keypair"]) {
  const path = join(dir, name);
  if (!existsSync(path)) {
    const { privateKey, publicKey } = generateKeyPairSync("ed25519");
    const seed = privateKey.export({ format: "der", type: "pkcs8" }).subarray(-32), pub = publicKey.export({ format: "der", type: "spki" }).subarray(-32);
    writeFileSync(path, JSON.stringify([...seed, ...pub]), { mode: 0o600, flag: "wx" });
  }
  console.log(`${name}: ${pubkeyOf(readFileSync(path, "utf8"))}`);
}
