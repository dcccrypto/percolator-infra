# Public values only. account_id and alert_email go into local.auto.tfvars (git-ignored).
run  = true
live = false # DRY until the orchestrator says otherwise: the keeper watches and signs nothing

# REPLACE (runbook): the digest of the published image and the NEW public key of the AWS keeper
image         = "ghcr.io/dcccrypto/percolator-devnet-one@sha256:46d686538e76a10a9d73e0fa0a053699142a4162489b12a909f9baf4cf1d5efc"
keeper_pubkey = "BcHFvpdhvtvnnXhfaEJzbpoDeVfkqX3kighUbXk5uHaA"

tunnel           = true  # parameter tunnel-token (tunnel devnet-aws -> 127.0.0.1:8791)
indexer_own_key  = false # true with parameter indexer-ws-url
pyth_pusher      = false
longtail_pushers = false

# as the Mac's gateway (25 Dec)
gw_upstreams = "https://api.devnet.solana.com;rate=1.9"

keeper = "saver" # saver and outsider, dry while live = false
