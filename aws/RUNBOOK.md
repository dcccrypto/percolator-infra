# Devnet on AWS London, one image: switch on and way back

For the operator, on the Mac mini, from the repo root. AWS steps need AWS CLI v2 and OpenTofu signed in as an account admin; region eu-west-2. CI does none of this.
Nothing on the Mac is stopped or changed by the main task: the Mac's keeper keeps running beside the AWS one (own keys).

## Before (once)
- Merge to `main`: CI publishes `ghcr.io/dcccrypto/percolator-devnet-one` and prints the digest in the run summary. `docker logout ghcr.io; docker manifest inspect <image>@<digest>` (or an anonymous pull) must work; if not, make the package public.
- The manifest is still today's: `cmp hosts/manifest/devnet2/stack-manifest.public.json <the closed dex manifest of the test site>`. If not: copy it over and merge (no new image needed, it travels in the task definition).
- Cloudflare is done: tunnel `devnet-aws`, `devnet-indexer-aws.percolator.trade` -> `http://127.0.0.1:8791`.

## Switch on
**1. Account.** Service Quotas: Fargate On-Demand vCPU in London at least 1.5 (three tasks of 0.5). Delete or raise an older 10 USD budget alert (this stack makes its own at 75 USD).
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

**5. Sign (later, after the keeper's review).** `live = true`, apply. Look up the keeper address on chain. If it loses far more than expected or an ALERT stays: **Stop signing**, below.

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

## One command per step (aws/scripts/step.py)
From the checkout that applies (`local.auto.tfvars` and the tofu backend there). The script fetches its own short login from the
profile `percolator` (`STEP_PROFILE`; empty: use the environment as it is) and again when little is left; if it says to sign in again, do that. The script brings the code to
`origin/main`, keeps what was applied, edits `devnet.tfvars`, and applies only a plan that changes what the step changes. Then it reads the logs.
Exit 0 done, 2 refused (nothing applied), 3 a check failed. **Way back of the last step: `aws/scripts/step.py back`.** Commit `devnet.tfvars` after a step, as before.

| Command | What | It checks | Takes |
|---|---|---|---|
| `aws/scripts/step.py plan` | nothing: what an apply would change (expected: nothing) | | 2 min |
| `... seats-image sha256:<d>` | both seats on a new image; the main task is not touched | each robot starts, each price server answers, no ALERT | 10 to 15 min |
| `... keeper-image sha256:<d>` | the main task on a new image (indexer and limit store away about 5 min) | saver and outsider report | 10 to 15 min |
| `... keeper-live` | the saver signs | `"mode":"live"` | 10 min |
| `... indexer-new sha256:<d> lean-<8 hex>.sqlite` | an image with a new indexer, on a new copy of its database (below) | the indexer listens, saver and outsider report | 15 min |
| `... manifest` | the stack manifest of the switch, to the main task and both seats (all replaced) | robots and saver report | 15 min |
| `... price-live a` (then `b`) | the seat's robot posts. The Mac's robot keeps running: the program takes either | a post lands | 10 min |
| `... orders-live a` (then `b`) | the seat's price server takes over the Mac's: stops the Mac's server, applies, moves the DNS name | `peers=2`, then the public name answers; **then place one test order** | 15 to 20 min |

**When both seats sign orders (`orders_live`), a change of the price server's version is not one command.** `seats-image` never restarts both seats at
once: seat a is replaced, ECS settles, then seat b. Servers of different versions may sign nothing together while every page stays green (percolator-lean#104
from ad7f195e does not sign with the ones before). So: first the Mac's server on the new version (the two old seats still fill), then `seats-image`.
While seat a restarts, **no order opens or closes through the servers** (about 1 to 1.5 minutes: ECS on 28 Dec started a new task 31 to 33 s after the
old one stopped, then the server reads its markets; a close on the chain works all the time); while b restarts, the Mac and a fill. The apply stops b
about 45 s before ECS calls a steady, so it does not wait for a server that answers. If a seat does not come up, keep one rule: **the Mac's server runs
the version of the AWS seat that is up and answering** (a not up: the Mac back to the old version at once; if the apply then brings b up on the new
one: the Mac to the new one again). Way back after a good change: the Mac's server first, then `step.py back`.

A merged change of the seats' alarm words or of `watch_pubkeys` (the keys the outsider watches) has no step of its own: the next step applies it with
its own change (the main task may be replaced once). `plan` alone only refuses and names it.

`orders-live` changes the Mac (peers of server 1 by public names; that seat's server and the local servers watch disabled) and the DNS record, and `back` puts all of it back.

## A new indexer that can not read the old database (percolator-indexer#597 from 992f0aaf)
It opens only a file it made itself. So it gets a new copy in the bucket, full before the switch; the copy of now stays as it is.
The image runs the indexer's `init` after the restore and before Litestream: it makes the marked file where nothing lies, leaves a restored one alone,
and refuses anything else (then neither Litestream nor the indexer starts).
The name is `lean-<first 8 of the indexer head>.sqlite`. Never write to, or delete, an older copy.
1. **Long before:** the new indexer fills a new file on the Mac, beside the running one, on its own port (20 to 85 minutes; it grows). Wait for `/ready`,
   and keep it running until step 3 (a stopped one lacks the newest trades and is refused).
2. Litestream 0.5.21 (the image's) once: download from its release, check against `checksums.txt`, `export SEED_LITESTREAM=/path/litestream`.
3. From the checkout that applies, just before the step: `aws/scripts/seed-indexer.py lean-<8 hex>.sqlite /path/filled.sqlite` (the file may be in use).
   It takes the prices from before the file's own first minute out of the current copy, refuses a file that lacks one of its trades, uploads, and reads the upload back. It must say `SEEDED`.
4. At once: `aws/scripts/step.py indexer-new sha256:<d> lean-<8 hex>.sqlite`. The indexer is away some minutes, then reads what happened since step 3.
   Prices of the minutes between step 3 and the restart are not in the new copy.
5. Look: `/ready`, and as many trades as before or more.

**Way back: `step.py back`** (image and copy together; the old copy is as of the switch and is read on from the chain). After step 4, `keeper-image`
is refused: an older indexer would write into the new file.
`indexer-new` reads the image's labels and refuses one whose indexer is not the head in the name. Another image with the same indexer: `indexer-new` with the same name.
After a `back`, the same step with the same name works again (no new seed): that copy is read on from where it stopped, without the prices in between.

## Way back
| What | Steps | Time |
|---|---|---|
| Stop signing | `run = false` first, then the three steps below | 2 min |
| Site | app's indexer URL back to the Mac's, redeploy | 5 min |
| Stop the cost | `run = false`, apply | 2 min |
| Remove all | `run = false`; take out the two `prevent_destroy` lines (`devnet/seats.tf`, `devnet/main.tf`: with them a destroy plan is refused); S3 console, **Empty** `percolator-devnet-indexer-<id>` (all versions); `tofu -chdir=aws/devnet destroy -var-file=devnet.tfvars`; delete the `/percolator-devnet/*` parameters | 15 min |

**Stop signing, in this order.** A failed deployment rolls back to the last good one, which may be the one that signs, so `live = false` alone is not enough.
1. `run = false` (the main task), or `run = false` on the seat; apply. Nothing signs now.
2. `live = false` (a seat: `live` / `orders_live = false`), still with `run = false`; apply.
3. `run = true`; apply. See `"mode":"dry"` (saver), `keeper mode: DRY` (launch keeper), `mode=dryrun` (seat robot), `peers=0` (seat price server). Any live line: `run = false` again.
For the main task step 1 stops the indexer too, for some minutes.

## Operations
- **Any change replaces the task** (old stops first): a few minutes without that task.
- **ALERT e-mail:** `aws logs tail /percolator-devnet/one --since 30m --region eu-west-2 | grep ALERT` names the process (seats: `/percolator-devnet/seat-a`, `seat-b`).
- **Rotate a secret:** only the changed file in a new `$D`, `put-secrets.sh "$D"`, `rm -rf "$D"`, then `aws ecs update-service --region eu-west-2 --cluster percolator-devnet --service percolator-devnet-one --force-new-deployment`.
- **New code:** the `*_SHA` in `.github/workflows/images.yml`, merge, new digest in `image`, apply.
- **Own indexer key:** file `indexer-ws-url` (the full `wss://` url), `indexer_own_key = true`.
- **Pyth pusher** (only if Pyth stops sponsoring its devnet feeds): `new-keys.mjs "$D" pusher-keypair`, file `hermes-key`, `pyth_pusher = true`, `pusher_pubkey`, fund it.

# Price seats and the saver: the test exchange goes on with the Mac off

All of it runs from the one image. Everything starts DRY and goes live by one setting each.

| Setting (`devnet.tfvars`) | What it does | Back |
|---|---|---|
| `keeper = "saver"` | the main task runs the saver and the outsider of keeper#612 instead of the launch keeper (parameter `saver-rpc-url`: the saver's first node, and the outsider's too) | `"launch"`, apply; if it signs: **Stop signing** first |
| `live = true` | the main task's keeper signs | `run = false` first: **Stop signing** |
| `seats = { a = {...}, b = {...} }` | a price seat each: robot, orders feed, price server, tunnel (task, zone, key, parameters, alarms of its own) | `run = false` |
| seat `live = true` | that seat's robot posts prices | `run = false` first: **Stop signing** |
| seat `orders_live = true` | that seat's price server joins the other two and signs fills | `run = false` first: **Stop signing** |
| seat `tunnel = true` | its cloudflared runs (parameter `seat-<k>-tunnel-token`); the public name is pointed at it in Cloudflare | point the name back |

A price and an order fill both need **2 of the 3 keys** of the price set. Seat a holds the set's key 1, seat b key 2, the Mac keeps key 0, so any two of the three homes are enough.
With `moved_key = true` a seat takes over the Mac's key (no change on chain); that key is then in two places.

```
image = "ghcr.io/dcccrypto/percolator-devnet-one@sha256:<digest>"
seats = {
  a = { pubkey = "5zKbWgq1dotkTrSeS6NBNEPWK5PMsnfmTHsGMoqtmtj2", moved_key = true, tunnel = true, run = true },
  b = { pubkey = "F3Hi7takka81FwyDXwdWEko7ohobfGZrr5h2Vnu7JjyC", moved_key = true, tunnel = true, run = true },
}
```
Parameters of a seat: `seat-<k>-keypair`, `-rpc-urls`, `-ws-key`, `-pool-key-1`, `-pool-key-3`, `-tunnel-token` (see `scripts/put-secrets.sh`). For a moved key:
`SEAT_TAKES_OVER="<the two addresses>" aws/scripts/put-secrets.sh DIR`.

## What a seat keeps (two small disks of its own)
A new task starts with an empty disk, so each seat has two EFS file systems, `keep` and `copy`, that only its own task reaches. On them: the robot's list of who has a
place (and its copies), and what the price server has already answered. No key. **Never take a seat out of `seats` to stop it** (that asks to delete its disks, and the plan is refused): `run = false`.

**The list.** A robot that has no list and finds half the places or more taken does not start: exit 3, `PFP ALERT kind=no_list`, and the seat's ALERT e-mail
("it has no list of who has a place"). The other two homes go on. To give it one, in this order until one works:
1. `seats.a.list_from = "/keep/user-feeds.json.copy"`, apply: the log says `PFP LIST from=... places=... leftWithout=...`. It takes the file, sends nothing, stops.
2. The same with `list_from = "/copy/user-feeds.json"` (the second disk, up to an hour older).
3. Take `list_from` out and apply: the robot runs. About 5 minutes each step.

**Moving a key from the Mac** (first start of a seat): the disks are empty. With fewer than half of the places taken the robot gives all of them places by itself,
as today. From half on it would not start: then its list has to be put on the disk first; ask before moving a seat in that state.

**Watched from outside.** `.github/workflows/outside-watch.yml` asks the three price servers, the AWS indexer and the wallets every 10 minutes (no secret).
GitHub mails a failed run to who last changed its schedule. It speaks when the Mac and AWS are both silent.

## Cost a month, USD, without VAT (730 h; London list prices of 10 Dec)
| Item | USD |
|---|---:|
| Main task: Fargate ARM 0.5 vCPU, 2 GB, 1 public IPv4 | 23.22 |
| One seat, the same size (`seat_cpu = 512`) | 23.22 |
| Two seats | 46.44 |
| Seats' disks (four, a few KB each) | under 0.10 |
| S3: the database copy, requests and storage (billed for 31 Dec: about 0.26 a day) | about 8 |
| Logs, parameters, alarms (free tiers) | 0.00 |
| **All** | **about 78** |

The budget alert is at 75 (`budget_usd`), below this total.
