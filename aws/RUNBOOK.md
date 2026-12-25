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

**4. Site.** The test site reads the Mac's indexer (`devnet-indexer2`). To use AWS's, set the app's indexer URL to `https://devnet-indexer-aws.percolator.trade` and redeploy it. Price servers stay on the Mac; two of the three pusher seats can move here ("Price seats" below).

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

# Price seats: two of the three long-tail prices from London

A long-tail price needs two of the three keys of the price set. Today all three run on the Mac. After this, the Mac keeps seat p0 and AWS has seats **a** and **b** (own task, zone, key, parameters, alarms). Posts need a keeper to reach a market: **the AWS keeper must be `live = true` too**, or marks stop with the Mac.

Two ways. **For launch use M:** the Mac's `p1` and `p2` keys move to the seats, the same day, nothing changes on chain. **A then B** gives the seats new keys, but the set takes a new key only after about 24 h, one at a time: two of three are off the Mac about 48 h after the first step.

## M. Move p1 and p2 to the seats (same day, no chain change)
1. Merge to `main`, take the seat image digest (as A1).
2. ```
umask 077; D=$(mktemp -d); K=~/leanmig/keys/stack-rw-devnet
cp $K/pusher-2.json "$D/seat-a-keypair"; cp $K/pusher-1.json "$D/seat-b-keypair"
for s in a b; do cp ~/.config/percolator-helius/gateway-devnet.http "$D/seat-$s-rpc-urls"; done
SEAT_TAKES_OVER="F3Hi7takka81FwyDXwdWEko7ohobfGZrr5h2Vnu7JjyC 5zKbWgq1dotkTrSeS6NBNEPWK5PMsnfmTHsGMoqtmtj2" aws/scripts/put-secrets.sh "$D" && rm -rf "$D"
```
3. **2 devnet SOL to each of the two keys.** Needed with or without this: on 25 Dec each held 0.165 and spends 0.043 a day, so both stop around 29 Dec.
4. In `devnet.tfvars`, apply:
```
seat_image = "ghcr.io/dcccrypto/percolator-devnet-one@sha256:<seat digest>"
seats      = { a = { pubkey = "F3Hi7takka81FwyDXwdWEko7ohobfGZrr5h2Vnu7JjyC", moved_key = true, run = true },
               b = { pubkey = "5zKbWgq1dotkTrSeS6NBNEPWK5PMsnfmTHsGMoqtmtj2", moved_key = true, run = true } }
budget_usd = 80
```
5. They run dry. The 15 minute checks of A5, except that the log says `keyIdx=2` (a) and `keyIdx=1` (b), with no `STANDBY`.
6. `live = true` on a, apply; on `PFP LAND`, stop the Mac's p2: `launchctl bootout gui/$(id -u)/com.percolator.pushfeed2-p2`. Then the same with b and `p1`. While one key posts from both homes the program keeps one post and skips the other: no harm, double fees for those minutes. Then the proof at the end of B (stop p0 for 5 minutes).

**Way back (2 min):** `launchctl bootstrap gui/$(id -u) ~/leanmig/svc/lean-devnet2/push/plists/com.percolator.pushfeed2-p2.plist` (and `-p1`), then `run = false`, apply.
**What it costs:** those two keys are now in two places. If the Mac is ever lost, swap them for new ones with B at leisure (or the admin removes them).

## A. New keys: start the seats (changes nothing on chain; the running task is not touched)
1. Merge to `main`: CI publishes the seat image as `percolator-devnet-one:seat-<sha>-arm64`; the run summary has the digest. Expect this for the plan: only additions.
2. Keys. Keep a copy on the Mac: it is the fast way back.
```
umask 077; D=$(mktemp -d)
node aws/scripts/new-keys.mjs "$D" seat-a-keypair seat-b-keypair        # prints the two PUBLIC addresses
cp "$D/seat-a-keypair" ~/leanmig/keys/stack-rw-devnet/aws-seat-a.json; cp "$D/seat-b-keypair" ~/leanmig/keys/stack-rw-devnet/aws-seat-b.json
```
3. In `devnet.tfvars`, then `tofu -chdir=aws/devnet apply -var-file=devnet.tfvars`:
```
seat_image = "ghcr.io/dcccrypto/percolator-devnet-one@sha256:<seat digest>"
seats      = { a = { pubkey = "<A>" }, b = { pubkey = "<B>" } }
budget_usd = 80        # about 52 a month with the seats; 60 would warn every month
```
4. Secrets (a Helius key of its own per seat if there is one to make: then a spent key stops one seat, not both), then **2 devnet SOL to each seat address** (a seat uses about 0.045 a day):
```
for s in a b; do cp ~/.config/percolator-helius/gateway-devnet.http "$D/seat-$s-rpc-urls"; done
aws/scripts/put-secrets.sh "$D" && rm -rf "$D"
```
5. `seats = { a = { pubkey = "<A>", run = true }, b = { pubkey = "<B>", run = true } }`, apply. They stand by and sign nothing. `aws logs tail /percolator-devnet/seat-a --follow --region eu-west-2` (and `seat-b`) for 15 minutes. All of these, else `run = false`:
   - `PFP START ... keyIdx=standby`, `PFP STANDBY`;
   - `PFP SOURCE kind=pool ok=true` and `kind=jupiter-v3 ok=true` (the first ~20 s after a start are `ok=false`: the pool average is warming up);
   - `PFP DRYRUN` names every market the Mac posts, prices within a few tenths of a percent of the Mac's (`push/run/health-p0.json`);
   - no `ALERT devnet-one`, few `PFP SKIP`, no run of `HTTP 429` / `403`.
