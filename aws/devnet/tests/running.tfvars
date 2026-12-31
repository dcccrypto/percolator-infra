# test values: a running, signing task with no switch on (public made-up addresses).
# devnet.tfvars records what is applied, and the tests are read on top of it: every switch that the record may flip is set here again.
run              = true
live             = true
image            = "ghcr.io/dcccrypto/percolator-devnet-one@sha256:0000000000000000000000000000000000000000000000000000000000000000"
keeper_pubkey    = "E5W7TWXFGL32ZryuJNEGCa4bEb4LyhtN2ouQ8s4kQ8hd"
pusher_pubkey    = "DdPgeMUwWteU7rQF7XqehhrSmoWs2vE7hV8JkBUuhKDy"
tunnel           = false
indexer_own_key  = false
pyth_pusher      = false
alert_email      = "alerts@example.invalid"
keeper           = "launch"
longtail_pushers = false
limits_store     = false
helper           = false
helper_live      = false
helper_pubkey    = ""
seat_cpu         = 256
