# Devnet on AWS London, one container: switch on and way back

Run **on the Mac mini, from the repo root** (`main`, merged). **AWS** steps need AWS CLI v2 and OpenTofu signed in as an account admin. CI does none of this; region eu-west-2.
The AWS keeper and pusher get **new keys**, so they can run beside the Mac's and going back needs no waiting.

## Before (once)
- PR percolator-infra#9 merged: CI then publishes `ghcr.io/dcccrypto/percolator-devnet-one` (digest in the run summary). `docker logout ghcr.io; docker manifest inspect <image>@<digest>` must work; if not, make the package public.
- `hosts/manifest/devnet2/` equals the Mac's `~/leanmig/svc/lean-devnet2/stack-manifest.public.json` (copy and merge if the stack was redeployed since).

## Switch on
**1. AWS, account.** Service Quotas: Fargate On-Demand vCPU in London at least 1. Raise the old 10 USD budget alert to 60 or delete it (the plan makes its own 60 USD one).
```
A=<account id>
(cd aws/bootstrap && tofu init && tofu apply -var account_id=$A)
printf 'account_id = "%s"\nalert_email = "<address>"\n' $A > aws/devnet/local.auto.tfvars
tofu -chdir=aws/devnet init -backend-config="bucket=percolator-devnet-tofu-$A"
```
**2. AWS, create everything, run nothing.** `tofu -chdir=aws/devnet apply -var-file=devnet.tfvars` (expect 30 to add, 0 to destroy; costs nothing while off). Confirm the e-mail subscription.
Optional, only before step 4: keep the history the RPC no longer has (`brew install litestream`; the second command needs the AWS credentials in the environment):
```
sqlite3 ~/leanmig/svc/lean-devnet2/indexer/lean-devnet2.sqlite ".backup /tmp/history.sqlite"
litestream replicate -once -force-snapshot /tmp/history.sqlite s3://percolator-devnet-indexer-$A/lean-rewrite.sqlite && rm /tmp/history.sqlite
```

**3. Keys** (10 min). Never paste a key into a chat or a command line.
```
umask 077; D=$(mktemp -d)
node aws/scripts/new-keys.mjs "$D"                     # prints the two new PUBLIC addresses
security find-generic-password -a percolator -s PYTH_HERMES_API_KEY -w > "$D/hermes-key"
```
- Send each address 3 devnet SOL, and the keeper address 2,000 test USDC.
- Takeover portfolio (prints its address; without `--live` it only checks):
```
(cd ~/leanmig/svc/lean-keeper2 && LEAN_CLUSTER=devnet LEAN_STACK_MANIFEST=~/leanmig/svc/lean-devnet2/stack-manifest.public.json LEAN_RPC_URL=http://127.0.0.1:8821/bot LEAN_KEYPAIR="$D/keeper-keypair" node --import tsx/esm scripts/lean-rewrite-portfolio.ts --usd=2000 --live)
```
- Cloudflare Zero Trust: **new** tunnel `devnet-aws`, public hostname `devnet-indexer-aws.percolator.trade` -> `http://127.0.0.1:8791`. Copy its token, then `pbpaste > "$D/tunnel-token"`.
- **AWS:** `aws/scripts/put-secrets.sh "$D" && rm -rf "$D"`. The keys now exist only in Parameter Store.

**4. AWS, first start, DRY (signs nothing).** In `aws/devnet/devnet.tfvars` set `image` (with digest), `keeper_pubkey`, `pusher_pubkey`, `liq_portfolios`, `run = true`, `live = false`. `tofu -chdir=aws/devnet apply -var-file=devnet.tfvars` returns when the task is healthy.
`aws logs tail /percolator-devnet/one --follow --region eu-west-2` for 30 minutes. All of these, else stop (`run = false`, apply):
- `rewrite keeper mode: DRY`, then `health code` lines with the markets served; no `ALERT devnet-one` after the first 10 minutes;
- pusher: no `HTTP 401/403` from Hermes; gateway `stats:` lines: `429` not climbing (first test of the free RPC from an AWS address);
- `curl https://devnet-indexer-aws.percolator.trade/health` says `"ok":true`, `coreRules` `rewrite-v1`.

