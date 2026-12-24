# Percolator hosting runbook (devnet now, mainnet by config)

Shape: 2+ Linux hosts (different providers or regions), each running the same `hosts/compose.yml`: keeper (lease-gated, one signer across hosts), pusher (Pyth majors, active on all hosts), indexer (each host indexes the chain itself) + Litestream backup to the peer host, and a cloudflared connector for the public indexer URL. The lease arbiter is a Cloudflare Worker (`arbiter/`, lease.percolator.trade) in a third failure domain. Hosts take no inbound traffic from the internet; deploys and backups go over Tailscale.

Every procedure below is one command. "EXERCISED" lines link the evidence of the time it was last run.

## 1. Deploy
GitHub -> Actions -> deploy -> environment, keeper SHA, indexer SHA (full SHAs of merged commits; CI published `ghcr.io/dcccrypto/percolator-lean-{keeper,indexer}:<sha>`).
CLI: `gh workflow run deploy -R dcccrypto/percolator-infra -f environment=devnet -f keeper_sha=<sha> -f indexer_sha=<sha>`.
What it does: checks the images exist, joins the tailnet, then `scripts/deploy-all.sh`: standby hosts first, the current keeper leader last; each host gets the files, the secrets (stdin -> `percolator-put-secret`), a new `release.env`, a line in `releases.log`, `compose pull && up -d`, and must answer `/health` on 8080, 8081 and 8791 within 300 s.
Expect: a keeper takeover during the leader's restart (about 90-110 s with no keeper signatures; pushers keep pushing).
mainnet: the `mainnet` GitHub Environment requires Khubair's approval.

## 2. Roll back
Automatic: a host whose new release is not healthy in 300 s restores `release.prev.env` itself and the workflow stops (later hosts untouched).
Manual: run the deploy workflow with the previous SHAs. Find them: `ssh deploy@<host> tail -5 /opt/percolator/releases.log`.

## 3. Rotate a key
Keeper / pusher hot key (devnet): `solana-keygen new -o /dev/shm/k.json --no-bip39-passphrase` -> fund it (devnet airdrop / transfer from the old key) -> `gh secret set KEEPER_KEYPAIR_JSON --env devnet -R dcccrypto/percolator-infra < /dev/shm/k.json` -> `shred -u /dev/shm/k.json` -> deploy (same SHAs). Then sweep the old key's SOL and record the new pubkey in the stack manifest notes. If the key is a liquidation takeover portfolio owner, re-run the takeover-portfolio setup for the new key first.
Lease secret: `openssl rand -hex 32` -> `wrangler secret put LEASE_HMAC_DEVNET` AND `gh secret set LEASE_SECRET --env devnet` -> deploy. Between the two steps the keepers cannot renew: both fail closed (no signer) until the deploy; do it in one go.
RPC / Hermes / tunnel tokens: `gh secret set ...` -> deploy.
Mainnet: no hot key in files. See "Key custody".

## 4. Restore the indexer DB
On the host: `scripts/restore-indexer.sh <source host> [2026-12-22T10:00:00Z]` (point in time inside the 7-day window). The indexer is derived from chain data, so a restore is about speed and about history older than the RPC's retention, not about correctness.

## 5. Lose a host / region failover
Nothing to do for the keeper: the standby's lease agent takes over by itself (the arbiter frees the lease after 15 s; the new leader waits until every transaction the old one could have signed has expired, about 90 s). Pushers on the surviving host keep running. The public indexer URL keeps answering from the surviving connector.
Then: remove the dead host from `hosts/inventory/<env>.txt`, bootstrap a replacement (`scripts/bootstrap-host.sh`), add it, deploy.
Check: `LEASE_SECRET=... node scripts/lease-status.mjs devnet/keeper` -> holder is the surviving host; its `:8080/health` says phase leader.

### 5b. Lease agent settings (keeper-leased; defaults are right for devnet and mainnet)
LEASE_TTL_MS 15000, LEASE_RENEW_MS 3000, LEASE_SLACK_BLOCKS 60 (integer 0..150), LEASE_KILL_AFTER_MS 20000, LEASE_MIN_BLOCK_MS 300 (lower it only for a local validator faster than ~400 ms per block), LEASE_BLIND_MS 60000. Health `:8080/health` shows `heightUnknownMs` while a draining host cannot read the chain; after LEASE_BLIND_MS it releases the lease by itself. A keeper log line "refusing to start ... genesis" means the agent and keeper RPCs point at different clusters: fix `LEAN_CLUSTER` / RPC URLs, never bypass.

### 5c. `arbiterError: ... 409 stale or replayed request` in `:8080/health` (health DOWN)
The host clock is more than 30 s off: the arbiter refuses its requests, so this host can neither lead nor renew (fails closed; if its peer is also down, nothing signs). `chronyc tracking` on the host; fix time sync (`systemctl restart chrony`, `chronyc makestep`). The agent recovers by itself on its next request. Never widen the arbiter's timestamp window to work around it. Real-chain evidence: failover run 5 case 2 (1 h step -> 409; with the time fixed the host led in normal takeover time).

### 5a. Keeper stuck draining (`drainStuck` in `:8080/health`, health DOWN)
The arbiter's drain floor is more than 900 blocks ahead of the chain: a wrong lastValid reached it (a foreign or broken RPC). No host can lead under that lease name. Never shorten a drain.
1. Confirm the old holder is dead: `lease-status.mjs` holder, then on that host `docker compose ps keeper`; stop it if it runs.
2. Fix or remove the RPC endpoint that gave the wrong value (`RPC_PRIMARY_URL` / `RPC_FALLBACK_URL`; agent log line "implausible lastValidBlockHeight").
3. Rename the lease on EVERY host at once: in `hosts/compose.yml` set `LEASE_NAME: ${PERC_ENV}/keeper-2` (a reviewed commit), then deploy. The new name starts at epoch 1 with floor 0, which is safe only because step 1 proved no old process signs.

## 6. Fall back to the Mac (documented fallback only)
The launchd jobs `com.percolator.lean-{keeper,indexer,pusher,health}-devnet` stay installed but unloaded. To use them: stop the keeper service on every host first (`docker compose stop keeper`), wait 120 s (old signatures expire), then `launchctl load ~/Library/LaunchAgents/com.percolator.lean-keeper-devnet.plist`. Never run the Mac keeper and a hosted keeper at the same time: the Mac copy is not lease-gated.

## Key custody (mainnet design, not built)
Devnet: hot keys as GitHub Environment secrets -> 0400 files on the hosts (provider disk encryption). Mainnet: the keeper key never sits on a host. A signer service (Turnkey / AWS KMS Ed25519 / a small HSM-backed signer) signs only Lean keeper instruction shapes (crank, liquidate, settle) for our program ids, with per-minute caps, and refuses unless the request carries the current lease epoch and a lastValidBlockHeight <= the epoch's acked ceiling: the same fence as `lease-guard.ts`, enforced outside the keeper host. Upgrade authorities stay in a Squads multisig, never on a host.

## Exercises (run before relying on a script)
`.github/workflows/exercise.yml` (workflow_dispatch, and on PRs touching scripts/ hosts/ or itself) runs deploy, automatic rollback and indexer point-in-time restore on a throwaway GitHub runner with `scripts/deploy-host.sh` in `HOST=local` mode; results are in the job summary. Images are built from source in the run until CI publishes them. Differences from a production host: keeper in DRY mode (role `keeper`, no lease, serves no market, signs nothing), no pusher, no cloudflared, Litestream replicates to a file replica on a second volume instead of sftp to a peer, throwaway unfunded keys. See `hosts/exercise/`.
