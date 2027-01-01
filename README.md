# Percolator hosting

How the servers behind [devnet.percolator.trade](https://devnet.percolator.trade) are built and run: the keeper, the price servers and robots, the indexer. Percolator is an exchange for perpetual futures on Solana, written in [Lean](https://lean-lang.org) around [Toly's Percolator engine](https://github.com/aeyakovenko/percolator-lean).

**Not audited. It runs on devnet with test money only.**

## What is here

| Path | What it holds |
|---|---|
| [`aws/`](aws) | Devnet on AWS Fargate in London: [what runs in each task](aws/README.md), the run books, OpenTofu |
| [`images/`](images) | The container images. [`.github/workflows/images.yml`](.github/workflows/images.yml) names the commit of each repository that goes into them |
| [`hosts/manifest/`](hosts/manifest) | Public addresses of a deployment; devnet's is `devnet2/stack-manifest.public.json` |
| `hosts/`, `scripts/` | Compose files and per-environment settings (no secrets), host set-up and deploy scripts |
| `arbiter/` | Cloudflare Worker that decides which keeper host may sign, for the two-host compose setup ([design](docs/LEASE-DESIGN.md)) |
| [`docs/RUNBOOK.md`](docs/RUNBOOK.md) | Deploy, roll back, rotate keys, restore, fail over |

No keys or tokens are in this repository.

## Check it

Needs Node 22 or newer and git. Nothing to install, no account, no keys.

These are the tests of [`images/devnet-one`](images/devnet-one), the container devnet's robots and servers run in.

```bash
git clone https://github.com/dcccrypto/percolator-infra && cd percolator-infra
node --test 'images/devnet-one/*.test.mjs'
```

## The other repositories

| Repository | What it is | Branch devnet runs |
|---|---|---|
| [percolator-lean](https://github.com/dcccrypto/percolator-lean/tree/rw/launch) | Programs and proofs | `rw/launch` |
| [percolator-launch](https://github.com/dcccrypto/percolator-launch/tree/longtail/ux-1226) | The website | `longtail/ux-1226` |
| [percolator-sdk](https://github.com/dcccrypto/percolator-sdk/tree/rw/core-rewrite/lean) | TypeScript client (`lean/`) | `rw/core-rewrite` |
| [percolator-oracle-keeper](https://github.com/dcccrypto/percolator-oracle-keeper/tree/rw/longtail-keeper) | Keeper, and [price robots](https://github.com/dcccrypto/percolator-oracle-keeper/tree/rw/feed-room-devnet) | `rw/longtail-keeper`, `rw/feed-room-devnet` |
| [percolator-indexer](https://github.com/dcccrypto/percolator-indexer/tree/idx/pool-closes) | Trade history and public data | `idx/pool-closes` |
| **percolator-infra** (here) | Hosting | `main` |

Devnet's servers run pinned commits of these branches (named in [`images.yml`](.github/workflows/images.yml)), so a branch can be ahead of what runs.

## Found a bug?

Thank you, please tell us. [Open an issue](https://github.com/dcccrypto/percolator-infra/issues) with what you did, what you expected and what you saw.

If it could lose someone money, or let someone do what they should not, please **report it privately** instead: [report a vulnerability](https://github.com/dcccrypto/percolator-launch/security/advisories/new). That one form covers the website, the programs and the servers.

## Licence

This repository has no licence file yet.
