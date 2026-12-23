# Public values only. account_id and alert_email go into local.auto.tfvars (git-ignored).
run = { a = false, b = false, indexer = false }

# REPLACE: arm64 digests, see "What must exist first" in aws/RUNBOOK.md
keeper_image      = { a = "ghcr.io/dcccrypto/percolator-lean-keeper:REPLACE", b = "ghcr.io/dcccrypto/percolator-lean-keeper:REPLACE" }
gateway_image     = "ghcr.io/dcccrypto/percolator-rpc-gateway:REPLACE"
indexer_image     = "ghcr.io/dcccrypto/percolator-lean-indexer:REPLACE"
monitor_image     = "ghcr.io/dcccrypto/percolator-lean-monitor:REPLACE"
cloudflared_image = "cloudflare/cloudflared:2026.12.2@sha256:1984c699f48667554b8249e4f4953bf3d217ec20a9f6974a3770fb79712087e4"
litestream_image  = "litestream/litestream:0.5.21@sha256:6b1f965e3f8d6bc6b8b6664f956526b340e10b5f7ae04dc2b51c9cbce097d1a1"

# New keys, made for AWS (runbook step 3). The Mac's keys stay on the Mac.
host = {
  a = {
    fee_payer      = "REPLACE"
    liq_portfolios = []
    rpc_upstreams  = "https://api.devnet.solana.com;rate=1.9"
  }
  b = {
    fee_payer      = "REPLACE"
    liq_portfolios = []
    rpc_upstreams  = "https://api.devnet.solana.com;rate=1.9"
  }
}
indexer_rpc_upstreams = "https://api.devnet.solana.com;rate=1.9"

# same values as the Mac keeper on 23 Dec, except LEAN_RC_POLL_MS: 60 s per host, so two hosts together equal today's 30 s
keeper_env = {
  LEAN_PRICE_SOURCE      = "pyth"
  LEAN_DISCOVERY         = "dex"
  LEAN_DISCOVER_MAX      = "4"
  LEAN_RELAY_POLL_MS     = "2000"
  LEAN_RELAY_CONCURRENCY = "8"
  LEAN_RC_POLL_MS        = "60000"
  LEAN_CONFIRM_POLL_MS   = "3000"
}
pusher_env = {
  PUSH_FEEDS    = "BTC,SOL,ETH"
  PUSH_EVERY_MS = "30000"
}
program_id         = "ELSn3t5badMariYPY9TLsKzTtEiu65EyvhCBxZNAyeDT"
public_indexer_url = "https://devnet-indexer.percolator.trade"
