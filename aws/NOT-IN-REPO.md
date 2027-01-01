# What the devnet stack needs that is not in this repository

For whoever builds it again or takes it over. Names only: no value and no path of a key. The operator keeps a list with the paths outside the repository.
Held against `devnet/devnet.tfvars` on 1 Jan 2027; the cloud accounts themselves were not read for this page.

## In the AWS account (London)
| What | Name | How it comes back |
|---|---|---|
| State of `devnet` | bucket `percolator-devnet-tofu-<account id>`, key `devnet/tofu.tfstate` | `bootstrap` makes the bucket; the state itself only by importing each resource |
| Main task: six SecureString parameters under `/percolator-devnet/` | `keeper-keypair`, `rpc-urls`, `saver-rpc-url`, `tunnel-token`, `limits-token`, `helper-keypair` | `scripts/put-secrets.sh` |
| Each seat (`k` = `a`, `b`): six more | `seat-k-keypair`, `-rpc-urls`, `-ws-key`, `-pool-key-1`, `-pool-key-3`, `-tunnel-token` | `scripts/put-secrets.sh` |
| The database copy | bucket `percolator-devnet-indexer-<account id>`, path `indexer_copy` | the indexer can read trades and events from the chain again only as far as its nodes and its page limit reach; past price minutes are only in a copy |
| Each seat's two disks (`keep`, `copy`) | the robot's list of who has a place, and what the price server has answered | the list: `RUNBOOK.md`, "The list" |
| Alarm and budget mail | the address in `local.auto.tfvars` | apply, then confirm the subscription by its mail |
| Service quota | Fargate On-Demand vCPU in London: 1.5 or more | Service Quotas |
| A login as account admin | the CLI profile `percolator` | the account's owner |

## In the checkout that applies (git-ignored)
| File | What |
|---|---|
| `devnet/local.auto.tfvars` | `account_id`, `alert_email` |
| `devnet/.step-journal.json` | what was applied before the last step; `step.py back` reads it |
| `devnet/.ecs-journal.jsonl` | the task definitions of before each `ecs.py` change, for use by hand |
| the local state of `bootstrap` (in the checkout that ran it) | if lost, the state bucket has to be imported again (not tried) |

## Outside AWS
| Where | What |
|---|---|
| Cloudflare, zone `percolator.trade` | tunnel `devnet-aws`: `devnet-indexer-aws` -> `http://127.0.0.1:8791`, `devnet-limits` -> `http://127.0.0.1:24880`. A tunnel for each seat: `devnet-price-2` -> seat a, port 24852; `devnet-price-3` -> seat b, port 24853. The Mac's tunnel. The DNS records, and the API token with which `step.py` moves one |
| Vercel (the site) | `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` (the value of `limits-token`), and the app's indexer URL |
| GitHub | the package `percolator-devnet-one` can be pulled without a login |
| RPC provider (Helius) | the account and plan that the keys in the parameters come from |

## The Mac (the third home)
None of it is in this repository: the price robot and order server of key 0, the Mac's saver and helper and their keys, the jobs that take a seat's place,
the price set's admin and guardian keys, and the scripts `mac-off.sh` and `stop-all.sh` (`RUNBOOK-failures.md`).
