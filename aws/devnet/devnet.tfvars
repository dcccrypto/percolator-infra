# What RUNS since 31 Dec 2026, 05:07Z, put there by ecs.py without tofu. `ecs.py file-check` compares this file with it (RUNBOOK-ecs.md).
# Public values only. account_id and alert_email go into local.auto.tfvars (git-ignored).
run  = true
live = true # the saver signs since 29 Dec 10:06Z (step.py keeper-live)

# REPLACE (runbook): the digest of the published image and the NEW public key of the AWS keeper
image         = "ghcr.io/dcccrypto/percolator-devnet-one@sha256:c57e40bc473420119c590e2cfd1e5835c8d63b8a10081f16a65e41ef59ad8c0a"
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

# the helper beside the Mac's, with a key of its own; signs since 31 Dec 04:05Z
helper        = true
helper_pubkey = "CgnbFAdC9JtS2w14uypH9BJ4hSAzv3K1CcHWeDLgLH7k"
helper_live   = true

# price seats: robot, orders feed and price server each. Both robots and both servers SIGN since 31 Dec, and the Mac's with these keys are off:
# with live = false or orders_live = false here nobody has the key, and with two of them away nothing is priced or filled
seat_cpu = 512 # 0.25 vCPU does not carry 8 orders a second (RUNBOOK-ecs.md)
seats = {
  a = { pubkey = "5zKbWgq1dotkTrSeS6NBNEPWK5PMsnfmTHsGMoqtmtj2", moved_key = true, tunnel = true, run = true, live = true, orders_live = true, image = "ghcr.io/dcccrypto/percolator-devnet-one@sha256:c57e40bc473420119c590e2cfd1e5835c8d63b8a10081f16a65e41ef59ad8c0a" }
  b = { pubkey = "F3Hi7takka81FwyDXwdWEko7ohobfGZrr5h2Vnu7JjyC", moved_key = true, tunnel = true, run = true, live = true, orders_live = true, image = "ghcr.io/dcccrypto/percolator-devnet-one@sha256:c57e40bc473420119c590e2cfd1e5835c8d63b8a10081f16a65e41ef59ad8c0a" }
}
snap_url     = "https://percolator-test-build.vercel.app/api/lean/snapshot"
pushfeed_env = { PFP_FIRST_FEEDS = "5UcfsGyBRSYqseGD9RAp4hYYgSG1dNM531ndEKUxrkNG,MKFK4WFYh5b3Eutap26jV5X7iqvHrzanXBViaHwdJ6o,EWJM3rzhjTHWTAPW1CUJyGeZftYDj4UYrHF7N8Tiekfu,6KyHeZCVkJPbPWtvAukmEMoM9RH9GLLJ7q7f689kiJj7,85mUVMA8D7qPXBGthoKbZgPL4PXXpYJ2iQm2mGieqhBc,6tYNStYBWRC19dKzcFGGBarQhoVL8c436M1ZnaB28jk,FbZt5FWpiXPTJ63CViKNttRNfAnsgJAufWDmYLG1PnuE,GRizpQtDbhiSfMpzfP7nyh7oEiH7qJXrR4UEB2YRKmpY,H5EfYyxowzvT1XY5DMG95yQrHVtWK2ggK2xSLEpuNuTx,3wdPA9nF6gvSBb22NxP2TttjcuVCbadspDUjcZbta36e" }
indexer_copy = "lean-b99be257.sqlite"
