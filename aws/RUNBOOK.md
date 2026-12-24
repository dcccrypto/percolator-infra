# Devnet on AWS London, one container: switch on and way back

**O** = operator with AWS credentials, **M** = on the Mac mini. Nothing here is done by CI. Region: eu-west-2 everywhere.
The AWS keeper and pusher get **new keys** that exist nowhere else, so they can run beside the Mac's and going back needs no waiting.

## Before (once)
- PR percolator-infra#9 merged: CI then publishes `ghcr.io/dcccrypto/percolator-devnet-one` (digest in the run summary). Check that it pulls without a login (`docker manifest inspect <image>@<digest>` after `docker logout ghcr.io`); if not, make the package public.
- `hosts/manifest/devnet2/` equals the Mac's `~/leanmig/svc/lean-devnet2/stack-manifest.public.json` (copy and merge if the stack was redeployed since).

## Switch on
**1. O, account.** Service Quotas: Fargate On-Demand vCPU in London at least 1. Raise the old 10 USD budget alert to 60 or delete it (the plan makes its own 60 USD one).
```
cd aws/bootstrap && tofu init && tofu apply -var account_id=<id>
cd ../devnet && printf 'account_id = "<id>"\nalert_email = "<address>"\n' > local.auto.tfvars
tofu init -backend-config="bucket=percolator-devnet-tofu-<id>"
```
**2. O, create everything, run nothing.** `tofu apply -var-file=devnet.tfvars` (expect 28 to add, 0 to destroy; costs nothing while off). Confirm the e-mail subscription.

**3. M, keys** (10 min). Never paste a key into a chat or a command line.
```
umask 077; D=$(mktemp -d)
node aws/scripts/new-keys.mjs "$D"                     # prints the two new PUBLIC addresses
security find-generic-password -a percolator -s PYTH_HERMES_API_KEY -w > "$D/hermes-key"
```
- Send each address 3 devnet SOL. Send the keeper address the test USDC for its takeover portfolio (step below says how much is missing).
- Takeover portfolio, from `~/leanmig/svc/lean-keeper2`: `LEAN_CLUSTER=devnet LEAN_STACK_MANIFEST=~/leanmig/svc/lean-devnet2/stack-manifest.public.json LEAN_RPC_URL=http://127.0.0.1:8821/bot LEAN_KEYPAIR="$D/keeper-keypair" node --import tsx/esm scripts/lean-rewrite-portfolio.ts --usd=2000 --live` (prints the portfolio address).
- Cloudflare Zero Trust: **new** tunnel `devnet-aws`, public hostname `devnet-indexer-aws.percolator.trade` -> `http://127.0.0.1:8791`. Save its token as `$D/tunnel-token`.
- O: `aws/scripts/put-secrets.sh "$D"`, then `rm -rf "$D"`. The keys now exist only in Parameter Store.

**4. O, first start, DRY (signs nothing).** In `devnet.tfvars` set `image` (with digest), `keeper_pubkey`, `pusher_pubkey`, `liq_portfolios`, and `run = true`, `live = false`. Plan, apply. The apply returns when the task is healthy.
`aws logs tail /percolator-devnet/one --follow --region eu-west-2` for 30 minutes. All of these, else stop (`run = false`, apply):
- `rewrite keeper mode: DRY`, then `health code` lines with the markets served; no `ALERT devnet-one` after the first 10 minutes;
- pusher: no `HTTP 401/403` from Hermes; gateway `stats:` lines: `429` not climbing (first test of the free RPC from an AWS address);
- `curl https://devnet-indexer-aws.percolator.trade/health` says `"ok":true`, `coreRules` `rewrite-v1`.

**5. O, sign.** `live = true`, apply (the task is replaced, a few minutes). Check transactions of both new addresses on chain. The Mac keeper keeps running: two keepers with different keys is safe on chain.
Watch 24 h. **Stop** (`live = false`, apply) if a fee payer loses more than 0.3 SOL a day, an oracle price is older than half of its `maxStaleness`, or an ALERT stays.

**6. M, stop the Mac's new-stack keeper and pusher.** The old stack's jobs stay. The AWS pusher writes the same Pyth feeds, so the old stack keeps its prices.
```
for j in lean-keeper-devnet2 lean-pusher-devnet; do launchctl bootout gui/$UID/com.percolator.$j; launchctl disable gui/$UID/com.percolator.$j; done
```
In `lean-devnet2/soak/monitor.env` set `KEEPER_FEE_PAYER` to the new keeper address: the Mac monitor stays as the watcher from outside.

**7. Public URL, only when the app moves to the new stack.** `devnet-indexer.percolator.trade` serves the OLD stack today. Do not move it until the app release for the new stack. Then: add the hostname to the `devnet-aws` tunnel (-> `http://127.0.0.1:8791`), point the CNAME at `<devnet-aws id>.cfargotunnel.com`, check `/health` shows `rewrite-v1`, then `bootout` `lean-indexer-devnet2`.

## Way back
| What | Exact steps | Time |
|---|---|---|
| Keeper, pusher | M first: `for j in lean-keeper-devnet2 lean-pusher-devnet; do launchctl enable gui/$UID/com.percolator.$j; launchctl bootstrap gui/$UID ~/Library/LaunchAgents/com.percolator.$j.plist; done` then O: `live = false` (or `run = false`), apply | 2 min |
| Public URL | CNAME back to the Mac's tunnel; `bootstrap` the Mac indexer of the stack the app uses (it catches up by itself) | 5 min |
| Everything | O: `run = false`, apply (cost stops). For good: empty the indexer bucket, `tofu destroy`, delete the `/percolator-devnet/*` parameters | 15 min |

## Operations
- **Any change replaces the task** (old stops first): the keeper is away for a few minutes. If markets must not miss cranks, start the Mac keeper for that window.
- **ALERT e-mail:** `aws logs tail /percolator-devnet/one --since 30m --region eu-west-2 | grep ALERT` names the process. The others keep running; the supervisor keeps retrying it.
- **Task-down e-mail:** ECS starts a new task by itself. If it stays down 10 minutes, start the Mac keeper (first row above).
- **Rotate a secret:** `put-secrets.sh`, then `aws ecs update-service --region eu-west-2 --cluster percolator-devnet --service percolator-devnet-one --force-new-deployment`.
- **New keeper or indexer code:** change `KEEPER_SHA` / `INDEXER_SHA` in `.github/workflows/images.yml`, merge, put the new digest in `image`, apply.
- **Keep the history the RPC no longer has** (optional, before step 4): copy the Mac's database with SQLite's backup, then `litestream replicate -once -force-snapshot <copy> s3://percolator-devnet-indexer-<id>/lean-rewrite.sqlite`.
- **Long-tail pushers** stay off: the new stack cannot read PushFeed prices yet, and the plan refuses the switch until its manifest names the program.
