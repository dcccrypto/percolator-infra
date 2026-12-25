# Devnet on AWS London, one container: switch on and way back

For the operator, on the Mac mini, from the repo root. AWS steps need AWS CLI v2 and OpenTofu signed in as an account admin; region eu-west-2. CI does none of this.
Nothing on the Mac is stopped or changed: its keeper keeps running beside the AWS one (own keys).

## Before (once)
- Merge to `main`: CI publishes `ghcr.io/dcccrypto/percolator-devnet-one` and prints the digest in the run summary. `docker logout ghcr.io; docker manifest inspect <image>@<digest>` (or an anonymous pull) must work; if not, make the package public.
- The manifest is still today's: `cmp hosts/manifest/devnet2/stack-manifest.public.json <the closed dex manifest of the test site>`. If not: copy it over and merge (no new image needed, it travels in the task definition).
- Cloudflare is done: tunnel `devnet-aws`, `devnet-indexer-aws.percolator.trade` -> `http://127.0.0.1:8791`.

## Switch on
**1. Account.** Service Quotas: Fargate On-Demand vCPU in London at least 1. Delete or raise an older 10 USD budget alert (this stack makes its own at 60 USD).
```
A=<account id>
(cd aws/bootstrap && tofu init && tofu apply -var account_id=$A)
printf 'account_id = "%s"\nalert_email = "<address>"\n' $A > aws/devnet/local.auto.tfvars
tofu -chdir=aws/devnet init -backend-config="bucket=percolator-devnet-tofu-$A"
tofu -chdir=aws/devnet apply -var-file=devnet.tfvars      # run = false: 30 to add, 0 to destroy; costs nothing. Confirm the e-mail subscription
```
**2. Secrets** (three; never paste one into a chat or a command line). Without the tunnel token: `tunnel = false` in `devnet.tfvars`, and the task starts on the first two.
```
umask 077; D=$(mktemp -d)
node aws/scripts/new-keys.mjs "$D"                                        # prints the AWS keeper's new PUBLIC address
cp ~/.config/percolator-helius/gateway-devnet.http "$D/rpc-urls"          # or a new key made for AWS, as one url on one line
(the devnet-aws tunnel token) > "$D/tunnel-token"                         # from where the operator keeps it
aws/scripts/put-secrets.sh "$D" && rm -rf "$D"
```
**Send the keeper address 1 devnet SOL now.** With an empty key the keeper reads but simulates nothing and reports a fault.

**3. First start, DRY (signs nothing).** In `aws/devnet/devnet.tfvars` set `image` (with digest), `keeper_pubkey`, `run = true`; keep `live = false`, `tunnel = true`. Then `tofu -chdir=aws/devnet apply -var-file=devnet.tfvars` (returns when the task is healthy).
`aws logs tail /percolator-devnet/one --follow --region eu-west-2` for 30 minutes. All of these, else `run = false` and apply:
- `rewrite keeper mode: DRY`, `(launch)`, then `health code 0` lines with the same number of markets and positions as the Mac's keeper log;
- no `ALERT devnet-one`; gateway `stats:` lines with `429` not climbing;
- `curl https://devnet-indexer-aws.percolator.trade/health` says `"ok":true`, `rewrite-v1`, `"websocket":"up"`, and its trade count matches the Mac indexer's;
- `DRY would` lines: few while the Mac keeper works. Many `DRY would CLOSE` for the same seat for minutes = the two disagree: stop and look.

**4. Site.** The test site reads the Mac's indexer (`devnet-indexer2`). To use AWS's, set the app's indexer URL to `https://devnet-indexer-aws.percolator.trade` and redeploy it. Price servers and pushers stay on the Mac.

**5. Sign (later, after the launch keeper's review).** `live = true`, apply. Look up the keeper address on chain. Stop (`live = false`, apply) if it loses more than 0.3 SOL a day or an ALERT stays.

## Way back
| What | Steps | Time |
|---|---|---|
| Stop signing | `live = false`, apply | 2 min |
| Site | app's indexer URL back to the Mac's, redeploy | 5 min |
| Stop the cost | `run = false`, apply | 2 min |
| Remove all | `run = false`; S3 console, **Empty** `percolator-devnet-indexer-<id>` (all versions); `tofu -chdir=aws/devnet destroy -var-file=devnet.tfvars`; delete the `/percolator-devnet/*` parameters | 15 min |

## Operations
- **Any change replaces the task** (old stops first): a few minutes without this keeper and indexer.
- **ALERT e-mail:** `aws logs tail /percolator-devnet/one --since 30m --region eu-west-2 | grep ALERT` names the process.
- **Rotate a secret:** only the changed file in a new `$D`, `put-secrets.sh "$D"`, `rm -rf "$D"`, then `aws ecs update-service --region eu-west-2 --cluster percolator-devnet --service percolator-devnet-one --force-new-deployment`.
- **New keeper or indexer code:** `KEEPER_SHA` / `INDEXER_SHA` in `.github/workflows/images.yml`, merge, new digest in `image`, apply.
- **Own indexer key:** file `indexer-ws-url` (the full `wss://` url), `indexer_own_key = true`.
- **Pyth pusher** (only if Pyth stops sponsoring its devnet feeds): `new-keys.mjs "$D" pusher-keypair`, file `hermes-key`, `pyth_pusher = true`, `pusher_pubkey`, fund it.
