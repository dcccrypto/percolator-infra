# Price seats. A price needs two of the three keys that the price set on chain names, and so does an order's fill; one seat stays on the Mac. Each seat
# here is its OWN task in its OWN zone (ROLE=seat of images/devnet-one: gateway, node shim, price robot, orders feed, price server, tunnel) with its own
# key, parameters, log, alarms and image pin, so that nothing short of the account or the Region takes both. Nothing is created while `seats` is empty.
locals {
  # the set's key that a seat holds, and when in the 10 s round it posts (the Mac's seat, key 0, at 0)
  seat_place = {
    a = { subnet = "a", idx = 1, phase_ms = 3333 }
    b = { subnet = "b", idx = 2, phase_ms = 6666 }
  }
  seats = { for k, s in var.seats : k => merge(s, local.seat_place[k]) }

  # the pool keys that the provider settings name
  pool_keys = distinct(flatten(regexall("POOL_KEY_[1-9]", "${var.robot_providers} ${var.feed_providers}")))
  seat_secret_names = { for k, s in local.seats : k => merge(
    { PUSHFEED_KEYPAIR = "seat-${k}-keypair", RPC_URLS = "seat-${k}-rpc-urls", ORDERS_WS_KEY = "seat-${k}-ws-key" },
    { for n in local.pool_keys : n => "seat-${k}-pool-key-${trimprefix(n, "POOL_KEY_")}" },
    s.tunnel ? { TUNNEL_TOKEN = "seat-${k}-tunnel-token" } : {},
  ) }
  seat_secret_arns = { for k, names in local.seat_secret_names : k => { for e, n in names : e => "arn:aws:ssm:${local.region}:${var.account_id}:parameter/${local.prefix}/${n}" } }

  # never on a seat: the Mac's keys (but for the one price-seat key that a moved_key seat takes over), the price set's admin and guardian, the AWS keeper,
  # the other seat
  seat_deny = { for k, s in local.seats : k => compact(concat(
    [for m in var.mac_pubkeys : m if !(s.moved_key && m == s.pubkey)], # which keys may move: the precondition below
    var.push_admin_pubkeys, [var.keeper_pubkey], [for o, x in local.seats : x.pubkey if o != k],
  )) }

  # as many tokens as the Helius plan carries (keeper#610), the same for every robot of the set; pushfeed_env may say another number
  seat_environment = { for k, s in local.seats : k => merge({ PFP_MAX_TOKENS = "100" }, var.pushfeed_env, {
    ROLE              = "seat"
    SEAT_IDX          = tostring(s.idx)
    SET_KEYS          = join(",", var.set_pubkeys)
    LIVE              = s.live ? "on" : "off"
    ORDERS            = s.orders_live ? "live" : "dry"
    ORDERS_PEERS      = join(",", var.orders_peers)
    MANIFEST_GZ_B64   = base64gzip(local.manifest)
    PUSHFEED_PUBKEY   = s.pubkey
    DENY_PUBKEYS      = join(",", local.seat_deny[k])
    GW_UPSTREAMS      = var.gw_upstreams
    GW_RATE           = "1.9"
    PFP_TICK_PHASE_MS = tostring(s.phase_ms)
    ROBOT_PROVIDERS   = jsonencode(jsondecode(var.robot_providers))
    FEED_PROVIDERS    = jsonencode(jsondecode(var.feed_providers))
    }, var.snap_url == "" ? {} : { SNAP_URL = var.snap_url })
  }

  seat_container = { for k, s in local.seats : k => {
    name                   = "seat"
    image                  = s.image != null ? s.image : var.image
    essential              = true
    user                   = "0"
    readonlyRootFilesystem = true
    linuxParameters        = { capabilities = { drop = local.dropped_capabilities } }
    stopTimeout            = 60
    environment            = [for n in sort(keys(local.seat_environment[k])) : { name = n, value = local.seat_environment[k][n] }]
    secrets                = [for n in sort(keys(local.seat_secret_arns[k])) : { name = n, valueFrom = local.seat_secret_arns[k][n] }]
    mountPoints = [
      { sourceVolume = "data", containerPath = "/data", readOnly = false },
      { sourceVolume = "sup", containerPath = "/run/sup", readOnly = false },
      { sourceVolume = "tmp", containerPath = "/tmp", readOnly = false },
    ]
    healthCheck = local.container.healthCheck
    logConfiguration = { logDriver = "awslogs", options = {
      "awslogs-group" = aws_cloudwatch_log_group.seat[k].name, "awslogs-region" = local.region, "awslogs-stream-prefix" = "seat"
    } }
  } }
}

