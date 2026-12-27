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

# price seats, DRY (live is not set): robot, orders feed and price server each. The public names stay on the Mac until step W7
seats = {
  a = { pubkey = "5zKbWgq1dotkTrSeS6NBNEPWK5PMsnfmTHsGMoqtmtj2", moved_key = true, tunnel = true, run = true, image = "ghcr.io/dcccrypto/percolator-devnet-one@sha256:3ac5f8c994be3aaa1235eb2851ecb63197cb84e1e4c417aeba3f688a13f8fd51" }
  b = { pubkey = "F3Hi7takka81FwyDXwdWEko7ohobfGZrr5h2Vnu7JjyC", moved_key = true, tunnel = true, run = true, image = "ghcr.io/dcccrypto/percolator-devnet-one@sha256:3ac5f8c994be3aaa1235eb2851ecb63197cb84e1e4c417aeba3f688a13f8fd51" }
}
snap_url = "https://percolator-test-build.vercel.app/api/lean/snapshot"
