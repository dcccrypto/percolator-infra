variable "account_id" {
  type = string
  validation {
    condition     = can(regex("^[0-9]{12}$", var.account_id))
    error_message = "12-digit AWS account id"
  }
}
variable "offline" {
  type        = bool
  default     = false
  description = "mock plan: fake credentials, no AWS call"
}
variable "azs" {
  type    = map(string)
  default = { a = "eu-west-2a", b = "eu-west-2b" }
  validation {
    condition     = alltrue([for z in values(var.azs) : can(regex("^eu-west-2[abc]$", z))]) && length(distinct(values(var.azs))) == 2 && toset(keys(var.azs)) == toset(["a", "b"])
    error_message = "two different zones of eu-west-2, keys a and b"
  }
}

# phase switches. run=false: everything exists, no task runs (Fargate costs nothing). live=false: the keeper (and a pusher) runs DRY and signs nothing.
variable "run" {
  type     = bool
  default  = false
  nullable = false
}
variable "live" {
  type     = bool
  default  = false
  nullable = false
}
variable "image" {
  type        = string
  description = "the one-container image, name@sha256:... (images/devnet-one)"
}

# the AWS keys are new ones made for AWS; these are their PUBLIC addresses
variable "keeper_pubkey" { type = string }
variable "pusher_pubkey" {
  type    = string
  default = "" # only with pyth_pusher
}

# what runs beside the keeper and the indexer. Each switch adds its parameters to what the task needs.
variable "tunnel" {
  type     = bool
  default  = false
  nullable = false # true: the parameter tunnel-token exists
}
variable "limits_store" {
  type        = bool
  default     = false
  nullable    = false
  description = "the site's store for its limits, in place of Upstash (images/devnet-one/limits.mjs); true: the parameter limits-token exists"
}
variable "indexer_own_key" {
  type     = bool
  default  = false
  nullable = false # true: the parameter indexer-ws-url holds the indexer's own keyed websocket url; false: it uses the gateway's key
}
variable "indexer_copy" {
  type     = string
  default  = "lean-rewrite.sqlite"
  nullable = false # where the indexer's database copy lies in the bucket. A new name leaves the old copy as it is (step.py indexer-new)
  validation {
    condition     = can(regex("^lean-(rewrite|[0-9a-f]{8})\\.sqlite$", var.indexer_copy))
    error_message = "indexer_copy is lean-rewrite.sqlite or lean-<8 hex>.sqlite"
  }
}
variable "pyth_pusher" {
  type     = bool
  default  = false
  nullable = false # the closed dex reads Pyth's sponsored devnet feeds: not needed
}

# which keeper the main task runs. "launch": the launch keeper (beside the one on the Mac). "saver": the saver and the outsider of keeper#612,
# which keep the pools' money and say whether savers do their work. live=false: either of them signs nothing.
variable "keeper" {
  type     = string
  default  = "launch"
  nullable = false
  validation {
    condition     = contains(["launch", "saver"], var.keeper)
    error_message = "launch or saver"
  }
}
variable "saver_keyed_node" {
  type     = bool
  default  = true
  nullable = false # true: the parameter saver-rpc-url holds a keyed devnet url that only the saver uses, as its first node
}
# the saver's own nodes (with the keyed one: at least three), and the outsider's, which should be others than the saver's where it can
variable "saver_nodes" {
  type    = list(string)
  default = ["https://devnet.rpcpool.com", "https://solana-devnet.api.onfinality.io/public"]
  validation {
    condition     = alltrue([for u in var.saver_nodes : startswith(u, "https://") && !can(regex("[?@]|api[-_]?key|[^/]/[A-Za-z0-9_-]{20,}", u))])
    error_message = "keyless https urls only: a key never goes into a setting"
  }
}
variable "outsider_nodes" {
  type    = list(string)
  default = ["https://api.devnet.solana.com", "https://devnet.rpcpool.com"]
  validation {
    condition     = length(var.outsider_nodes) >= 2 && alltrue([for u in var.outsider_nodes : startswith(u, "https://") && !can(regex("[?@]|api[-_]?key|[^/]/[A-Za-z0-9_-]{20,}", u))])
    error_message = "two keyless https urls or more"
  }
}
# the public addresses of the other keepers' keys (the Mac's saver and helper): the outsider counts what they and the AWS key do
variable "watch_pubkeys" {
  type    = list(string)
  default = []
}

