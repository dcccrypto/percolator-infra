# Devnet on AWS London, one image: switch on and way back

For the operator, on the Mac mini, from the repo root. AWS steps need AWS CLI v2 and OpenTofu signed in as an account admin; region eu-west-2. CI does none of this.
Nothing on the Mac is stopped or changed: the Mac's keeper keeps running beside the AWS one (own keys).

## Before (once)
- Merge to `main`: CI publishes `ghcr.io/dcccrypto/percolator-devnet-one` and prints the digest in the run summary. `docker logout ghcr.io; docker manifest inspect <image>@<digest>` (or an anonymous pull) must work; if not, make the package public.
- The manifest is still today's: `cmp hosts/manifest/devnet2/stack-manifest.public.json <the closed dex manifest of the test site>`. If not: copy it over and merge (no new image needed, it travels in the task definition).
- Cloudflare is done: tunnel `devnet-aws`, `devnet-indexer-aws.percolator.trade` -> `http://127.0.0.1:8791`.

## Switch on
**1. Account.** Service Quotas: Fargate On-Demand vCPU in London at least 1. Delete or raise an older 10 USD budget alert (this stack makes its own at 75 USD).
```
A=<account id>
(cd aws/bootstrap && tofu init && tofu apply -var account_id=$A)
printf 'account_id = "%s"\nalert_email = "<address>"\n' $A > aws/devnet/local.auto.tfvars
tofu -chdir=aws/devnet init -backend-config="bucket=percolator-devnet-tofu-$A"
tofu -chdir=aws/devnet apply -var-file=devnet.tfvars      # run = false: costs nothing. Confirm the e-mail subscription
```
**2. Secrets** (three; never paste one into a chat or a command line). Without the tunnel token: `tunnel = false` in `devnet.tfvars`, and the task starts on the first two.
```
umask 077; D=$(mktemp -d)
node aws/scripts/new-keys.mjs "$D"                                        # prints the AWS keeper's new PUBLIC address
cp ~/.config/percolator-helius/gateway-devnet.http "$D/rpc-urls"          # or a new key made for AWS, as one url on one line
(the devnet-aws tunnel token) > "$D/tunnel-token"                         # from where the operator keeps it
aws/scripts/put-secrets.sh "$D" && rm -rf "$D"
```
**Send the keeper address devnet SOL now.** With an empty key the keeper reads but simulates nothing and reports a fault.

**3. First start, DRY (signs nothing).** In `aws/devnet/devnet.tfvars` set `image` (with digest), `keeper_pubkey`, `run = true`; keep `live = false`, `tunnel = true`. Then `tofu -chdir=aws/devnet apply -var-file=devnet.tfvars` (returns when the task is healthy).
`aws logs tail /percolator-devnet/one --follow --region eu-west-2` for 30 minutes. All of these, else `run = false` and apply:
- with `keeper = "launch"`: `rewrite keeper mode: DRY`, `(launch)`, then `health code 0` lines with the same number of markets and positions as the Mac's keeper log. With `keeper = "saver"`: see below;
- no `ALERT devnet-one`; gateway `stats:` lines with `429` not climbing;
- `curl https://devnet-indexer-aws.percolator.trade/health` says `"ok":true`, `rewrite-v1`, `"websocket":"up"`, and its trade count matches the Mac indexer's.

**4. Site.** To read AWS's indexer, set the app's indexer URL to `https://devnet-indexer-aws.percolator.trade` and redeploy it.

