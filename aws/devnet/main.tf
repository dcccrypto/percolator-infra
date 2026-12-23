locals {
  prefix   = "percolator-devnet"
  region   = "eu-west-2"
  manifest = file("${path.module}/../../hosts/manifest/devnet/stack-manifest.public.json")

  # each task has its own rpc-gateway on 127.0.0.1:8821, its own public IP and so its own free-RPC budget
  gateway = { for k, upstreams in { a = var.host["a"].rpc_upstreams, b = var.host["b"].rpc_upstreams, indexer = var.indexer_rpc_upstreams } : k => {
    image        = var.gateway_image
    environment  = { GW_PORT = "8821", GW_UPSTREAMS = upstreams, GW_UPSTREAM_FILE = "/run/secrets/rpc.urls" }
    secret_files = { "rpc.urls" = "rpc_urls" }
    health       = "fetch('http://127.0.0.1:8821/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
  } }

  # Alive = it answers, and its last finished pass is under 30 min old (or it is still in its first pass). Its own /health turns 503 after 5 min
  # without a finished pass, which a slow free RPC does by itself; restarting it then would only start the pass again.
  indexer_alive = "fetch('http://127.0.0.1:8791/health').then(r=>r.json()).then(h=>process.exit(h.lastPassAgeSec===null||h.lastPassAgeSec<1800?0:1)).catch(()=>process.exit(1))"
  # Alive = the relay keeper still writes its health file (every 5 s). A stale price feed or a slow RPC must NOT restart the keeper (it would
  # only add silence); the monitor alerts on those. First start: discovery takes 3-10 min, so 5 min of grace plus 10 failed checks.
  keeper_alive = "process.exit(Date.now()-require('fs').statSync('/data/run/health-relay.json').mtimeMs<120000?0:1)"

  host = { for h in ["a", "b"] : h => {
    gateway = local.gateway[h]
    keeper = {
      image   = var.keeper_image[h]
      command = ["keeper"]
      environment = merge(var.keeper_env, {
        SVC_DIR               = "/data"
        HEALTH_PORT           = "8080"
        HEALTH_BIND           = "127.0.0.1"
        LEAN_CLUSTER          = "devnet"
        LEAN_STACK_MANIFEST   = "/config/stack-manifest.public.json"
        LEAN_KEYPAIR          = "/run/secrets/keeper-keypair.json"
        LEAN_RPC_URL          = "http://127.0.0.1:8821/keeper"
        LEAN_RPC_FALLBACKS    = "off"
        LEAN_RPC_HOST_SCALE   = "127.0.0.1=20"
        LEAN_START_FROM_FILES = "1"
        LIQ_PORTFOLIO_FILE    = "/config/liquidator-portfolios.txt"
      })
      secret_files = { "keeper-keypair.json" = "keeper_keypair" }
      plain_files  = { "stack-manifest.public.json" = local.manifest, "liquidator-portfolios.txt" = join("\n", concat(var.host[h].liq_portfolios, [""])) }
      volumes      = { keeper = "/data" }
      after        = { gateway = "HEALTHY" }
      health       = local.keeper_alive
      health_grace = 300
      health_tries = 10
    }
    pusher = {
      image   = var.keeper_image[h]
      command = ["pusher"]
      environment = merge(var.pusher_env, {
        SVC_DIR             = "/data"
        HEALTH_PORT         = "8081"
        HEALTH_BIND         = "127.0.0.1"
        LEAN_CLUSTER        = "devnet"
        LEAN_STACK_MANIFEST = "/config/stack-manifest.public.json"
        LEAN_KEYPAIR        = "/run/secrets/pusher-keypair.json"
        HERMES_KEY_FILE     = "/run/secrets/hermes.key"
        LEAN_RPC_URL        = "http://127.0.0.1:8821/pusher"
        LEAN_RPC_FALLBACKS  = "" # empty = none; this role would read "off" as a url
        PUSH_START_DELAY_MS = h == "a" ? "0" : "15000"
      })
      secret_files = { "pusher-keypair.json" = "pusher_keypair", "hermes.key" = "hermes_key" }
      plain_files  = { "stack-manifest.public.json" = local.manifest }
      volumes      = { pusher = "/data" }
      after        = { gateway = "HEALTHY" }
      essential    = false # its failure must not stop the keeper; it restarts in place, and the other host pushes too
    }
  } }

  # On host B only (two copies would send every alert twice). They read the chain; the keeper's own files are extra detail.
  monitor_env = {
    MONITOR_MANIFEST           = "/config/stack-manifest.public.json"
    MONITOR_CLUSTER            = "devnet"
    MONITOR_SERVED_FILE        = "/keeper/run/relay.json"
    MONITOR_PAUSED_FILE        = "/config/paused-markets.txt"
    ALERT_DISCORD_WEBHOOK_FILE = "/run/secrets/discord.url"
  }
  monitor_common = {
    image        = var.monitor_image
    essential    = false
    secret_files = { "discord.url" = "discord_webhook" }
    plain_files  = { "stack-manifest.public.json" = local.manifest, "paused-markets.txt" = file("${path.module}/config/paused-markets.txt") }
    volumes_ro   = { keeper = "/keeper" }
    after        = { gateway = "HEALTHY" }
  }
  monitors = {
    monitor = merge(local.monitor_common, {
      environment = merge(local.monitor_env, {
        HEALTH_PORT           = "8090"
        MONITOR_RPC_URL       = "http://127.0.0.1:8821/monitor"
        MONITOR_CHECKS        = "freshness,state,keeper,integrity"
        MONITOR_INTERVAL_S    = "60"
        MONITOR_DEEP_EVERY    = "5"
        MONITOR_INDEXER_URL   = var.public_indexer_url
        KEEPER_HEALTH_FILES   = "/keeper/run/health-relay.json,/keeper/run/health-rc.json"
        KEEPER_FEE_PAYER      = var.host["b"].fee_payer
        KEEPER_SOL_FLOOR      = "0.5"
        KEEPER_SOL_CRIT_FLOOR = "0.1"
      })
      volumes = { monitor = "/data" }
    })
    conservation = merge(local.monitor_common, {
      environment = merge(local.monitor_env, {
        HEALTH_PORT        = "8091"
        MONITOR_RPC_URL    = "http://127.0.0.1:8821/keeper"
        MONITOR_CHECKS     = "conservation"
        MONITOR_INTERVAL_S = "900"
        MONITOR_DEEP_EVERY = "1"
      })
      volumes = { conservation = "/data" }
    })
  }

  indexer_bucket = "${local.prefix}-indexer-${var.account_id}"
  litestream_config = yamlencode({
    snapshot = { interval = "24h", retention = "168h" }
    dbs = [{
      path    = "/data/lean.sqlite"
      replica = { type = "s3", bucket = local.indexer_bucket, path = "lean.sqlite", region = local.region, "sync-interval" = "10s" }
    }]
  })
}

