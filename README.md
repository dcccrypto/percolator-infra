# percolator-infra
Hosting for the Percolator Lean stack: one compose file per host, one deploy workflow for devnet and mainnet, the keeper lease arbiter.
- `hosts/` compose + per-environment config (no secrets), inventory, public stack manifests
- `scripts/` bootstrap a host, deploy (all hosts / one host), restore the indexer DB, lease status
- `arbiter/` Cloudflare Worker + Durable Object that decides which keeper host may sign (docs/LEASE-DESIGN.md)
- `docs/RUNBOOK.md` deploy, roll back, rotate keys, restore, failover
- `aws/` devnet on AWS Fargate in London (OpenTofu, applied by hand): README, cost, cut-over runbook
