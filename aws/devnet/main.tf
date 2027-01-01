# Devnet on AWS London: ONE image (images/devnet-one). The main task runs a keeper (the launch keeper, or the saver and outsider), the rpc-gateway,
# the indexer, its database copy to S3 and a Cloudflare tunnel; each price seat (seats.tf) is a task of its own. No inbound rule, no NAT gateway, no
# load balancer.
locals {
  prefix   = "percolator-devnet"
  region   = "eu-west-2"
  manifest = file("${path.module}/../../hosts/manifest/devnet2/stack-manifest.public.json")
  m        = jsondecode(local.manifest)
  # addresses that must never sign here; the container checks them again against the key it actually loads
  admin_keys = compact(concat(
    [try(local.m.protocolOwner, ""), try(local.m.funder, ""), try(local.m.faucet, ""), try(local.m.relayRegistrar, "")],
    [for p in values(local.m.programs) : try(p.upgradeAuthority, "")],
  ))
  address = "^[1-9A-HJ-NP-Za-km-z]{32,44}$"

  # secrets: SSM Parameter Store SecureString, written by the operator (scripts/put-secrets.sh). OpenTofu knows the NAMES only, so no value is in the state.
  # ECS does not start a task while one of these is missing, so each belongs to a switch and the least is two
  secret_names = merge(
    { KEEPER_KEYPAIR = "keeper-keypair", RPC_URLS = "rpc-urls" },
    var.tunnel ? { TUNNEL_TOKEN = "tunnel-token" } : {},
    var.indexer_own_key ? { INDEXER_WS_URL = "indexer-ws-url" } : {},
    var.pyth_pusher ? { PUSHER_KEYPAIR = "pusher-keypair", HERMES_KEY = "hermes-key" } : {},
    var.sentry ? { SENTRY_DSN = "sentry-dsn" } : {},
    var.longtail_pushers ? { PUSHFEED_KEYPAIR = "pushfeed-keypair" } : {},
    var.limits_store ? { LIMITS_TOKEN = "limits-token" } : {},
    var.keeper == "saver" && var.saver_keyed_node ? { SAVER_RPC_URL = "saver-rpc-url" } : {},
    var.helper ? { HELPER_KEYPAIR = "helper-keypair" } : {},
  )
  secret_arns = { for k, n in local.secret_names : k => "arn:aws:ssm:${local.region}:${var.account_id}:parameter/${local.prefix}/${n}" }

  bucket = "${local.prefix}-indexer-${var.account_id}"
  litestream_config = yamlencode({
    snapshot = { interval = "24h", retention = "168h" }
    dbs = [{
      path    = "/data/indexer/lean.sqlite"
      replica = { type = "s3", bucket = local.bucket, path = var.indexer_copy, region = local.region, "sync-interval" = "10s" }
    }]
  })

  environment = merge(
    {
      LIVE              = var.live ? "on" : "off"
      PYTH_PUSHER       = var.pyth_pusher ? "on" : "off"
      PUSHFEED          = var.longtail_pushers ? "on" : "off"
      MANIFEST_GZ_B64   = base64gzip(local.manifest)
      LITESTREAM_GZ_B64 = base64gzip(local.litestream_config)
      KEEPER_PUBKEY     = var.keeper_pubkey
      DENY_PUBKEYS      = join(",", var.mac_pubkeys)
      GW_UPSTREAMS      = var.gw_upstreams
      GW_RATE           = "1.9"
      LEAN_RPC_PER_MIN  = tostring(var.keeper_rpc_per_min)
      KEEPER_WS_URL     = var.keeper_ws_url
    },
    var.pyth_pusher ? { PUSHER_PUBKEY = var.pusher_pubkey, PUSH_FEEDS = "BTC,SOL,ETH", PUSH_EVERY_MS = "30000" } : {},
    var.longtail_pushers ? merge({ PUSHFEED_PUBKEY = var.pushfeed_pubkey }, var.pushfeed_env) : {},
    var.keeper == "saver" ? {
      KEEPER         = "saver"
      SAVER_NODES    = join(",", var.saver_nodes)
      OUTSIDER_NODES = join(",", var.outsider_nodes)
      KEEPER_KEYS    = join(",", concat([var.keeper_pubkey], var.watch_pubkeys, var.helper ? [var.helper_pubkey] : []))
    } : {},
    var.helper ? {
      HELPER             = "on"
      HELPER_LIVE        = var.helper_live ? "on" : "off"
      HELPER_PUBKEY      = var.helper_pubkey
      HELPER_NODES       = join(",", var.helper_nodes)
      HELPER_RPC_PER_MIN = tostring(var.helper_rpc_per_min)
    } : {},
    local.quiet_on ? {
      QUIET_KEEPERS = join(",", concat(
        [var.quiet_keepers],
        var.keeper == "saver" && var.live ? ["saver:aws=${var.keeper_pubkey}"] : [],
        var.helper && var.live && var.helper_live ? ["helper:aws=${var.helper_pubkey}"] : [],
      ))
    } : {},
  )
  # a dry keeper signs nothing and would always be quiet: the AWS ones are watched only while they sign
  quiet_on      = var.quiet_keepers != ""
  quiet_named   = [for x in split(",", var.quiet_keepers) : try(split("=", x)[1], "") if x != ""]
  quiet_doubled = length(distinct(local.quiet_named)) != length(local.quiet_named) || contains(local.quiet_named, var.keeper_pubkey) || (var.helper && contains(local.quiet_named, var.helper_pubkey))

  # everything Docker grants by default, except what the supervisor needs to give each process its own user and files (it keeps
  # CHOWN, DAC_OVERRIDE, FOWNER, SETUID, SETGID, KILL; a process loses all of them when it changes user). images/devnet-one/smoke.sh drops the same.
  dropped_capabilities = ["AUDIT_WRITE", "FSETID", "MKNOD", "NET_BIND_SERVICE", "NET_RAW", "SETFCAP", "SETPCAP", "SYS_CHROOT"]

  container = {
    name                   = "stack"
    image                  = var.image
    essential              = true
    user                   = "0"
    readonlyRootFilesystem = true
    # add = [] is written out: AWS returns it, and the provider does not take an absent one for equal (every plan would replace the task)
    linuxParameters = { capabilities = { add = [], drop = local.dropped_capabilities } }
    stopTimeout     = 110 # keeper 25 s (saver 10), indexer 15 s, database copy 30 s, gateway 20 s
    environment     = [for k in sort(keys(local.environment)) : { name = k, value = local.environment[k] }]
    secrets         = [for k in sort(keys(local.secret_arns)) : { name = k, valueFrom = local.secret_arns[k] }]
    mountPoints = [
      { sourceVolume = "data", containerPath = "/data", readOnly = false },
      { sourceVolume = "sup", containerPath = "/run/sup", readOnly = false },
      { sourceVolume = "tmp", containerPath = "/tmp", readOnly = false },
    ]
    # judges the supervisor ONLY: a failing check replaces the whole task, and a slow first indexer pass or one crashing process must not do that
    healthCheck = {
      command     = ["CMD", "node", "-e", "process.exit(Date.now()-require('fs').statSync('/run/sup/heartbeat').mtimeMs<60000?0:1)"]
      interval    = 30
      timeout     = 10
      retries     = 5
      startPeriod = 60
    }
    logConfiguration = { logDriver = "awslogs", options = {
      "awslogs-group" = aws_cloudwatch_log_group.stack.name, "awslogs-region" = local.region, "awslogs-stream-prefix" = "stack"
    } }
  }
}

