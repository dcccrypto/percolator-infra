# Devnet on AWS London: cut-over and operations

The move never leaves devnet without a keeper. AWS gets its **own new keys**, so the AWS keepers run next to the Mac keeper before the Mac stops. The Mac's keys, tunnel and database stay on the Mac, so going back is starting the Mac jobs again.

Every step names who does it: **O** = operator with AWS credentials, **L** = any lane.

## What must exist first
| # | Item | State on 23 Dec |
|---|---|---|
| 1 | arm64 keeper image (percolator-oracle-keeper#566, brought up to `ops/v22-fresh-keeper-1106`) | PR on hold, image not published |
| 2 | arm64 indexer image (percolator-indexer#582) | PR on hold, image not published |
| 3 | gateway and monitor images (this repo, `images/`) | published when this PR is on main |
| 4 | takeover portfolio for each new keeper key | no script in a repo yet |
| 5 | status agent that can run without the Mac's files | not written; until then see step 8 |

## 1. Account (O)
- Service Quotas, Fargate On-Demand vCPU in eu-west-2: at least 2 (we use 0.75). New accounts can start low.
- The 10 USD budget alert will fire within a week: this setup costs about 48 USD a month. Set it to 60 USD and check whether it counts credits.
```
cd aws/bootstrap && tofu init && tofu apply -var account_id=<id>
cd ../devnet && printf 'account_id = "<id>"\nalert_email = "<address>"\n' > local.auto.tfvars
tofu init -backend-config="bucket=percolator-devnet-tofu-<id>"
tofu plan -var-file=devnet.tfvars        # expect: 40 to add (39 + the e-mail subscription), nothing to change or destroy
```

## 2. Create everything, run nothing (O)
`tofu apply -var-file=devnet.tfvars`. All `run` switches are false: no task starts, and the cost is about 1.20 USD a month (secrets). Confirm the e-mail subscription.

## 3. Keys and secrets (O)
1. Four new keypairs in a 0700 directory: keeper-a, pusher-a, keeper-b, pusher-b. Fund each with 3 devnet SOL (today's services together send about 560,000 transactions a month, about 3 SOL; two hosts can double that).
2. One takeover portfolio per keeper key, funded with test collateral.
3. In `devnet.tfvars`: `fee_payer` and `liq_portfolios` for a and b (public addresses), and the image digests.
4. Cloudflare Zero Trust: a **new** tunnel `devnet-aws`, public hostname `devnet-indexer-aws.percolator.trade` -> `http://127.0.0.1:8791`. Its token goes into the indexer secret.
5. `aws/scripts/put-secrets.sh keeper-a <dir>`, then `keeper-b`, then `indexer`. The script lists the files it wants and prints no value. A task does not start if a value is missing.

## 4. Seed the indexer database (O)
Without this the first backfill reads about 20,000 transactions at under 2 a second (about 3 hours) and loses anything older than the RPC keeps.
```
python3 - <<'E'
import os, sqlite3
s = sqlite3.connect("file:" + os.path.expanduser("~/leanmig/svc/lean-devnet/indexer/lean-devnet.sqlite") + "?mode=ro", uri=True)
d = sqlite3.connect("/tmp/lean.sqlite"); s.backup(d); d.execute("PRAGMA journal_mode=WAL"); d.commit()
E
AWS_REGION=eu-west-2 litestream replicate -once -force-snapshot /tmp/lean.sqlite "s3://percolator-devnet-indexer-<id>/lean.sqlite"
```
Tested on 23 Dec against a file replica with the real database: all row counts equal after the restore.

## 5. Start the indexer (O)
`run = { a = false, b = false, indexer = true }`, plan, apply. Then:
```
for h in devnet-indexer devnet-indexer-aws; do curl -s https://$h.percolator.trade/health; echo; done
```
Go on when AWS says `"ok":true` and its counts are not below the Mac's for 30 minutes.

## 6. Start keeper A, then keeper B, with the Mac still running (O)
1. `a = true`, apply. The apply returns when A is healthy: 4 to 15 minutes, because the first market discovery takes 3 to 10.
2. Check for 1 hour:
   - logs `/percolator-devnet/keeper-a`: `started relay keeper`, no repeated restarts;
   - transactions signed by A's fee payer on chain, and by A's pusher;
   - gateway line `stats:`: `429` not climbing. This is the first test of the free RPC from AWS addresses.
3. `b = true`, apply, same checks. The monitor starts with B: a first conservation pass within 30 minutes, and no new alert type in Discord.
4. Leave Mac, A and B together for 24 hours. Two keepers racing is harmless on chain (lease-redesign DESIGN.md section 1), but it has not been run on devnet before. Until the keeper treats a lost race as normal, expect some failed liquidation counts.

**Stop** and set the new host's `run` back to false if a market's oracle age passes half of its `maxStaleness`, if a conservation alert appears, or if a fee payer loses more than 0.3 SOL a day.

## 7. Move the public indexer URL (O)
Add `devnet-indexer.percolator.trade` -> `http://127.0.0.1:8791` as a public hostname on the `devnet-aws` tunnel, then point the DNS CNAME `devnet-indexer` to `<devnet-aws tunnel id>.cfargotunnel.com`. That is the only change to anything live in Cloudflare. The URL stays the same, so **no app environment variable changes** on Vercel and no redeploy is needed.

Check: `/health` on the public URL, then the trade history page of devnet.percolator.trade.

## 8. Stop the Mac jobs (L)
One at a time, 10 minutes apart, watching oracle age and Discord:
```
for j in lean-monitor lean-conservation lean-pusher lean-keeper lean-indexer lean-tunnel lean-health; do echo launchctl bootout gui/$UID/com.percolator.$j-devnet; done   # run them one by one
```
- Keep the plists, the Mac database and the Mac's Cloudflare tunnel for 7 days.
- Leave `lean-rpcgw-devnet` running while test bots and the sampler use it.
- The status page is fed by `com.percolator.obs-agent`, which reads the Mac's files. When the Mac keeper stops it reports the keeper as down. Either ship item 5 of the table first, or accept a red keeper and pusher row. The Cloudflare worker's own checks (app, public indexer, feed age) stay correct.
- Add the new fee payers to `targets.json` so their balances are watched; the monitor on B watches only B's.

## Going back to the Mac
| Problem | Do | Time |
|---|---|---|
| Keepers or pushers | `launchctl bootstrap gui/$UID ~/Library/LaunchAgents/com.percolator.lean-keeper-devnet.plist` (and `lean-pusher`), then `a`, `b` = false and apply. Start the Mac **first**. No waiting: the keys differ | 1 min + discovery (the Mac restarts from its last market list, within seconds) |
| Indexer | CNAME `devnet-indexer` back to the old tunnel; bootstrap `lean-indexer` and `lean-tunnel` if they were stopped (it catches up by itself) | 1-5 min |
| Monitor | bootstrap `lean-monitor` and `lean-conservation`, `b` = false | 1 min |
| Everything, for good | all `run` = false, then `tofu destroy`. The secrets can be restored for 7 days. Empty the indexer bucket first | 15 min |

## Operations
- **New release:** change `keeper_image.a`, apply, watch for an hour, then `keeper_image.b`. If both change in one apply, B still waits until A is healthy. A failed start rolls back by itself.
- **A task is down (alarm):** ECS retries by itself. Look at the service's Events and the log group. The other host keeps the markets alive: one host down is not urgent, two are (a 600-slot market is stale after about 150 s, and then anyone can wind it down). With both down, start the Mac keeper.
- **Rotate a secret:** `put-secrets.sh`, then `aws ecs update-service --region eu-west-2 --cluster percolator-devnet --service percolator-devnet-<task> --force-new-deployment`. One host at a time.
- **Restore the indexer to an earlier time:** `run.indexer` = false, `litestream restore -timestamp ...` to a file, replicate it to the bucket under a new path, change `path` in `main.tf`, start. The window is 7 days.
- **Change the program manifest:** update `hosts/manifest/devnet/`, plan, apply: all tasks restart, B after A.
- **Paid RPC keys:** put them in `rpc_urls`. For a different main provider per host (A Helius, B Triton) the gateway must be the v2 of lane rpc-diet-1223: today's version tries keyed urls last.
- **PushFeed pushers later:** the code is on `ops/v22-fresh-keeper-1106`. Add a `pushfeed` role to the image entry script, two containers per host (major, longtail) in `main.tf`, and `keeper_memory = 3072` (about 6 USD a month more). Key 3 of 3 needs a third place; the indexer task works.