resource "terraform_data" "seats_ready" {
  for_each = local.seats
  input    = each.value.run
  lifecycle {
    precondition {
      condition     = !each.value.run || can(regex("@sha256:[0-9a-f]{64}$", local.seat_container[each.key].image))
      error_message = "pin the seat's image by digest (image, or image of the seat) before it runs."
    }
    precondition {
      condition     = can(regex(local.address, each.value.pubkey)) && !contains(local.seat_deny[each.key], each.value.pubkey) && !contains(local.admin_keys, each.value.pubkey) && !(var.pyth_pusher && var.pusher_pubkey == each.value.pubkey)
      error_message = "a seat needs its own key: not a Mac key (unless moved_key takes over that price seat), admin, guardian, keeper or pusher key, and not the other seat's."
    }
    precondition {
      condition     = each.value.pubkey == var.set_pubkeys[each.value.idx]
      error_message = "a seat holds the key at its place in the price set: a is set_pubkeys[1], b is set_pubkeys[2]. The robot and the price server do not run with another."
    }
    precondition {
      condition     = !each.value.moved_key || contains(var.movable_pubkeys, each.value.pubkey)
      error_message = "moved_key is for the keys of the Mac's price seats p1 and p2 (movable_pubkeys) only."
    }
    precondition {
      condition     = !var.longtail_pushers
      error_message = "seats and the longtail_pushers switch of the one container are two ways to do one thing: use the seats."
    }
    precondition {
      condition     = !each.value.run || var.alert_email != null
      error_message = "set alert_email (local.auto.tfvars): a seat that stops must be seen while the other home still works."
    }
    precondition {
      condition     = can(local.m.programs.push_feed) && can(local.m.singletons.pushSet)
      error_message = "the manifest names no price set."
    }
  }
}

resource "aws_cloudwatch_log_group" "seat" {
  for_each          = local.seats
  name              = "/${local.prefix}/seat-${each.key}"
  retention_in_days = var.log_days
}

# reads exactly this seat's parameters and writes its own log. The container itself has no AWS role at all.
resource "aws_iam_role" "seat_exec" {
  for_each           = local.seats
  name               = "${local.prefix}-seat-${each.key}-exec"
  assume_role_policy = local.assume
}
resource "aws_iam_role_policy" "seat_exec" {
  for_each = local.seats
  name     = "own-parameters-and-logs"
  role     = aws_iam_role.seat_exec[each.key].id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      { Effect = "Allow", Action = ["ssm:GetParameters"], Resource = sort(values(local.seat_secret_arns[each.key])) },
      { Effect = "Allow", Action = ["logs:CreateLogStream", "logs:PutLogEvents"], Resource = ["${aws_cloudwatch_log_group.seat[each.key].arn}:*"] },
    ]
  })
}

resource "aws_ecs_task_definition" "seat" {
  for_each                 = local.seats
  family                   = "${local.prefix}-seat-${each.key}"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = var.seat_cpu
  memory                   = var.seat_memory
  execution_role_arn       = aws_iam_role.seat_exec[each.key].arn
  container_definitions    = jsonencode([local.seat_container[each.key]])
  runtime_platform {
    cpu_architecture        = "ARM64"
    operating_system_family = "LINUX"
  }
  volume { name = "data" }
  volume { name = "sup" }
  volume { name = "tmp" }
}