# the helper of keeper#612 beside the Mac's, in the main task, with a key of its own (parameter helper-keypair). The saver already has one home here
# and one on the Mac; the helper (first prices, prices of empty markets, closes that owners ask for on the chain, fees) has only the Mac's.
variable "helper" {
  type     = bool
  default  = false
  nullable = false
}
variable "helper_pubkey" {
  type    = string
  default = "" # only with helper
}
variable "helper_live" {
  type     = bool
  default  = false
  nullable = false # false: the helper signs nothing, whatever `live` says
}
# further nodes for the helper after the task's gateway, keyless
variable "helper_nodes" {
  type    = list(string)
  default = ["https://api.devnet.solana.com"]
  validation {
    condition     = alltrue([for u in var.helper_nodes : startswith(u, "https://") && !can(regex("[?@]|api[-_]?key|[^/]/[A-Za-z0-9_-]{20,}", u))])
    error_message = "keyless https urls only: a key never goes into a setting"
  }
}
# requests a minute of each of its nodes, as the Mac's helper. An owner's close on the chain lives 150 slots (under a minute), and a look at a launch
# of 64 markets takes about 23 requests: with fewer than 120 a helper that is alone can miss one. They go through the keyed node, so they cost credits
# (at most about 5 million requests a month).
variable "helper_rpc_per_min" {
  type    = number
  default = 120
}

# the keepers elsewhere that the task misses when they are quiet, "role:name=address,..." (role saver or helper). Empty: no watch, no alarm.
# The AWS saver and helper are added by themselves.
variable "quiet_keepers" {
  type     = string
  default  = ""
  nullable = false
  validation {
    condition     = var.quiet_keepers == "" || can(regex("^(saver|helper):[a-z0-9-]{1,20}=[1-9A-HJ-NP-Za-km-z]{32,44}(,(saver|helper):[a-z0-9-]{1,20}=[1-9A-HJ-NP-Za-km-z]{32,44})*$", var.quiet_keepers))
    error_message = "role:name=address, role saver or helper, commas between"
  }
}

# the launch keeper on the Mac uses about 27 requests a minute of its 240
variable "keeper_rpc_per_min" {
  type    = number
  default = 240
}
variable "keeper_ws_url" {
  type    = string
  default = "off" # the second keeper finds a price in its next round, after the Mac's has moved the mark
  validation {
    condition     = var.keeper_ws_url == "off" || (startswith(var.keeper_ws_url, "wss://") && !can(regex("[?@]|[^/]/[A-Za-z0-9_-]{20,}", var.keeper_ws_url)))
    error_message = "off or a keyless wss:// url: a key never goes into a setting"
  }
}

# public addresses of the Mac's signing keys: none may appear on AWS
variable "mac_pubkeys" {
  type = list(string)
  default = [
    "CaRitkB3TRkZJoPuRbSYm5ChqBriDU1W3pqXBXwBnpBd",
    "CvSivycoF6LGmpqtuhb7FwUBRwHE1E56dZrHpNo4riYE",
    "7E8WKNgm12bJ9BPxYXzAf5rUWx5Xzjqa4SssfEmvAN28",
    "B8WKsN9shHtSMZ4fmuGP5F8cqGtfz7wahxK2yD7KtDYc",
    "EYuzNkhCuWmZGa8Vzh8HWZtrKRBZMXEjUPH4Pcjbp5aN", # the guard keeper of the closed dex
    "ErU5mjgtzsYMKA9bcAgmDZrSak6G2wqtLghDTcyZS4Wt", # long-tail pushers 0, 1, 2
    "5zKbWgq1dotkTrSeS6NBNEPWK5PMsnfmTHsGMoqtmtj2",
    "F3Hi7takka81FwyDXwdWEko7ohobfGZrr5h2Vnu7JjyC",
  ]
  validation {
    condition     = length(var.mac_pubkeys) > 0
    error_message = "name the Mac's keys: without them nothing stops one from being used twice"
  }
}
# the admin and the guardian of the PushFeed price set (PushRoot on chain): held on the Mac, never on a seat
variable "push_admin_pubkeys" {
  type = list(string)
  default = [
    "CybhmHCCfYaevK86jkNZx7mYaZLWAdZ67VRxSoo2U5E5",
    "892uruNC3UBK4qsztj5nKcD8HFh7HujYUbz8iBYvGQkJ",
  ]
}

