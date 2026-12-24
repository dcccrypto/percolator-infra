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

# phase switches. run=false: everything exists, no task runs (Fargate costs nothing). live=false: the keeper and the pusher run DRY and sign nothing.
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
variable "pusher_pubkey" { type = string }
variable "liq_portfolios" {
  type        = list(string)
  description = "takeover portfolios owned by the AWS keeper key"
}
# public addresses of the Mac's signing keys and of its takeover portfolios: none may appear on AWS
variable "mac_pubkeys" {
  type = list(string)
  default = [
    "CaRitkB3TRkZJoPuRbSYm5ChqBriDU1W3pqXBXwBnpBd",
    "CvSivycoF6LGmpqtuhb7FwUBRwHE1E56dZrHpNo4riYE",
    "7E8WKNgm12bJ9BPxYXzAf5rUWx5Xzjqa4SssfEmvAN28",
    "B8WKsN9shHtSMZ4fmuGP5F8cqGtfz7wahxK2yD7KtDYc",
  ]
  validation {
    condition     = length(var.mac_pubkeys) > 0
    error_message = "name the Mac's keys: without them nothing stops one from being used twice"
  }
}
variable "mac_portfolios" {
  type    = list(string)
  default = ["A8BcdWSqiNZUGG3beLsAPF76PppcrUN9giXMVa1r4zKz", "AYdZdUVwzRhgKD5hBUkcWtKo7fjrbkSdPanAcxA9Uxah"]
}

variable "gw_upstreams" {
  type        = string
  description = "keyless RPC endpoints of the gateway, in order (the Mac's value)"
}
variable "indexer_ws_url" { type = string }
variable "keyed_rpc" {
  type    = bool
  default = false # true: the parameter rpc-urls holds keyed endpoints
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
}

# 0.5 vCPU allows 1 to 4 GB
variable "cpu" {
  type    = number
  default = 512
}
variable "memory" {
  type    = number
  default = 4096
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
  default = 60
}
variable "alert_email" {
  type        = string
  default     = null
  sensitive   = true
  description = "gets the alarms and the budget alert. Put it in local.auto.tfvars (git-ignored), not in the repo."
}