# ---- refuse a start that is not ready -----------------------------------------------------------------------------------------------------
resource "terraform_data" "ready" {
  input = var.run
  lifecycle {
    precondition {
      condition     = !anytrue(values(var.run)) || alltrue([for i in concat(values(var.keeper_image), [var.gateway_image, var.indexer_image, var.monitor_image, var.cloudflared_image, var.litestream_image]) : can(regex("@sha256:[0-9a-f]{64}$", i))])
      error_message = "pin every image by digest (name@sha256:...) before a task runs."
    }
    precondition {
      condition = alltrue([for h in ["a", "b"] : !var.run[h] || (
        can(regex("^[1-9A-HJ-NP-Za-km-z]{32,44}$", var.host[h].fee_payer)) && length(var.host[h].liq_portfolios) > 0 && alltrue([for p in var.host[h].liq_portfolios : can(regex("^[1-9A-HJ-NP-Za-km-z]{32,44}$", p))])
      )])
      error_message = "a keeper host needs its own fee payer and at least one takeover portfolio (runbook step 3)."
    }
    precondition {
      condition     = !(var.run["a"] && var.run["b"]) || (var.host["a"].fee_payer != var.host["b"].fee_payer && length(setintersection(var.host["a"].liq_portfolios, var.host["b"].liq_portfolios)) == 0)
      error_message = "the two keepers must not share a key or a takeover portfolio."
    }
  }
}