**5. Sign (later, after the keeper's review).** `live = true`, apply. Look up the keeper address on chain. Stop (`live = false`, apply) if it loses far more than expected or an ALERT stays.

## The site's limit store (in place of Upstash)
The site (many instances) keeps its limits in one store: faucet, quotes, calls by address. It runs in the main task (`images/devnet-one/limits.mjs`),
on 127.0.0.1:24880, reached through tunnel `devnet-aws` as `devnet-limits.percolator.trade`. It takes the app's two commands with a long token, nothing else.
The counts are a file on the task's disk: a restart of the process keeps them, a new task (any apply) starts from zero.
While it is away the faucet is closed and pages keep reading (percolator-launch, `lib/limit-store.ts`).

| # | Do | See | Minutes |
|---|---|---|---|
| 1 | Cloudflare: tunnel `devnet-aws`, add public hostname `devnet-limits.percolator.trade` -> `http://127.0.0.1:24880` (the DNS name comes with it) | 502 until step 4 | 2 |
| 2 | `umask 077; D=$(mktemp -d); openssl rand -hex 32 > "$D/limits-token"; aws/scripts/put-secrets.sh "$D"` (keep `$D` for step 6) | `stored: /percolator-devnet/limits-token` | 1 |
| 3 | Merge the PR; take the digest from the `images` run on main | the run is green | 12 |
| 4 | `devnet.tfvars`: `image` = the new digest, `limits_store = true`; plan, apply | task replaced, the exec role gains one parameter, nothing destroyed. The indexer is away for some minutes | 6 |
| 5 | `curl -s https://devnet-limits.percolator.trade/health` | `{"ok":true}`; log: `[limits] limits: listening` | 1 |
| 6 | The two settings in Vercel, then redeploy: `UPSTASH_REDIS_REST_URL=https://devnet-limits.percolator.trade`, `UPSTASH_REDIS_REST_TOKEN` = the line in `$D/limits-token`; then `rm -rf "$D"` | no `[RateLimit] ERROR` and no `DEGRADED` in the site's log; after a few page loads the log line `limits: keys=` is above 0 (every 5 min) | 5 |
| 7 | Add `"limits": "https://devnet-limits.percolator.trade/health",` to `aws/watch/outside-watch.json` (PR) | the next watch run says `all well` | 5 |

Every page call asks the store once, so set the Vercel functions' region to London (`lhr1`) if it is not there.
**Way back (5 min):** take the two settings out of Vercel and redeploy (each instance counts for itself, as without Upstash).

## Way back
| What | Steps | Time |
|---|---|---|
| Stop signing | `live = false`, apply | 2 min |
| Site | app's indexer URL back to the Mac's, redeploy | 5 min |
| Stop the cost | `run = false`, apply | 2 min |
| Remove all | `run = false`; S3 console, **Empty** `percolator-devnet-indexer-<id>` (all versions); `tofu -chdir=aws/devnet destroy -var-file=devnet.tfvars`; delete the `/percolator-devnet/*` parameters | 15 min |

## Operations
- **Any change replaces the task** (old stops first): a few minutes without that task.
- **ALERT e-mail:** `aws logs tail /percolator-devnet/one --since 30m --region eu-west-2 | grep ALERT` names the process.
- **Rotate a secret:** only the changed file in a new `$D`, `put-secrets.sh "$D"`, `rm -rf "$D"`, then `aws ecs update-service --region eu-west-2 --cluster percolator-devnet --service percolator-devnet-one --force-new-deployment`.
- **New code:** the `*_SHA` in `.github/workflows/images.yml`, merge, new digest in `image`, apply.
- **Own indexer key:** file `indexer-ws-url` (the full `wss://` url), `indexer_own_key = true`.
- **Pyth pusher** (only if Pyth stops sponsoring its devnet feeds): `new-keys.mjs "$D" pusher-keypair`, file `hermes-key`, `pyth_pusher = true`, `pusher_pubkey`, fund it.

# The saver and the outsider (`keeper = "saver"`)
The main task runs keeper#612 instead of the launch keeper. Parameter `saver-rpc-url`: one keyed devnet url, the saver's first node.
Dry (`live = false`): `[saver]` lines say `"mode":"dry"` and `looks` rises. A dry saver counts and logs `SENT ... | DRY` when a market has work: nothing leaves it.
`[outsider]` lines carry a `code`; before the first market has a seat, code 2 is right. Dry, it raises no ALERT; live, a lasting code 2 does.

**Watched from outside.** `.github/workflows/outside-watch.yml` asks the three price servers, the AWS indexer and the wallets every 10 minutes (no secret).
GitHub mails a failed run to who last changed its schedule. Fund the AWS keeper (3 SOL or more) before the merge, or it fails from the first run.