# ---- refuse a start that is not ready -----------------------------------------------------------------------------------------------------
resource "terraform_data" "ready" {
  input = var.run
  lifecycle {
    precondition {
      condition     = !var.run || can(regex("@sha256:[0-9a-f]{64}$", var.image))
      error_message = "pin the image by digest (name@sha256:...) before the task runs."
    }
    precondition {
      condition     = !var.run || can(regex(local.address, var.keeper_pubkey))
      error_message = "the keeper needs its own new key (public address in devnet.tfvars)."
    }
    precondition {
      condition     = local.held == "" || var.plan_read == local.held
      error_message = "HELD: ecs.py changed what runs and tofu has not caught up; an apply can stop prices and orders. RUNBOOK-ecs.md, When EC2 answers again."
    }
    precondition {
      condition     = !var.run || !var.pyth_pusher || (can(regex(local.address, var.pusher_pubkey)) && var.keeper_pubkey != var.pusher_pubkey)
      error_message = "the pusher needs its own new key (public address in devnet.tfvars)."
    }
    precondition {
      condition     = !contains(var.mac_pubkeys, var.keeper_pubkey) && !(var.pyth_pusher && contains(var.mac_pubkeys, var.pusher_pubkey)) && !(var.longtail_pushers && contains(var.mac_pubkeys, var.pushfeed_pubkey))
      error_message = "a key of the Mac: AWS must have its own keys."
    }
    precondition {
      condition = length(setintersection(
        concat(var.watch_pubkeys, var.push_admin_pubkeys),
        compact([var.keeper_pubkey, var.pyth_pusher ? var.pusher_pubkey : "", var.longtail_pushers ? var.pushfeed_pubkey : ""]),
      )) == 0
      error_message = "another keeper signs with this key, or it is the price set's admin or guardian: AWS must have its own keys."
    }
    precondition {
      condition     = !contains(local.admin_keys, var.keeper_pubkey) && !(var.pyth_pusher && contains(local.admin_keys, var.pusher_pubkey)) && !(var.longtail_pushers && contains(local.admin_keys, var.pushfeed_pubkey))
      error_message = "an admin, funder or upgrade key never runs on AWS."
    }
    precondition {
      condition     = !var.run || var.alert_email != null
      error_message = "set alert_email (local.auto.tfvars): the alarms and the budget alert need somewhere to go."
    }
    precondition {
      condition     = var.keeper != "saver" || length(var.saver_nodes) + (var.saver_keyed_node ? 1 : 0) >= 3
      error_message = "the saver needs three nodes or more, of different providers."
    }
    precondition {
      condition     = !var.longtail_pushers || (can(local.m.programs.push_feed) && can(regex(local.address, var.pushfeed_pubkey)))
      error_message = "long-tail pushers need a manifest that names the push_feed program and their own key."
    }
    precondition {
      condition     = !local.quiet_doubled
      error_message = "quiet_keepers names each keeper ELSEWHERE once: this task's saver and helper are added by themselves."
    }
    precondition {
      condition     = !var.limits_store || var.tunnel
      error_message = "the limit store is reached through the tunnel: tunnel = true."
    }
  }
}

