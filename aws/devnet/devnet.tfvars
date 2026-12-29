# Public values only. account_id and alert_email go into local.auto.tfvars (git-ignored).
run  = true
live = false # DRY until the orchestrator says otherwise: the keeper watches and signs nothing

# REPLACE (runbook): the digest of the published image and the NEW public key of the AWS keeper
image         = "ghcr.io/dcccrypto/percolator-devnet-one@sha256:8db3def9ed2a19a2d2b55df6984772e9d95e902edbb5afd5be76b83d9e7f035f"
keeper_pubkey = "BcHFvpdhvtvnnXhfaEJzbpoDeVfkqX3kighUbXk5uHaA"
watch_pubkeys = ["HzXi7byo6QtTGPcf4bHCb6qaP5GiVfm5sanKxCcRf912", "4ztqXPi1cURA2EoK7LJpjE88m236kxynLDvkRxRXGjcU"] # the Mac's saver and helper (closed dex)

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
  a = { pubkey = "5zKbWgq1dotkTrSeS6NBNEPWK5PMsnfmTHsGMoqtmtj2", moved_key = true, tunnel = true, run = true, image = "ghcr.io/dcccrypto/percolator-devnet-one@sha256:866de7a0e5f35271141fb0e6d2734dd9244f3b7a60f15297a29a829a1f50ae91" }
  b = { pubkey = "F3Hi7takka81FwyDXwdWEko7ohobfGZrr5h2Vnu7JjyC", moved_key = true, tunnel = true, run = true, image = "ghcr.io/dcccrypto/percolator-devnet-one@sha256:866de7a0e5f35271141fb0e6d2734dd9244f3b7a60f15297a29a829a1f50ae91" }
}
snap_url     = "https://percolator-test-build.vercel.app/api/lean/snapshot"
pushfeed_env = { PFP_FIRST_FEEDS = "5UcfsGyBRSYqseGD9RAp4hYYgSG1dNM531ndEKUxrkNG,MKFK4WFYh5b3Eutap26jV5X7iqvHrzanXBViaHwdJ6o,EWJM3rzhjTHWTAPW1CUJyGeZftYDj4UYrHF7N8Tiekfu,6KyHeZCVkJPbPWtvAukmEMoM9RH9GLLJ7q7f689kiJj7,85mUVMA8D7qPXBGthoKbZgPL4PXXpYJ2iQm2mGieqhBc,6tYNStYBWRC19dKzcFGGBarQhoVL8c436M1ZnaB28jk,FbZt5FWpiXPTJ63CViKNttRNfAnsgJAufWDmYLG1PnuE,GRizpQtDbhiSfMpzfP7nyh7oEiH7qJXrR4UEB2YRKmpY,H5EfYyxowzvT1XY5DMG95yQrHVtWK2ggK2xSLEpuNuTx,3wdPA9nF6gvSBb22NxP2TttjcuVCbadspDUjcZbta36e" }
indexer_copy = "lean-b99be257.sqlite"
