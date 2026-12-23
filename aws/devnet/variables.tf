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

# phase switches: false = the resources exist, no task runs (and Fargate costs nothing)
variable "run" {
  type        = map(bool)
  default     = { a = false, b = false, indexer = false }
  description = "which tasks run: a, b (keeper hosts), indexer"
  validation {
    condition     = toset(keys(var.run)) == toset(["a", "b", "indexer"])
    error_message = "keys: a, b, indexer"
  }
}

# full references with digest. The keeper image is per host so that a new release goes to A first, then to B.
variable "keeper_image" { type = map(string) }
variable "gateway_image" { type = string }
variable "indexer_image" { type = string }
variable "monitor_image" { type = string }
variable "cloudflared_image" { type = string }
variable "litestream_image" { type = string }

variable "host" {
  type = map(object({
    fee_payer      = string       # public key of this host's keeper key
    liq_portfolios = list(string) # takeover portfolios owned by that key
    rpc_upstreams  = string       # keyless endpoints of the gateway, in order; keyed ones go into the secret
  }))
  description = "a and b: everything that must differ between the two keeper hosts (public values only)"
  validation {
    condition     = toset(keys(var.host)) == toset(["a", "b"])
    error_message = "keys: a, b"
  }
}
variable "indexer_rpc_upstreams" { type = string }
variable "keeper_env" {
  type        = map(string)
  description = "settings shared by both keepers"
}
variable "pusher_env" { type = map(string) }
variable "program_id" { type = string }
variable "public_indexer_url" { type = string }

variable "keeper_cpu" {
  type    = number
  default = 256
}
variable "keeper_memory" {
  type    = number
  default = 2048
}
variable "indexer_cpu" {
  type    = number
  default = 256
}
variable "indexer_memory" {
  type    = number
  default = 1024
}
variable "log_days" {
  type    = number
  default = 14
  validation {
    condition     = contains([1, 3, 5, 7, 14], var.log_days)
    error_message = "devnet keeps logs for at most 14 days"
  }
}
variable "alert_email" {
  type        = string
  default     = null
  sensitive   = true
  description = "gets the AWS-side alarms (a task is down, memory). Put it in local.auto.tfvars (git-ignored), not in the repo."
}