# Two resources, not one for_each: b is changed only after a has settled, so one apply never restarts both seats at once.
resource "aws_ecs_service" "seat_a" {
  count                              = contains(keys(var.seats), "a") ? 1 : 0
  name                               = "${local.prefix}-seat-a"
  cluster                            = aws_ecs_cluster.this.arn
  task_definition                    = aws_ecs_task_definition.seat["a"].arn
  desired_count                      = local.seats["a"].run ? 1 : 0
  launch_type                        = "FARGATE"
  enable_execute_command             = false
  deployment_maximum_percent         = 100
  deployment_minimum_healthy_percent = 0
  availability_zone_rebalancing      = "DISABLED"
  wait_for_steady_state              = local.seats["a"].run
  propagate_tags                     = "SERVICE"
  deployment_circuit_breaker {
    enable   = true
    rollback = true
  }
  network_configuration {
    subnets          = [aws_subnet.public[local.seats["a"].subnet].id]
    security_groups  = [aws_security_group.task.id]
    assign_public_ip = true
  }
  depends_on = [terraform_data.seats_ready, aws_iam_role_policy.seat_exec, aws_route_table_association.public, aws_vpc_security_group_egress_rule.task]
}
resource "aws_ecs_service" "seat_b" {
  count                              = contains(keys(var.seats), "b") ? 1 : 0
  name                               = "${local.prefix}-seat-b"
  cluster                            = aws_ecs_cluster.this.arn
  task_definition                    = aws_ecs_task_definition.seat["b"].arn
  desired_count                      = local.seats["b"].run ? 1 : 0
  launch_type                        = "FARGATE"
  enable_execute_command             = false
  deployment_maximum_percent         = 100
  deployment_minimum_healthy_percent = 0
  availability_zone_rebalancing      = "DISABLED"
  wait_for_steady_state              = local.seats["b"].run
  propagate_tags                     = "SERVICE"
  deployment_circuit_breaker {
    enable   = true
    rollback = true
  }
  network_configuration {
    subnets          = [aws_subnet.public[local.seats["b"].subnet].id]
    security_groups  = [aws_security_group.task.id]
    assign_public_ip = true
  }
  depends_on = [aws_ecs_service.seat_a, terraform_data.seats_ready, aws_iam_role_policy.seat_exec, aws_route_table_association.public, aws_vpc_security_group_egress_rule.task]
}

resource "aws_cloudwatch_metric_alarm" "seat_down" {
  for_each            = { for k, s in local.seats : k => s if s.run }
  alarm_name          = "${local.prefix}-seat-${each.key}-down"
  alarm_description   = "no running price seat ${each.key} for 5 minutes (aws/RUNBOOK.md, price seats)"
  namespace           = "AWS/ECS"
  metric_name         = "CPUUtilization"
  dimensions          = { ClusterName = aws_ecs_cluster.this.name, ServiceName = "${local.prefix}-seat-${each.key}" }
  statistic           = "SampleCount"
  period              = 60
  evaluation_periods  = 5
  comparison_operator = "LessThanThreshold"
  threshold           = 1
  treat_missing_data  = "breaching"
  alarm_actions       = [aws_sns_topic.alerts.arn]
  ok_actions          = [aws_sns_topic.alerts.arn]
}
resource "aws_cloudwatch_log_metric_filter" "seat" {
  for_each       = local.seats
  name           = "${local.prefix}-seat-${each.key}-alert"
  log_group_name = aws_cloudwatch_log_group.seat[each.key].name
  pattern        = "\"ALERT devnet-one\""
  metric_transformation {
    name      = "seat_${each.key}_alerts"
    namespace = local.prefix
    value     = "1"
  }
}
resource "aws_cloudwatch_metric_alarm" "seat_process" {
  for_each            = local.seats
  alarm_name          = "${local.prefix}-seat-${each.key}"
  alarm_description   = "price seat ${each.key}: a dead process, no price read or landed, an old price for orders, no other price server, key out of the set, or low on SOL (log lines ALERT devnet-one)"
  namespace           = local.prefix
  metric_name         = "seat_${each.key}_alerts"
  statistic           = "Sum"
  period              = 300
  evaluation_periods  = 1
  comparison_operator = "GreaterThanOrEqualToThreshold"
  threshold           = 1
  treat_missing_data  = "notBreaching"
  alarm_actions       = [aws_sns_topic.alerts.arn]
}