# the price seats (seats.tf), keys "a" and "b": each is ONE home of one key of the price set, outside the Mac: price robot, orders feed and price
# server. a is the set's key 1, b its key 2 (the Mac keeps key 0). pubkey: that key's PUBLIC address. run=false: everything exists, no task.
# live=false: the robot reads and logs and signs nothing. orders_live=false: the price server has no other server to sign with. One setting each.
variable "seats" {
  type = map(object({
    pubkey      = string
    run         = optional(bool, false)
    live        = optional(bool, false)
    orders_live = optional(bool, false)
    # true: this seat signs with the key of a Mac price seat (one of movable_pubkeys). No change on chain; the Mac's copy of that seat stops.
    moved_key = optional(bool, false)
    tunnel    = optional(bool, false) # true: the parameter seat-<k>-tunnel-token exists
    image     = optional(string)      # this seat alone, to change one seat at a time; else image
    # only to give a robot that says it has no list one: the file to take it from ("/copy/user-feeds.json" or "/keep/user-feeds.json.copy").
    # The robot takes it and stops; take the setting out and apply again (runbook: the list)
    list_from = optional(string)
  }))
  default  = {}
  nullable = false
  validation {
    condition     = alltrue([for k in keys(var.seats) : contains(["a", "b"], k)])
    error_message = "two seats at most, a and b: the third is the Mac's"
  }
  validation {
    condition     = alltrue([for s in values(var.seats) : s.list_from == null || can(regex("^/(keep|copy)/[A-Za-z0-9._-]+$", s.list_from))])
    error_message = "list_from is a file on the seat's disks: /keep/... or /copy/..."
  }
}
# the keys of the price set on chain, in the set's order
variable "set_pubkeys" {
  type = list(string)
  default = [
    "ErU5mjgtzsYMKA9bcAgmDZrSak6G2wqtLghDTcyZS4Wt",
    "5zKbWgq1dotkTrSeS6NBNEPWK5PMsnfmTHsGMoqtmtj2",
    "F3Hi7takka81FwyDXwdWEko7ohobfGZrr5h2Vnu7JjyC",
  ]
  validation {
    condition     = length(var.set_pubkeys) == 3 && length(distinct(var.set_pubkeys)) == 3
    error_message = "three keys, in the set's order"
  }
}
# the Mac's price seats that may move here with their key (p1, p2; p0 stays, so that the two homes still differ). Every other Mac key stays refused.
variable "movable_pubkeys" {
  type = list(string)
  default = [
    "5zKbWgq1dotkTrSeS6NBNEPWK5PMsnfmTHsGMoqtmtj2",
    "F3Hi7takka81FwyDXwdWEko7ohobfGZrr5h2Vnu7JjyC",
  ]
}
# the three price servers' public names, in the set's order: where a LIVE server finds the other two
variable "orders_peers" {
  type    = list(string)
  default = ["wss://devnet-price-1.percolator.trade", "wss://devnet-price-2.percolator.trade", "wss://devnet-price-3.percolator.trade"]
  validation {
    condition     = length(var.orders_peers) == 3 && alltrue([for u in var.orders_peers : can(regex("^wss://[a-z0-9.-]+$", u))])
    error_message = "three keyless wss:// names, in the set's order"
  }
}
variable "snap_url" {
  type    = string
  default = "" # the app's cached lists (/api/lean/snapshot): the price server knows seats made before it started
}
# the three providers of the tokens' pools (keeper#610), as JSON, for the robot and for the orders feed. A keyed entry names its key by
# "key": "POOL_KEY_<n>" (the parameter seat-<k>-pool-key-<n>); the key itself is never in a setting. Calls a second are PER TASK (own address).
# Places 1 and 3 are both Helius, so place 3 says "sameOperator": Helius is trusted, and with Helius away there is no price.
variable "robot_providers" {
  type    = string
  default = <<-JSON
    [{"url":"https://mainnet.helius-rpc.com/","header":"x-api-key","key":"POOL_KEY_1"},
     {"url":"https://api.mainnet-beta.solana.com/","callsPerSecond":0.3},
     {"url":"https://mainnet.helius-rpc.com/","header":"x-api-key","key":"POOL_KEY_3","sameOperator":true}]
  JSON
  validation {
    condition     = can(jsondecode(var.robot_providers)) && !can(regex("[?@]|api-key=|keyFile", var.robot_providers))
    error_message = "a JSON list with no key in it"
  }
}
variable "feed_providers" {
  type    = string
  default = <<-JSON
    [{"url":"https://mainnet.helius-rpc.com/","header":"x-api-key","key":"POOL_KEY_1"},
     {"url":"https://api.mainnet-beta.solana.com/","callsPerSecond":0.6},
     {"url":"https://mainnet.helius-rpc.com/","header":"x-api-key","key":"POOL_KEY_3","sameOperator":true}]
  JSON
  validation {
    condition     = can(jsondecode(var.feed_providers)) && !can(regex("[?@]|api-key=|keyFile", var.feed_providers))
    error_message = "a JSON list with no key in it"
  }
}
variable "seat_cpu" {
  type    = number
  default = 256
}
variable "seat_memory" {
  type    = number
  default = 2048 # gateway, shim, robot, feed, price server and tunnel: about 0.8 GB on the Mac, and room for more sockets and tokens
}