**5. AWS, sign.** `live = true`, apply. Check transactions of both new addresses on chain. The Mac keeper keeps running (different keys: safe). Watch 24 h. **Stop** (`live = false`, apply) if a fee payer loses more than 0.3 SOL a day, an oracle price is older than half of its `maxStaleness`, or an ALERT stays.

**6. Stop the Mac's new-stack keeper and pusher**, and point the Mac monitor at the AWS keeper. The old stack keeps its prices (same Pyth feeds).
```
for j in lean-keeper-devnet2 lean-pusher-devnet; do launchctl bootout gui/$UID/com.percolator.$j; launchctl disable gui/$UID/com.percolator.$j; done
S=~/leanmig/svc/lean-devnet2/soak
cp -n $S/monitor-pass.sh $S/monitor-pass.sh.mac; cp -n $S/monitor.env $S/monitor.env.mac
sed -i '' 's# *--keeper-health-file [^ ]*health-keeper.json##' $S/monitor-pass.sh
sed -i '' 's#^KEEPER_FEE_PAYER=.*#KEEPER_FEE_PAYER=<new keeper address>#' $S/monitor.env
```
The monitor then warns `KEEPER_NOT_CONFIGURED` (no health file from AWS): expected.

**7. Public URL, only when the app moves to the new stack.** `devnet-indexer.percolator.trade` serves the OLD stack today. Do not move it until the app release for the new stack. Then: add the hostname to the `devnet-aws` tunnel (-> `http://127.0.0.1:8791`), point the CNAME at `<devnet-aws id>.cfargotunnel.com`, check `/health` shows `rewrite-v1`, set `MONITOR_INDEXER_URL=https://devnet-indexer.percolator.trade` in `$S/monitor.env`, then `bootout` `lean-indexer-devnet2`.

## Way back
| What | Exact steps | Time |
|---|---|---|
| Keeper, pusher | First the Mac: the block below. Then **AWS**: `live = false`, apply | 2 min |
| Public URL | CNAME back to the Mac's tunnel; `launchctl bootstrap` the Mac indexer of the stack the app uses (it catches up by itself) | 5 min |
| Everything | Keeper and URL rows first. `run = false`, apply (cost stops). For good: S3 console, **Empty** the `percolator-devnet-indexer-<id>` bucket (removes all versions); `tofu -chdir=aws/devnet destroy -var-file=devnet.tfvars`; delete the `/percolator-devnet/*` parameters in Parameter Store | 15 min |

```
for j in lean-keeper-devnet2 lean-pusher-devnet; do launchctl enable gui/$UID/com.percolator.$j; launchctl bootstrap gui/$UID ~/Library/LaunchAgents/com.percolator.$j.plist; done
S=~/leanmig/svc/lean-devnet2/soak; cp $S/monitor-pass.sh.mac $S/monitor-pass.sh; cp $S/monitor.env.mac $S/monitor.env
```

## Operations
- **Any change replaces the task** (old stops first): the keeper is away a few minutes; start the Mac keeper if that matters.
- **ALERT e-mail:** `aws logs tail /percolator-devnet/one --since 30m --region eu-west-2 | grep ALERT` names the process.
- **Task-down e-mail:** ECS starts a new task. Still down after 10 minutes: start the Mac keeper (block above).
- **Rotate a secret:** put only the changed file in a new `$D`, `aws/scripts/put-secrets.sh "$D"`, `rm -rf "$D"`, then `aws ecs update-service --region eu-west-2 --cluster percolator-devnet --service percolator-devnet-one --force-new-deployment`.
- **New keeper or indexer code:** change `KEEPER_SHA` / `INDEXER_SHA` in `.github/workflows/images.yml`, merge, put the new digest in `image`, apply.
- **Long-tail pushers** stay off (the plan refuses the switch until the manifest names their program).