# the helper has a key of its own: not the saver's, not one of the Mac's (the other keepers' are in watch_pubkeys), no admin, pusher or price key
resource "terraform_data" "helper_ready" {
  count = var.helper ? 1 : 0
  input = var.helper_pubkey
  lifecycle {
    precondition {
      condition     = var.keeper == "saver"
      error_message = "the helper goes with keeper = \"saver\"."
    }
    precondition {
      condition     = var.saver_keyed_node
      error_message = "the helper asks the keyed node (saver_keyed_node): from AWS the free ones refuse lists, and it would see nothing."
    }
    precondition {
      condition = can(regex(local.address, var.helper_pubkey)) && !contains(concat(
        [var.keeper_pubkey], var.mac_pubkeys, var.watch_pubkeys, var.set_pubkeys, var.push_admin_pubkeys, local.admin_keys, compact([var.pusher_pubkey, var.pushfeed_pubkey]),
      ), var.helper_pubkey)
      error_message = "the helper needs its own new key (public address in devnet.tfvars): not the saver's, not a Mac key, no admin, pusher or price key."
    }
  }
}

# ---- network: two public subnets (the task can come back in the other zone), outbound only ------------------------------------------------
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

# ---- who may read what --------------------------------------------------------------------------------------------------------------------
locals {
  assume = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Action    = "sts:AssumeRole"
      Principal = { Service = "ecs-tasks.amazonaws.com" }
      Condition = { StringEquals = { "aws:SourceAccount" = var.account_id } }
    }]
  })
}
# used by ECS to start this task: read exactly its parameters (SecureString with the AWS-managed key needs no kms grant), write its logs
resource "aws_iam_role" "exec" {
  name               = "${local.prefix}-one-exec"
  assume_role_policy = local.assume
}
resource "aws_iam_role_policy" "exec" {
  name = "own-parameters-and-logs"
  role = aws_iam_role.exec.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      { Effect = "Allow", Action = ["ssm:GetParameters"], Resource = sort(values(local.secret_arns)) },
      { Effect = "Allow", Action = ["logs:CreateLogStream", "logs:PutLogEvents"], Resource = ["${aws_cloudwatch_log_group.stack.arn}:*"] },
    ]
  })
}
# what the container itself may do in AWS: the database copy, nothing else
resource "aws_iam_role" "task" {
  name               = "${local.prefix}-one-task"
  assume_role_policy = local.assume
}
resource "aws_iam_role_policy" "task" {
  name = "indexer-copy"
  role = aws_iam_role.task.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      { Effect = "Allow", Action = ["s3:ListBucket", "s3:GetBucketLocation"], Resource = ["arn:aws:s3:::${local.bucket}"] },
      { Effect = "Allow", Action = ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"], Resource = ["arn:aws:s3:::${local.bucket}/*"] },
    ]
  })
}

# ---- the task -----------------------------------------------------------------------------------------------------------------------------
resource "aws_cloudwatch_log_group" "stack" {
  name              = "/${local.prefix}/one"
  retention_in_days = var.log_days
}
resource "aws_ecs_cluster" "this" {
  name = local.prefix
  setting {
    name  = "containerInsights"
    value = "disabled"
  }
}
resource "aws_ecs_task_definition" "stack" {
  family                   = "${local.prefix}-one"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = var.cpu
  memory                   = var.memory
  execution_role_arn       = aws_iam_role.exec.arn
  task_role_arn            = aws_iam_role.task.arn
  container_definitions    = jsonencode([local.container])
  runtime_platform {
    cpu_architecture        = "ARM64"
    operating_system_family = "LINUX"
  }
  volume { name = "data" }
  volume { name = "sup" }
  volume { name = "tmp" }
}
# one task at most: the old one stops before a new one starts, so a key is never used by two keepers
resource "aws_ecs_service" "stack" {
  name                               = "${local.prefix}-one"
  cluster                            = aws_ecs_cluster.this.arn
  task_definition                    = aws_ecs_task_definition.stack.arn
  desired_count                      = var.run ? 1 : 0
  launch_type                        = "FARGATE"
  enable_execute_command             = false
  deployment_maximum_percent         = 100
  deployment_minimum_healthy_percent = 0
  availability_zone_rebalancing      = "DISABLED"
  wait_for_steady_state              = var.run
  propagate_tags                     = "SERVICE"
  deployment_circuit_breaker {
    enable   = true
    rollback = true
  }
  network_configuration {
    subnets          = [for k in sort(keys(var.azs)) : aws_subnet.public[k].id]
    security_groups  = [aws_security_group.task.id]
    assign_public_ip = true
  }
  depends_on = [terraform_data.ready, terraform_data.helper_ready, aws_iam_role_policy.exec, aws_iam_role_policy.task, aws_s3_bucket_public_access_block.indexer, aws_s3_bucket_versioning.indexer,
  aws_route_table_association.public, aws_vpc_security_group_egress_rule.task]
}

resource "aws_s3_bucket" "indexer" {
  bucket = local.bucket
  # a plan that would delete or replace the database bucket is refused (check: scripts/destroy-refused.sh)
  lifecycle { prevent_destroy = true }
}
resource "aws_s3_bucket_public_access_block" "indexer" {
  bucket                  = aws_s3_bucket.indexer.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

# the task may delete objects (the copy's own retention does), so old versions are kept 7 days: a fault or a bad process cannot wipe the history
resource "aws_s3_bucket_versioning" "indexer" {
  bucket = aws_s3_bucket.indexer.id
  versioning_configuration { status = "Enabled" }
}
resource "aws_s3_bucket_lifecycle_configuration" "indexer" {
  bucket     = aws_s3_bucket.indexer.id
  depends_on = [aws_s3_bucket_versioning.indexer]
  rule {
    id     = "old-versions"
    status = "Enabled"
    filter {}
    noncurrent_version_expiration { noncurrent_days = 7 }
    # litestream deletes thousands of files a day: without this the delete markers pile up and every listing gets slower
    expiration { expired_object_delete_marker = true }
    abort_incomplete_multipart_upload { days_after_initiation = 7 }
  }
}

# ---- alarms (inside the always-free 10 alarms and 10 metrics) and the budget ---------------------------------------------------------------
resource "aws_sns_topic" "alerts" { name = "${local.prefix}-alerts" }
resource "aws_sns_topic_subscription" "email" {
  count     = nonsensitive(var.alert_email != null) ? 1 : 0
  topic_arn = aws_sns_topic.alerts.arn
  protocol  = "email"
  endpoint  = var.alert_email
}
# no data = no running task: missing data counts as an alarm
resource "aws_cloudwatch_metric_alarm" "down" {
  count               = var.run ? 1 : 0
  alarm_name          = "${local.prefix}-down"
  alarm_description   = "no running task for 5 minutes (aws/RUNBOOK.md)"
  namespace           = "AWS/ECS"
  metric_name         = "CPUUtilization"
  dimensions          = { ClusterName = aws_ecs_cluster.this.name, ServiceName = aws_ecs_service.stack.name }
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
  count               = var.run ? 1 : 0
  alarm_name          = "${local.prefix}-memory"
  alarm_description   = "memory above 85% for 15 minutes"
  namespace           = "AWS/ECS"
  metric_name         = "MemoryUtilization"
  dimensions          = { ClusterName = aws_ecs_cluster.this.name, ServiceName = aws_ecs_service.stack.name }
  statistic           = "Maximum"
  period              = 300
  evaluation_periods  = 3
  comparison_operator = "GreaterThanThreshold"
  threshold           = 85
  treat_missing_data  = "notBreaching"
  alarm_actions       = [aws_sns_topic.alerts.arn]
}
# one container hides a dead process from ECS, so the supervisor says it in the log and this turns it into an e-mail
resource "aws_cloudwatch_log_metric_filter" "process" {
  name           = "${local.prefix}-process-alert"
  log_group_name = aws_cloudwatch_log_group.stack.name
  pattern        = "\"ALERT devnet-one\""
  metric_transformation {
    name      = "process_alerts"
    namespace = local.prefix
    value     = "1"
  }
}
resource "aws_cloudwatch_metric_alarm" "process" {
  alarm_name          = "${local.prefix}-process"
  alarm_description   = "a process inside the task is stuck or refused (log lines ALERT devnet-one)"
  namespace           = local.prefix
  metric_name         = "process_alerts"
  statistic           = "Sum"
  period              = 300
  evaluation_periods  = 1
  comparison_operator = "GreaterThanOrEqualToThreshold"
  threshold           = 1
  treat_missing_data  = "notBreaching"
  alarm_actions       = [aws_sns_topic.alerts.arn]
}
# two keepers of a kind cover each other, so a dead one shows nowhere: the task asks the chain and says which one has not signed (quiet.mjs)
resource "aws_cloudwatch_log_metric_filter" "quiet" {
  for_each       = toset(local.quiet_on ? ["saver", "helper"] : [])
  name           = "${local.prefix}-${each.key}-quiet"
  log_group_name = aws_cloudwatch_log_group.stack.name
  pattern        = "\"KEEPER-QUIET ${each.key} \""
  metric_transformation {
    name      = "quiet_${each.key}s"
    namespace = local.prefix
    value     = "1"
  }
}
resource "aws_cloudwatch_metric_alarm" "quiet" {
  for_each            = toset(local.quiet_on && var.run ? ["saver", "helper"] : [])
  alarm_name          = "${local.prefix}-${each.key}-quiet"
  alarm_description   = "a ${each.key} has stopped signing (log lines KEEPER-QUIET ${each.key}; aws/RUNBOOK-second-keeper.md)"
  namespace           = local.prefix
  metric_name         = "quiet_${each.key}s"
  statistic           = "Sum"
  period              = 300
  evaluation_periods  = 1
  comparison_operator = "GreaterThanOrEqualToThreshold"
  threshold           = 1
  treat_missing_data  = "notBreaching"
  alarm_actions       = [aws_sns_topic.alerts.arn]
  ok_actions          = [aws_sns_topic.alerts.arn]
}
resource "aws_budgets_budget" "month" {
  count        = nonsensitive(var.alert_email != null) ? 1 : 0
  name         = "${local.prefix}-month"
  budget_type  = "COST"
  limit_amount = tostring(var.budget_usd)
  limit_unit   = "USD"
  time_unit    = "MONTHLY"
  # count the usage BEFORE credits: with credits counted it would stay at zero and never warn
  cost_types {
    include_credit = false
    include_refund = false
  }
  dynamic "notification" {
    for_each = { actual80 = ["ACTUAL", 80], actual100 = ["ACTUAL", 100], forecast100 = ["FORECASTED", 100] }
    content {
      comparison_operator        = "GREATER_THAN"
      notification_type          = notification.value[0]
      threshold                  = notification.value[1]
      threshold_type             = "PERCENTAGE"
      subscriber_email_addresses = [var.alert_email]
    }
  }
}
