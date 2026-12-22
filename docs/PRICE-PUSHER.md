# First-party price pusher: design (v22-infra, 22 Dec 2026)

Most markets get their price from OUR pushers, not Pyth (Khubair, 21 Dec). The pusher is core oracle infrastructure, as critical as the keeper.
This doc sets the requirements and the shape. Venue picks and rate limits come from the providers lane. The on-chain write target waits on a decision
(NEEDS-KHUBAIR 3: Switchboard on-demand feed vs a new FeedRelay "authority push" source type). The service is therefore built as source adapters → guard → writer adapter.

## 1. Sources per market (config, not code)
`hosts/pusher/markets.<env>.json`: per market, a tier and a list of sources. Each source has a venue, a symbol/pool, a weight of 1 and a timeout.
| tier | sources (minimum) | examples (candidates, verify ToS/limits in the providers lane) |
|---|---|---|
| major (BTC, ETH, SOL) | Pyth Hermes + >= 2 CEX tickers | Coinbase Exchange, Kraken (already in spot-source.ts), OKX / Bybit |
| mid | >= 2 CEX + 1 on-chain DEX pool | CEX tickers + Orca Whirlpool / Raydium CLMM pool read via our RPC |
| long-tail | >= 2 on-chain pools on different venues + 1 aggregator cross-check | Raydium / Meteora DLMM / Orca pools; Jupiter price API as a cross-check only |
On-chain pool reads use our own RPC (2 providers, failover). They need no third-party API key and have no ToS exposure. Their weakness is manipulation, which the TWAP and smoothing below cover.

## 2. Combining (generalises SpotGuard, keeper src/lean/vendor/percolator-cli/lean/spot-source.ts)
- Per reading: finite, inside the market bounds, venue timestamp younger than maxSourceAge, not frozen longer than stuckMs. DEX pools use a TWAP over >= 60 s (observation ring or our own sampled median), never the instantaneous price.
- Quorum: at least Q valid readings (majors and mid Q=2, long-tail Q=2 pools) that agree within agreeBps of their median. Price = median of the agreeing readings. A reading outside the band is dropped and raises a divergence counter.
- Jump confirm, mark-gap sanity and HOLD (bounded by maxHoldMs and holdDriftBps) as in SpotGuard. With no quorum and no valid hold, NOTHING is pushed: the feed goes stale on chain, and the market's maxSourceAge makes it fail closed (stale = no trading against a guessed price).
- The anti-manipulation EWMA / move clamp for long-tail stays ON CHAIN (FeedRelay smoothing). The pusher does not smooth twice.

## 3. Redundancy (>= 2 independent pushers, no conflicting writes)
- Two pusher instances on the two hosts (different companies/regions, same as the keeper). Each uses a different primary RPC provider and fetches its sources independently.
- One writer per feed group, through the same lease arbiter (lease `<env>/pusher-<group>`), with a hot standby.
- Takeover gap. If the target rejects stale writes (a strictly increasing publish time / sequence, like Switchboard on-demand or the cross-cluster `observation_sequence`), a write from the old leader that lands late is harmless. The standby can then write as soon as it holds the lease, with no drain: gap = lease TTL (15 s). Without that on-chain check the full drain applies (about 100 s), which is too long for prices. So the on-chain target MUST enforce a monotonic publish time. This is a requirement on the NEEDS-KHUBAIR 3 decision.
- Pyth majors keep the existing active-active pusher (identical Pyth-signed data, no conflict).

## 4. Latency budget (per push)
Source fetch in parallel, at most 1 s (per-source timeout 800 ms, slow sources dropped) → guard under 5 ms → sign + send → landed within 2 slots (priority fee from a recent-fee percentile).
Push cadence per tier: major 2-5 s (or on a move > X bps), mid 10 s, long-tail 20-30 s (smoothing makes faster pushes pointless). Heartbeat push at maxSourceAge/2 even without a move.

## 5. Source outage handling
- One source down: the quorum still holds if there are >= Q others; otherwise the market goes to HOLD (bounded), then to no push (stale on chain). The alert fires at the first drop below Q.
- A venue rate-limits (HTTP 429): per-venue backoff. A shared cache per host stops the instances for many markets from multiplying requests (one fetch per venue per symbol per cadence).
- Our RPC down (DEX reads + sends): failover across the 2 RPC providers (existing rpc-failover.ts).

## 6. Signing key custody
A dedicated pusher key per environment, never the keeper key. It holds only fee SOL plus a low top-up. A balance alert fires below N days of fees.
- Devnet: GitHub Environment secret → 0400 file (as for the keeper).
- Mainnet: KMS signer (RUNBOOK "Key custody"), which enforces the lease fence. The price authority on chain is the feed/relay PDA or the Switchboard oracle key, so a stolen pusher key can at worst write prices inside the on-chain clamp, and the clamp plus smoothing bound the damage. Rotation = add the new key to the feed's allowed writers, deploy, remove the old one.

## 7. Monitoring (for v22-observability; per market)
| metric | alert |
|---|---|
| on-chain price age (chain clock - publish time) | > 2x cadence: warn; > maxSourceAge: page |
| valid sources / quorum | below Q: warn; HOLD > 60 s: page |
| source divergence (max pairwise bps among valid readings) | > agreeBps for 3 pushes: warn (manipulation or a bad venue) |
| pusher leader per group | none > 30 s or two leaders: page |
| push success rate / landed latency | success < 95 % over 5 min: warn |
| payer balance | < 7 days of fees: warn; < 1 day: page |
The pusher exposes these at `:8081/health` (JSON) and in a metrics line per push.

## 8. Build order (portable now)
1. N-source guard (extend SpotGuard to N with a quorum) + venue adapters (CEX tickers, DEX pool TWAP via RPC) + per-market config + metrics. All unit-tested with recorded fixtures, with no chain writes.
2. Writer adapter interface (`write(market, price, publishTime)`): a dry-run writer now, the real writer once NEEDS-KHUBAIR 3 is decided.
3. Lease-gated single writer per group, using the existing lease agent (`pusher-leased` role) with drain = 0 only when the target is monotonic.
4. Devnet soak against the soak lane's markets (they own markets; we only read until the source type exists).
