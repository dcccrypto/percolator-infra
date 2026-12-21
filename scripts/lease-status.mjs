#!/usr/bin/env node
// usage: LEASE_URL=... LEASE_SECRET=... node lease-status.mjs devnet/keeper  -> prints {holder, epoch, expiresInMs, ceiling, drainFloor}
import { createHmac, randomUUID } from "node:crypto";
const name = process.argv[2]; const url = process.env.LEASE_URL ?? "https://lease.percolator.trade"; const secret = process.env.LEASE_SECRET;
if (!name || !secret) { console.error("usage: LEASE_SECRET=... lease-status.mjs ENV/NAME"); process.exit(2); }
const raw = JSON.stringify({ ts: Date.now(), nonce: randomUUID() });
const sig = createHmac("sha256", secret).update(`${name}\nstatus\n${raw}`).digest("hex");
const r = await fetch(`${url}/v1/lease/${name}/status`, { method: "POST", body: raw, headers: { "x-lease-sig": sig } });
const j = await r.json(); if (!r.ok) { console.error(`status: HTTP ${r.status} ${j.error ?? ""}`); process.exit(1); }
console.log(JSON.stringify(j));
