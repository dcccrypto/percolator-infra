# Devnet on AWS, London only (eu-west-2): one container

One Fargate task (ARM, 0.5 vCPU, 2 GB) with **one container**, `images/devnet-one`, for the stack the devnet test site runs (rewritten Core, closed dex). No inbound rule, no NAT gateway, load balancer or RDS. `RUNBOOK.md`: switch on and way back. `RUNBOOK-failures.md`: a seat, the Mac or the login fails.

## Inside the container
| Process | What | Restarted when | Stops |
|---|---|---|---|
| gateway | rpc-gateway, the only HTTP path to the RPC; keyed endpoint first, except account lists (Helius devnet leaves some out: put together from both) | it ends, or `/health` fails 4 times | last |
| keeper | launch keeper (finds markets on chain; no portfolio, no money of ours, no journal) | it ends, or its health file is 3 min old (5 min grace) | first |
| restore | database from S3 before anything writes | until it succeeds once | - |
| indexer | lean indexer, fast orders | it ends, stops answering, or has had no finished pass for 30 min. Never while in its first pass, reading history or catching up | second |
| litestream | copies the database to S3 (a file a minute, about 70 s behind while uploads succeed; 7 days). A stop uploads the rest first | it ends | third |
| tunnel | cloudflared, only with a token | it ends | first |
| pusher | Pyth BTC, SOL, ETH: **off** (`pyth_pusher`) | it ends, or its health file is 10 min old | first |
| pushfeed | long-tail pusher: **off** (`longtail_pushers`) | it ends | first |

- `supervisor.mjs`: each restarts alone with 1 to 60 s backoff; a new copy starts only after the old one has exited.
- The ECS health check reads the supervisor's heartbeat only, so one crashing process never replaces the task. The supervisor logs `ALERT devnet-one ...` and a CloudWatch alarm e-mails it. Other alarms: no task for 5 minutes, memory above 85%.
- A replaced task starts with an empty disk: the database comes back from S3.

## Price seats (`seats.tf`, off until `seats` is set)
Two more small tasks of the same image (`ROLE=seat`: gateway and pusher only), each in its own zone with its own key, parameters, log and two alarms, for two of the three long-tail price seats. Own image pin, one seat changed after the other. `RUNBOOK.md`, "Price seats": the set change, the way back, what a user keeps without the Mac, cost.

## Two keepers (the Mac's and this one)
Both use their own key, share no state, and send only permissionless instructions that the program refuses or ignores the second time.
- The Mac's is told of price changes by websocket and moves the mark at once, then closes in its rounds (1 to 5 s).
- This one has no websocket (`keeper_ws_url = "off"`): it reads in rounds at the same pace, so it finds most prices already moved and sends little. If both send, a price crank costs a second devnet fee; a second closing is refused in simulation (no fee) or fails on chain (fee).
- If the Mac dies this one goes on alone, seconds slower on a price.