# ---- network: two public subnets, outbound only -------------------------------------------------------------------------------------------
resource "aws_vpc" "this" {
  cidr_block           = "10.40.0.0/16"
  enable_dns_hostnames = true
  tags                 = { Name = local.prefix }
}
resource "aws_internet_gateway" "this" {
  vpc_id = aws_vpc.this.id
  tags   = { Name = local.prefix }
}
resource "aws_subnet" "public" {
  for_each          = var.azs
  vpc_id            = aws_vpc.this.id
  availability_zone = each.value
  cidr_block        = cidrsubnet(aws_vpc.this.cidr_block, 8, each.key == "a" ? 0 : 1)
  tags              = { Name = "${local.prefix}-${each.value}" }
}
resource "aws_route_table" "public" {
  vpc_id = aws_vpc.this.id
  route {
    cidr_block = "0.0.0.0/0"
    gateway_id = aws_internet_gateway.this.id
  }
  tags = { Name = local.prefix }
}
resource "aws_route_table_association" "public" {
  for_each       = var.azs
  subnet_id      = aws_subnet.public[each.key].id
  route_table_id = aws_route_table.public.id
}
resource "aws_default_security_group" "none" {
  vpc_id = aws_vpc.this.id
}
resource "aws_security_group" "task" {
  name        = "${local.prefix}-task"
  description = "outbound HTTPS and the Cloudflare tunnel; no inbound rule"
  vpc_id      = aws_vpc.this.id
}
resource "aws_vpc_security_group_egress_rule" "task" {
  for_each          = { https = "tcp:443", tunnel_tcp = "tcp:7844", tunnel_udp = "udp:7844" }
  security_group_id = aws_security_group.task.id
  description       = each.key
  ip_protocol       = split(":", each.value)[0]
  from_port         = tonumber(split(":", each.value)[1])
  to_port           = tonumber(split(":", each.value)[1])
  cidr_ipv4         = "0.0.0.0/0"
}

resource "aws_ecs_cluster" "this" {
  name = local.prefix
  setting {
    name  = "containerInsights"
    value = "disabled"
  }
}

# ---- the three tasks ----------------------------------------------------------------------------------------------------------------------
module "keeper_a" {
  source            = "../modules/task"
  prefix            = local.prefix
  name              = "keeper-a"
  region            = local.region
  account_id        = var.account_id
  cluster_arn       = aws_ecs_cluster.this.arn
  subnet_id         = aws_subnet.public["a"].id
  security_group_id = aws_security_group.task.id
  cpu               = var.keeper_cpu
  memory            = var.keeper_memory
  run               = var.run["a"]
  wait              = true
  init_image        = var.keeper_image["a"]
  log_days          = var.log_days
  containers        = local.host["a"]
  depends_on        = [terraform_data.ready, aws_route_table_association.public, aws_vpc_security_group_egress_rule.task]
}

module "keeper_b" {
  source            = "../modules/task"
  prefix            = local.prefix
  name              = "keeper-b"
  region            = local.region
  account_id        = var.account_id
  cluster_arn       = aws_ecs_cluster.this.arn
  subnet_id         = aws_subnet.public["b"].id
  security_group_id = aws_security_group.task.id
  cpu               = var.keeper_cpu
  memory            = var.keeper_memory
  run               = var.run["b"]
  wait              = true
  init_image        = var.keeper_image["b"]
  log_days          = var.log_days
  containers        = merge(local.host["b"], local.monitors)
  depends_on        = [module.keeper_a] # one keeper at a time: B is touched only after A is healthy again
}

