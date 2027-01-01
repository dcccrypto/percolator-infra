# Devnet on AWS, London only (eu-west-2): one image

Three Fargate tasks (ARM, 0.5 vCPU and 2 GB each), each with one container of `images/devnet-one`, for the stack the devnet test site runs (rewritten Core, closed dex): the main task and two price seats. No inbound rule, no NAT gateway, load balancer or RDS. `RUNBOOK.md`: switch on and way back. `RUNBOOK-failures.md`: a seat, the Mac or the login fails. `NOT-IN-REPO.md`: what is needed and is not here.

## Inside the main task
| Process | What | Restarted when | Stops |
|---|---|---|---|
| gateway | rpc-gateway, the only HTTP path to the RPC; keyed endpoint first, except account lists (Helius devnet leaves some out: put together from both) | it ends, or `/health` fails 4 times | last |
| saver | keeps the pools' money; signs (`keeper = "saver"`, `live`) | it ends, its health file is 1 min old, or it has not looked for 1 min (2 min grace) | first |
| outsider | signs nothing; says whether the savers do their work | it ends, or its health file is 1 min old (2 min grace) | first |
| helper | first prices, empty markets, owners' closes on the chain, ended markets, fees; signs with its own key (`helper`, `helper_live`) | it ends, or its health file is 5 min old (3 min grace) | first |
| restore | database from S3 before anything writes | until it succeeds once | - |
| indexer | lean indexer, fast orders | it ends, stops answering, or has had no finished pass for 30 min. Never while in its first pass, reading history or catching up | second |
| limits | the site's store for its limits (`limits_store`) | it ends, or `/health` fails 3 times | second |
| litestream | copies the database to S3 (10 s behind, 7 days) | it ends | third |
| tunnel | cloudflared, only with a token | it ends | first |
| pusher | Pyth BTC, SOL, ETH: **off** (`pyth_pusher`) | it ends, or its health file is 10 min old | first |
| pushfeed | long-tail pusher: **off** (`longtail_pushers`) | it ends | first |

- `supervisor.mjs`: each restarts alone with 1 to 60 s backoff; a new copy starts only after the old one has exited.
- The ECS health check reads the supervisor's heartbeat only, so one crashing process never replaces the task. The supervisor logs `ALERT devnet-one ...` and a CloudWatch alarm e-mails it. Other alarms: no task for 5 minutes, memory above 85%.
- A replaced task starts with an empty disk: the database comes back from S3.

## Price seats (`seats.tf`; `devnet.tfvars` has both, running and signing)
Two more tasks of the same image (`ROLE=seat`: gateway, node shim, price robot, orders feed, price server, tunnel), each in its own zone with its own key, parameters, log and two alarms, for two of the three long-tail price seats. Own image pin, one seat changed after the other. `RUNBOOK.md`, "Price seats": the set change, the way back, what a user keeps without the Mac, cost.

## Two keepers (the Mac's and this one)
This section and the credit table describe `keeper = "launch"`. `devnet.tfvars` now names `saver`, with a helper beside it: `RUNBOOK-second-keeper.md`.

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
- SSM Parameter Store **SecureString** under `/percolator-devnet/`. The least is `keeper-keypair` and `rpc-urls`; the committed `devnet.tfvars` asks for 18 in all, seats included (`NOT-IN-REPO.md`). Each switch adds its own: `tunnel-token`, `indexer-ws-url`, `pusher-keypair` + `hermes-key`, `sentry-dsn`, `pushfeed-keypair`, `saver-rpc-url`, `limits-token`, `helper-keypair`, and six for each seat. ECS does not start a task while a parameter of a switch that is on is missing.
- ECS reads them with this task's execution role, which may read exactly those. They reach the supervisor as environment variables, are written to 0400 files, one directory and one user per process, and are removed from what children get. Not in the image, the task definition, the OpenTofu state or the logs.
- Refused by plan and container: a key of the Mac (but for a price key that a seat takes over by `moved_key`), any admin, funder or upgrade key of the manifest, one key for keeper and pusher. The container also refuses one key for any two processes and a key other than the address in `devnet.tfvars`.
- A url with a key in its query or path is refused as a plain setting (`gw_upstreams`, `keeper_ws_url`, `pushfeed_env`).
- Limit of one container: processes are separated by Linux users, not containers. Root inside would see every key.

## Size and cost of the main task a month, USD, without VAT (730 h)
All three tasks: `RUNBOOK.md`, cost.

0.5 vCPU / 2 GB: today gateway, keeper and indexer hold about 0.8 GB together on the Mac and used about 3% of one core (**measured** over 53 min, 3 markets with positions; not on Graviton). `memory = 4096` if the memory alarm fires.

| Item | USD |
|---|---:|
| Fargate ARM 0.5 vCPU at 0.03725 an hour | 13.60 |
| Fargate ARM 2 GB at 0.00409 per GB-hour | 5.97 |
| 1 public IPv4 at 0.005 an hour | 3.65 |
| S3: the database copy, requests and storage (billed for 31 Dec: about 0.26 a day) | about 8 |
| Parameter Store, KMS, logs, alarms, e-mail, budget, data out (free tiers) | 0.00 |
| **Total** | **about 31** (with 4 GB about 37) |

Prices: AWS public price list for eu-west-2 published 10 Dec 2026. The budget alert is at 75 USD for the whole stack (`budget_usd`).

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
`node --test images/devnet-one/*.test.mjs`, `images/devnet-one/smoke.sh <image>` (CI, ARM runner), `scripts/tofu-test.sh` (mocked provider, about 10 GB of memory), `scripts/destroy-refused.sh`, `scripts/offline-plan.sh`, `scripts/mutants.py`. CI runs all of them and never applies.
