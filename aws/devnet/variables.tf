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
  default = 75 # main task about 23 USD, the rest about 2; price seats come later (RUNBOOK.md)
}
variable "alert_email" {
  type        = string
  default     = null
  sensitive   = true
  description = "gets the alarms and the budget alert. Put it in local.auto.tfvars (git-ignored), not in the repo."
}