module "indexer" {
  source            = "../modules/task"
  prefix            = local.prefix
  name              = "indexer"
  region            = local.region
  account_id        = var.account_id
  cluster_arn       = aws_ecs_cluster.this.arn
  subnet_id         = aws_subnet.public["a"].id
  security_group_id = aws_security_group.task.id
  cpu               = var.indexer_cpu
  memory            = var.indexer_memory
  run               = var.run["indexer"]
  init_image        = var.indexer_image
  log_days          = var.log_days
  has_task_policy   = true
  task_policy_json = jsonencode({
    Version = "2012-10-17"
    Statement = [
      { Effect = "Allow", Action = ["s3:ListBucket", "s3:GetBucketLocation"], Resource = ["arn:aws:s3:::${local.indexer_bucket}"] },
      { Effect = "Allow", Action = ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"], Resource = ["arn:aws:s3:::${local.indexer_bucket}/*"] },
    ]
  })
  containers = {
    gateway = local.gateway["indexer"]
    # SQLite lives on the task's own disk; Litestream copies every change to S3 and this step brings it back when a new task starts
    restore = {
      image       = var.litestream_image
      command     = ["restore", "-config", "/config/litestream.yml", "-if-db-not-exists", "-if-replica-exists", "/data/lean.sqlite"]
      plain_files = { "litestream.yml" = local.litestream_config }
      volumes     = { indexer = "/data" }
      one_shot    = true
    }
    litestream = {
      image       = var.litestream_image
      command     = ["replicate", "-config", "/config/litestream.yml"]
      plain_files = { "litestream.yml" = local.litestream_config }
      volumes     = { indexer = "/data" }
      after       = { restore = "SUCCESS" }
      essential   = false
    }
    indexer = {
      image = var.indexer_image
      environment = {
        NODE_ENV            = "development" # production makes @percolatorct/shared demand v2.2 settings the Lean indexer does not use
        NETWORK             = "devnet"
        PROGRAM_ID          = var.program_id
        LEAN_DB             = "/data/lean.sqlite"
        LEAN_STACK_MANIFEST = "/config/stack-manifest.public.json"
        LEAN_INDEXER_HOST   = "127.0.0.1"
        INDEXER_PORT        = "8791"
        LEAN_RPC_URL        = "http://127.0.0.1:8821/indexer"
        LEAN_RPC_FALLBACKS  = ""
      }
      plain_files  = { "stack-manifest.public.json" = local.manifest }
      volumes      = { indexer = "/data" }
      after        = { restore = "SUCCESS", gateway = "HEALTHY" }
      health       = local.indexer_alive
      health_grace = 300
      health_tries = 10
    }
    cloudflared = {
      image        = var.cloudflared_image
      command      = ["tunnel", "--no-autoupdate", "run", "--token-file", "/run/secrets/tunnel.token"]
      uid          = 65532
      secret_files = { "tunnel.token" = "tunnel_token" }
      essential    = false
    }
  }
  depends_on = [terraform_data.ready, aws_s3_bucket_public_access_block.indexer, aws_route_table_association.public, aws_vpc_security_group_egress_rule.task]
}

resource "aws_s3_bucket" "indexer" {
  bucket = local.indexer_bucket
}
resource "aws_s3_bucket_public_access_block" "indexer" {
  bucket                  = aws_s3_bucket.indexer.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

# ---- alarms from outside the tasks (all inside the free tier: 6 alarms, e-mail) -----------------------------------------------------------
locals {
  services = { for k, n in { a = "keeper-a", b = "keeper-b", indexer = "indexer" } : k => "${local.prefix}-${n}" }
  running  = { for k, s in local.services : k => s if var.run[k] }
}
resource "aws_sns_topic" "alerts" { name = "${local.prefix}-alerts" }
resource "aws_sns_topic_subscription" "email" {
  count     = nonsensitive(var.alert_email != null) ? 1 : 0
  topic_arn = aws_sns_topic.alerts.arn
  protocol  = "email"
  endpoint  = var.alert_email
}
# no data = no running task: missing data counts as an alarm
resource "aws_cloudwatch_metric_alarm" "down" {
  for_each            = local.running
  alarm_name          = "${each.value}-down"
  alarm_description   = "no running task for 5 minutes (aws/RUNBOOK.md, a task is down)"
  namespace           = "AWS/ECS"
  metric_name         = "CPUUtilization"
  dimensions          = { ClusterName = aws_ecs_cluster.this.name, ServiceName = each.value }
  statistic           = "SampleCount"
  period              = 60
  evaluation_periods  = 5
  comparison_operator = "LessThanThreshold"
  threshold           = 1
  treat_missing_data  = "breaching"
  alarm_actions       = [aws_sns_topic.alerts.arn]
  ok_actions          = [aws_sns_topic.alerts.arn]
}
resource "aws_cloudwatch_metric_alarm" "memory" {
  for_each            = local.running
  alarm_name          = "${each.value}-memory"
  alarm_description   = "memory above 85% for 15 minutes: raise the task's memory"
  namespace           = "AWS/ECS"
  metric_name         = "MemoryUtilization"
  dimensions          = { ClusterName = aws_ecs_cluster.this.name, ServiceName = each.value }
  statistic           = "Maximum"
  period              = 300
  evaluation_periods  = 3
  comparison_operator = "GreaterThanThreshold"
  threshold           = 85
  treat_missing_data  = "notBreaching"
  alarm_actions       = [aws_sns_topic.alerts.arn]
}
