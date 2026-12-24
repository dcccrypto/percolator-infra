# Devnet on AWS, London only (eu-west-2): one container

One Fargate task (ARM, 0.5 vCPU, 4 GB) with **one container**, `images/devnet-one`, for the new (rewritten Core) stack. No inbound rule, no NAT gateway, load balancer or RDS. `RUNBOOK.md`: switch on and way back.

## Inside the container
| Process | What | Restarted when | Stops |
|---|---|---|---|
| gateway | rpc-gateway, the only HTTP path to the RPC | it ends, or `/health` fails 4 times | last |
| keeper | rewrite keeper (finds markets on chain) | it ends, or its health file is 3 min old (5 min grace) | first |
| pusher | Pyth BTC, SOL, ETH | it ends, or its health file is 10 min old | first |
| restore | database from S3 before anything writes | until it succeeds once | - |
| indexer | waits for `restore` and the gateway | it ends, stops answering, or has had no finished pass for 30 min. **Never while it is in its first pass, reading history or catching up** | second |
| litestream | copies the database to S3 (10 s behind, 7 days) | it ends | third |
| tunnel | cloudflared | it ends | first |
| pushfeed | long-tail pusher, **off** | - | - |

- `supervisor.mjs`: each restarts alone with 1 to 60 s backoff; a new copy starts only after the old one has exited.
- The ECS health check reads the supervisor's heartbeat only, so a slow indexer or one crashing process never replaces the task. Because ECS cannot see a dead process inside one container, the supervisor logs `ALERT devnet-one ...` and a CloudWatch alarm e-mails it. Other alarms: no task for 5 minutes, memory above 85%.
- ALERT also for: 3 restarts in an hour, a restart by the liveness check, a keeper reporting a fault for 10 minutes, 10 pusher failures in a row, an indexer not up to date for 60 minutes. A hung first pass or history read is therefore never restarted: a person decides.
- The database bucket keeps overwritten and deleted objects for 7 days (versioning).
- A replaced task starts with an empty disk: the database comes back from S3; the keeper's takeover journal does not.

## Keys
- SSM Parameter Store **SecureString**, four names under `/percolator-devnet/`: `keeper-keypair`, `pusher-keypair`, `hermes-key`, `tunnel-token`. ECS reads them at start with this task's execution role, which may read exactly those. No other role made here can; an account admin always can. The container's own role can only use the database bucket.
- They reach the supervisor as environment variables, are written to 0400 files, one directory and one user per process, and are removed from what children get. Not in the image, the task definition, the OpenTofu state or the logs (output is redacted too).
- Refused twice (plan and container): a key of the Mac, one key for two processes, any admin, funder or upgrade key of the manifest, and a key other than the address in `devnet.tfvars`. Upgrade, guardian and admin keys never go to AWS.
- Limit of one container: processes are separated by Linux users, not by containers. Code running as root in the container would see every key. The indexer shares its user with litestream, so it could use the database credentials (old versions survive a delete).
- The guardian key is not named in the manifest; only the expected-address check catches it. Before long-tail pushers are ever turned on, add the Mac's PushFeed keys to `mac_pubkeys`.

| Store | 4 secrets a month |
|---|---:|
| **Parameter Store, standard SecureString, AWS-managed KMS key** | **0.00** (chosen) |
| Secrets Manager (0.40 each) | 1.60 |

## Cost a month, USD, without VAT (730 h)
| Item | USD | Source |
|---|---:|---|
| Fargate ARM 0.5 vCPU at 0.03725 an hour | 13.60 | [1] |
| Fargate ARM 4 GB at 0.00409 per GB-hour | 11.94 | [1] |
| 1 public IPv4 at 0.005 an hour | 3.65 | [2] |
| S3: 1 GB and one upload every 10 s all month (upper bound, **assumed**) | 0 to 1.42 | [3] |
| Parameter Store (standard: no charge), KMS decrypts (20,000 free) | 0.00 | [4] [5] |
| Logs about 0.1 GB (measured rate on the Mac, **assumed** for AWS; 5 GB free), 3 alarms and 1 metric (10 free each), e-mail, budget, data out (100 GB free) | 0.00 | [6] |
| **Total** | **29.19 to 30.61** | with 20% VAT up to 36.73; a 100 USD credit lasts about 3 months |

Other sizes: 0.5 vCPU / 2 GB 24.63; 0.25 / 2 GB 17.84; 1 / 4 GB 44.20. Measured on a Mac the processes use about 0.7 GB together, so 2 GB would probably do: change `memory` after watching the real task.

Sources: AWS public price list for eu-west-2, published 10 Dec 2026, from `https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/<service>/current/eu-west-2/index.csv`: [1] AmazonECS, [2] AmazonVPC, [3] AmazonS3, [5] awskms. [4] https://aws.amazon.com/systems-manager/pricing/ (read 24 Dec). [6] the always-free amounts at https://aws.amazon.com/free/ (not re-read for this table).

## What only a real start can prove
1. The task starts on Fargate ARM: image pull, Parameter Store values arriving, the roles, the dropped capabilities.
2. Litestream writes and restores on real S3 with the task role (CI does it with a file instead).
3. The free devnet RPC accepts our rate from an AWS address, and the websocket from there.
4. The tunnel connects and `/health` is reachable through Cloudflare.
5. 0.5 vCPU is enough (first start of four Node processes, keeper round time).
6. Hermes answers the pusher with our key from AWS; transactions land with `live = true`.
7. How long the keeper is away when the task is replaced, and that ECS replaces a failed one.
8. The alarms and the budget e-mail arrive.

## Checks without AWS
`node --test images/devnet-one/*.test.mjs`, `images/devnet-one/smoke.sh <image>` (CI, ARM runner), in `devnet/`: `tofu test -var-file=devnet.tfvars -var-file=tests/running.tfvars -var account_id=000000000000`, then `scripts/offline-plan.sh` and `scripts/mutants.py`. CI runs all of them and never applies.