| Helius credits a month (1 per call, `getProgramAccounts` 10) | about |
|---|---:|
| One launch keeper, from the Mac's counts: 27 requests/min of its 240 (**measured**, 3 markets with positions) | 1.8 M |
| Indexer (**upper bound** from the Mac gateway's counts) and the two websockets (**assumed**) | 2 M |
| **AWS task** (of 100 M in the Business plan) | **4 M at most** |
| Mac's keeper beside it | 1.8 M |

## Keys
- SSM Parameter Store **SecureString** under `/percolator-devnet/`. The least is `keeper-keypair` and `rpc-urls`; the committed `devnet.tfvars` has `tunnel = true`, so it also needs `tunnel-token`. Each switch adds its own: `tunnel-token`, `indexer-ws-url`, `pusher-keypair` + `hermes-key`, `sentry-dsn`, `pushfeed-keypair`. ECS does not start a task while a parameter of a switch that is on is missing.
- ECS reads them with this task's execution role, which may read exactly those. They reach the supervisor as environment variables, are written to 0400 files, one directory and one user per process, and are removed from what children get. Not in the image, the task definition, the OpenTofu state or the logs.
- Refused by plan and container: a key of the Mac, any admin, funder or upgrade key of the manifest, one key for keeper and pusher. The container also refuses one key for any two processes and a key other than the address in `devnet.tfvars`.
- A url with a key in its query or path is refused as a plain setting (`gw_upstreams`, `keeper_ws_url`, `pushfeed_env`).
- Limit of one container: processes are separated by Linux users, not containers. Root inside would see every key.

## Size and cost a month, USD, without VAT (730 h)
0.5 vCPU / 2 GB: today gateway, keeper and indexer hold about 0.8 GB together on the Mac and used about 3% of one core (**measured** over 53 min, 3 markets with positions; not on Graviton). `memory = 4096` if the memory alarm fires.

| Item | USD |
|---|---:|
| Fargate ARM 0.5 vCPU at 0.03725 an hour | 13.60 |
| Fargate ARM 2 GB at 0.00409 per GB-hour | 5.97 |
| 1 public IPv4 at 0.005 an hour | 3.65 |
| S3: the database copy, about 3,200 uploads and 900 listings a day (**estimate**, below), and 1 GB | about 0.70 |
| Parameter Store, KMS, logs, alarms, e-mail, budget, data out (free tiers) | 0.00 |
| **Total** | **about 23.90** (with 4 GB about 29.90) |

Prices: AWS public price list for eu-west-2 published 10 Dec 2026. The budget alert stays at 60 USD.

## The database copy (`devnet/config/litestream.yml.tftpl`)
Litestream's database monitor makes one file each `monitor-interval`, and one more after a checkpoint. Every file is one upload. `sync-interval` only waits before it sends them, so it does not change their number. Each compaction level adds its own files and listings.

Requests a day at 0.0053 USD per 1,000 (PUT and LIST), for a database that changes all the time. The first row is what the account was billed for 31 Dec; the others are **estimates** from the code of 0.5.21 and from `rehearse/dbcopy.py`.

| monitor-interval, compaction levels | uploads | listings | USD a day | newest writes a killed task can lose |
|---|---:|---:|---:|---|
| 1 s (default), 30 s / 5 m / 1 h | 36,854 | 8,746 | 0.24 | about 11 s |
| 10 s, 30 s / 5 m / 1 h | 13,300 | 8,700 | 0.12 | about 20 s |
| 60 s, 30 s / 5 m / 1 h | 4,600 | 5,500 | 0.054 | about 70 s |
| 120 s, 30 s / 5 m / 1 h | 2,500 | 3,200 | 0.030 | about 130 s |
| **60 s, 5 m / 1 h / 6 h (set)** | **3,200** | **900** | **0.022** | about 70 s |

A killed task's successor reads trades and events again from the chain, from where the restored file stops. Price samples (the minute candles) come from live account reads: the minutes without a task, and what the copy had not yet got, stay empty. Funding sums are not lost (the chain's accumulators are sums). A task that is stopped (every deploy) uploads the rest first. After a failed sync Litestream waits one interval more, then twice that, so with a bucket that refuses the copy falls further behind than at 1 s.

Kept: a snapshot a day for 7 days (`snapshot.retention`), and what the copy deletes stays 7 days more as old versions. A copy that an `indexer-new` left behind is not touched by any of that: nothing removes it.

## What only a real start can prove
1. The task starts on Fargate ARM: image pull, Parameter Store values arriving, the roles, the dropped capabilities.
2. Litestream writes and restores on real S3 with the task role (CI does it with a file).
3. Helius accepts the key from AWS, over HTTP and websocket; the keeper finds the markets and seats.
4. The tunnel connects and `/health` is reachable through Cloudflare.
5. 0.5 vCPU and 2 GB are enough, including the indexer's first read of the history.
6. The two keepers side by side: how much the second one sends; transactions land with `live = true`.
7. How long the keeper is away when the task is replaced, and that ECS replaces a failed one.
8. The alarms and the budget e-mail arrive.

## Checks without AWS
`node --test images/devnet-one/*.test.mjs`, `images/devnet-one/smoke.sh <image>` (CI, ARM runner), `tofu -chdir=devnet test -var-file=devnet.tfvars -var-file=tests/running.tfvars -var account_id=000000000000` (mocked provider), `scripts/offline-plan.sh`, `scripts/mutants.py`. CI runs all of them and never applies.