variable "gw_upstreams" {
  type        = string
  description = "keyless RPC endpoints of the gateway, in order (the Mac's value); the keyed one comes from Parameter Store"
  validation {
    condition     = !can(regex("[?@]|api[-_]?key|[^/]/[A-Za-z0-9_-]{20,}", var.gw_upstreams))
    error_message = "keyless urls only: a key never goes into a setting"
  }
}
variable "sentry" {
  type    = bool
  default = false # true: the parameter sentry-dsn exists
}
variable "longtail_pushers" {
  type     = bool
  default  = false
  nullable = false
}
variable "pushfeed_pubkey" {
  type    = string
  default = ""
}
variable "pushfeed_env" {
  type    = map(string)
  default = {}
  validation {
    condition     = alltrue([for k in keys(var.pushfeed_env) : startswith(k, "PFP_") && !contains(["PFP_KEYPAIR", "PFP_RPC_URL", "PFP_EXPECT_GENESIS"], k)])
    error_message = "PFP_ settings only; the key, the RPC and the genesis hash are set by the container"
  }
  validation {
    condition     = alltrue([for v in values(var.pushfeed_env) : !can(regex("[?@]|api[-_]?key|[^/]/[A-Za-z0-9_-]{20,}", v))])
    error_message = "keyless urls only: a key never goes into a setting"
  }
}

# 0.5 vCPU allows 1 to 4 GB; they used about 3% of one Mac core together
variable "cpu" {
  type    = number
  default = 512
}
variable "memory" {
  type    = number
  default = 2048 # gateway, keeper and indexer together hold about 0.8 GB on the Mac
}
variable "log_days" {
  type    = number
  default = 14
  validation {
    condition     = contains([1, 3, 5, 7, 14], var.log_days)
    error_message = "devnet keeps logs for at most 14 days"
  }
}
variable "budget_usd" {
  type    = number
  default = 75 # under the total of about 78 USD: the main task and each price seat about 23, the database copy about 8 (RUNBOOK.md, cost)
}
variable "alert_email" {
  type        = string
  default     = null
  sensitive   = true
  description = "gets the alarms and the budget alert. Put it in local.auto.tfvars (git-ignored), not in the repo."
}
