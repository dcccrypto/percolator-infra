# Tests and the mock plan only: every task on, made-up digests, the Mac's PUBLIC addresses as stand-ins for the keys AWS will get.
run           = { a = true, b = true, indexer = true }
keeper_image  = { a = "ghcr.io/x/keeper@sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", b = "ghcr.io/x/keeper@sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" }
gateway_image = "ghcr.io/x/gateway@sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"
indexer_image = "ghcr.io/x/indexer@sha256:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc"
monitor_image = "ghcr.io/x/monitor@sha256:dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd"
host = {
  a = { fee_payer = "CvSivycoF6LGmpqtuhb7FwUBRwHE1E56dZrHpNo4riYE", liq_portfolios = ["E5W7TWXFGL32ZryuJNEGCa4bEb4LyhtN2ouQ8s4kQ8hd"], rpc_upstreams = "https://api.devnet.solana.com;rate=1.9" }
  b = { fee_payer = "7E8WKNgm12bJ9BPxYXzAf5rUWx5Xzjqa4SssfEmvAN28", liq_portfolios = ["DdPgeMUwWteU7rQF7XqehhrSmoWs2vE7hV8JkBUuhKDy"], rpc_upstreams = "https://api.devnet.solana.com;rate=1.9" }
}
