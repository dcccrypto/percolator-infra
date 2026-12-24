# Public values only. account_id and alert_email go into local.auto.tfvars (git-ignored).
run  = false
live = false

# REPLACE (runbook): the digest of the published image, the two NEW public keys and the takeover portfolios of the new keeper key
image          = "ghcr.io/dcccrypto/percolator-devnet-one:REPLACE"
keeper_pubkey  = "REPLACE"
pusher_pubkey  = "REPLACE"
liq_portfolios = []

# as the Mac's gateway (24 Dec)
gw_upstreams   = "https://api.devnet.solana.com;rate=1.9|https://solana-devnet.api.onfinality.io/public;rate=0.3;labels=monitor,indexer,sampler,bot,probe"
indexer_ws_url = "wss://api.devnet.solana.com"

# long-tail prices: off. The new stack cannot read PushFeed prices yet.
longtail_pushers = false
