# Public values only. account_id and alert_email go into local.auto.tfvars (git-ignored).
run  = true
live = false # DRY until the orchestrator says otherwise: the keeper watches and signs nothing

# REPLACE (runbook): the digest of the published image and the NEW public key of the AWS keeper
image         = "ghcr.io/dcccrypto/percolator-devnet-one@sha256:c1a45e334ff1523661f094ca219ed1d9716975f64a81d643ae91ad4cf1bc1fe2"
keeper_pubkey = "BcHFvpdhvtvnnXhfaEJzbpoDeVfkqX3kighUbXk5uHaA"

tunnel           = true  # parameter tunnel-token (tunnel devnet-aws -> 127.0.0.1:8791)
indexer_own_key  = false # true with parameter indexer-ws-url
pyth_pusher      = false
longtail_pushers = false

# as the Mac's gateway (25 Dec)
gw_upstreams = "https://api.devnet.solana.com;rate=1.9"

keeper       = "saver" # saver and outsider, dry while live = false
limits_store = true    # the site's shared limits, in place of Upstash