6. `live = true` on both seats, apply. Each makes its lookup table, its first transaction on chain: `PFP LUT ready`. They still post nothing (not in the set).

## B. Change the set (admin, on the Mac; two steps, about a day each)
The set takes one pending key at a time and a new key waits 216,000 slots (about 24 h). In this order there are **three live keys all the time**. The tool is `percolator-oracle-keeper` branch `aws/seat-standby-1225` (#600); without `--send` it only simulates and prints.
```
cd <checkout of that branch>; pnpm install --frozen-lockfile
M=~/leanmig/svc/lean-devnet2/stack-manifest.public.json; K=~/leanmig/keys/stack-rw-devnet/push-admin.json
npx tsx scripts/push-set.ts show --manifest $M                 # must be: 3 live keys, 0 ErU5.., 1 5zKb.., 2 F3Hi.., nothing pending
# day 0: propose seat a at the free index 3. Nothing else changes.
npx tsx scripts/push-set.ts add  --manifest $M --admin $K --idx 3 --key <A> [--send]
# day 1: seat a in, Mac p2 out, seat b proposed: ONE transaction
npx tsx scripts/push-set.ts swap --manifest $M --admin $K --out 2 --expect <A> --next-idx 2 --next-key <B> [--send]
# day 2: seat b in, Mac p1 out
npx tsx scripts/push-set.ts swap --manifest $M --admin $K --out 1 --expect <B> [--send]
```
After each swap: the seat logs `PFP SEATED` and `PFP LAND` within a minute; `show` says 3 live keys. Then stop the Mac pusher that lost its place (`launchctl bootout gui/$(id -u)/com.percolator.pushfeed2-p2`, later `-p1`) and take it off whatever tops up or watches it. A pending key lapses after 7 days: then `cancel`, `add` again.

**The proof that it was worth it** (after day 2): stop Mac p0 for 5 minutes. Prices must go on (a `PFP LAND` on both seats, markets not stale in the app). Start p0 again.

## Way back
| When | Steps | Time |
|---|---|---|
| Before the first swap | `push-set.ts cancel --send`; `run = false`, apply. Nothing on chain changed | 2 min |
| One seat is bad | Nothing is urgent: the other seat and p0 still make two. Fix it, one seat at a time (`image` of the seat) | - |
| Both seats bad, Mac fine (AWS account, Region, sources refused from AWS): **prices have stopped** | `run = false` on both (if AWS answers; else stop nothing, a twin post is skipped by the program). On the Mac run the seat keys: in `push/`, keep `pusher-2.json` aside, copy `aws-seat-a.json` to `pusher-2.json` (and `-b` to `pusher-1.json`) under `keys/stack-rw-devnet`, start them again (`launchctl bootstrap gui/$(id -u) push/plists/com.percolator.pushfeed2-p2.plist`, and `-p1`). No chain change | 2 min |
| Move the seats home for good | The same three commands with the Mac's old keys as the new ones (`add --idx 1 --key 5zKb..`, then `swap --out <index of seat> --expect ...`), restore the key files | 2 days, no gap |

## What a user has with the Mac off (read in code, not tried)
- **Stops:** new positions and adding to them on pool markets, and instant closes: the price servers (`devnet-price-1..3`) are on the Mac and there is no other order path. History and charts until the app points at the AWS indexer (step 4 of the first part).
- **Works, with the AWS keeper live and these seats:** launching a market (no trading on it yet), closing by wallet in two presses ("Close with your wallet", then "Finish it myself" about 25 s later), deposit to an existing account, withdraw; liquidations and forced closes go on.
- **With the AWS keeper DRY:** marks move only when a user's own transaction cranks; nobody is liquidated.
- **Lost:** the guard keeper (a second pair of hands), and the price set's guardian key, which is only on the Mac: keep a copy elsewhere to pause or remove a key without it.

## Cost a month, USD, without VAT (730 h; London list prices of 10 Dec)
| Item, per seat | USD |
|---|---:|
| Fargate ARM 0.25 vCPU at 0.03725 an hour | 6.80 |
| 1 GB at 0.00409 per GB-hour | 2.99 |
| 1 public IPv4 | 3.65 |
| **One seat / both** | **13.44 / 26.88** |

With the running task (23 to 25) about **50 to 52**. Logs about 1 GB a month for both, inside the free 5 GB (**assumed**). Devnet SOL about 1.3 a seat a month; Helius up to about 3 M credits a seat a month (**assumed**).

## What only a real start proves
Jupiter (keyless) and the two free mainnet nodes answer from AWS addresses, and keep answering for days; Helius from AWS; 0.25 vCPU and 1 GB are enough; posts from London land inside the 75-slot window beside the Mac's; the websocket wake; a restarted seat (empty disk) finds every feed again and how long that takes; the alarms arrive.
