# Devnet on AWS, London only (eu-west-2)

Three Fargate tasks (ARM), each with its own public IP and no inbound rule. No NAT gateway, load balancer or RDS.

| Task | Zone | Containers |
|---|---|---|
| `keeper-a` | 2a | keeper (relay, rc, crank, liquidator), Pyth pusher, rpc-gateway |
| `keeper-b` | 2b | the same with its own keys, plus the chain monitor and the conservation job |
| `indexer` | 2a | indexer, rpc-gateway, cloudflared, Litestream |

- **Two keepers, both always active, no lease.** Each has its own key, takeover portfolio and gateway. `apply` changes A first and waits until it is healthy before it touches B.
- **Indexer storage: SQLite on the task's disk, copied to S3 by Litestream (10 s behind, 7 days of history).** SQLite's write-ahead log does not work on a network filesystem ([sqlite.org/wal.html](https://www.sqlite.org/wal.html)), which rules out EFS. The Lean indexer has no Postgres support, and RDS would add 16 USD a month for a 10 MB database that can be rebuilt from the chain.
- **Secrets:** one Secrets Manager secret per task. Only a short init container receives the values; it writes them as 0400 files that only the right container can see. OpenTofu never sees a value. No KMS: the keeper on `ops/v22-fresh-keeper-1106` cannot sign with it.
- **Restarts:** a crashed container restarts in place and keeps its files. A keeper is replaced only when it stops writing its health file, never because a feed or the RPC is slow.
- **Alerts:** the monitor posts to Discord. CloudWatch e-mails when a task is missing for 5 minutes.
- Logs are kept 14 days.

`RUNBOOK.md`: cut-over, going back, operations. Checks without AWS: `scripts/test-init.sh`, `scripts/offline-plan.sh`, `scripts/mutants.py`, and in `devnet/` `tofu test -var-file=devnet.tfvars -var-file=tests/running.tfvars -var account_id=000000000000`. CI runs these and never applies.

## Cost a month (AWS price list for eu-west-2 of 10 Dec 2026, 730 h, without VAT)
| Item | USD |
|---|---:|
| keeper-a, 0.25 vCPU / 2 GB | 12.77 |
| keeper-b, 0.25 vCPU / 2 GB | 12.77 |
| indexer, 0.25 vCPU / 1 GB | 9.78 |
| 3 public IPv4 addresses | 10.95 |
| 3 secrets | 1.20 |
| S3 (1 GB and 100,000 writes, assumed) | 0.55 |
| Logs (about 1 GB, assumed), 6 alarms, e-mail, data out: inside the always-free amounts | 0.00 |
| **Total** | **48.03** |
