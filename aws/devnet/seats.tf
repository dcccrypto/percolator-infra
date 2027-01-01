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

  # what a seat keeps over a new task, whose own disk is empty: the robot's list of who has a place (keeper#610: without it a robot with half the
  # places taken does not start) and what the price server has answered (lean#104). Two small file systems a seat: "keep" (both) and "copy" (the
  # robot's hourly second copy of the list). No key or token is on them. Only that seat's task reaches them.
  seat_disks = { for p in setproduct(keys(local.seats), ["copy", "keep"]) : "${p[0]}-${p[1]}" => { seat = p[0], disk = p[1] } }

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
    ROLE            = "seat"
    SEAT_IDX        = tostring(s.idx)
    SET_KEYS        = join(",", var.set_pubkeys)
    LIVE            = s.live ? "on" : "off"
    ORDERS          = s.orders_live ? "live" : "dry"
    ORDERS_PEERS    = join(",", var.orders_peers)
    MANIFEST_GZ_B64 = base64gzip(local.manifest)
    # the first exchange of the same stack: its markets keep their prices too (keeper#654)
    MANIFEST_MORE_GZ_B64 = base64gzip(file("${path.module}/../../hosts/manifest/devnet2/stack-manifest.earlier.public.json"))
    SEAT_KEEP_DIR        = "/keep"
    SEAT_COPY_DIR        = "/copy"
    PUSHFEED_PUBKEY      = s.pubkey
    DENY_PUBKEYS         = join(",", local.seat_deny[k])
    GW_UPSTREAMS         = var.gw_upstreams
    GW_RATE              = "1.9"
    PFP_TICK_PHASE_MS    = tostring(s.phase_ms)
    ROBOT_PROVIDERS      = jsonencode(jsondecode(var.robot_providers))
    FEED_PROVIDERS       = jsonencode(jsondecode(var.feed_providers))
    }, var.snap_url == "" ? {} : { SNAP_URL = var.snap_url }, s.list_from == null ? {} : { SEAT_LIST_FROM = s.list_from })
  }

  seat_container = { for k, s in local.seats : k => {
    name                   = "seat"
    image                  = s.image != null ? s.image : var.image
    essential              = true
    user                   = "0"
    readonlyRootFilesystem = true
    linuxParameters        = { capabilities = { add = [], drop = local.dropped_capabilities } } # add: as in main.tf
    stopTimeout            = 60
    environment            = [for n in sort(keys(local.seat_environment[k])) : { name = n, value = local.seat_environment[k][n] }]
    secrets                = [for n in sort(keys(local.seat_secret_arns[k])) : { name = n, valueFrom = local.seat_secret_arns[k][n] }]
    mountPoints = [
      { sourceVolume = "data", containerPath = "/data", readOnly = false },
      { sourceVolume = "sup", containerPath = "/run/sup", readOnly = false },
      { sourceVolume = "tmp", containerPath = "/tmp", readOnly = false },
      { sourceVolume = "keep", containerPath = "/keep", readOnly = false },
      { sourceVolume = "copy", containerPath = "/copy", readOnly = false },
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
      condition     = local.held == "" || var.plan_read == local.held
      error_message = "HELD: ecs.py changed what runs and tofu has not caught up; an apply can stop prices and orders. RUNBOOK-ecs.md, When EC2 answers again."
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
  dynamic "volume" {
    for_each = toset(["copy", "keep"])
    content {
      name = volume.value
      efs_volume_configuration {
        file_system_id     = aws_efs_file_system.seat["${each.key}-${volume.value}"].id
        transit_encryption = "ENABLED"
        authorization_config {
          access_point_id = aws_efs_access_point.seat["${each.key}-${volume.value}"].id # no `iam` here: ECS returns none, and naming one replaces the task
        }
      }
    }
  }
}

resource "aws_efs_file_system" "seat" {
  for_each  = local.seat_disks
  encrypted = true
  tags      = { Name = "${local.prefix}-seat-${each.key}" }
  # a plan that would delete a disk is refused, also when its seat is taken out of `seats` (check: scripts/destroy-refused.sh)
  lifecycle { prevent_destroy = true }
}
# one folder, made for the user that the robot and the price server run as (10006, UID.pushfeed in stack.mjs) and closed to the others: no
# posix_user, which would give every process in the task that user's rights
resource "aws_efs_access_point" "seat" {
  for_each       = local.seat_disks
  file_system_id = aws_efs_file_system.seat[each.key].id
  root_directory {
    path = "/seat"
    creation_info {
      owner_uid   = 10006
      owner_gid   = 10006
      permissions = "0700"
    }
  }
}
resource "aws_efs_mount_target" "seat" {
  for_each        = local.seat_disks
  file_system_id  = aws_efs_file_system.seat[each.key].id
  subnet_id       = aws_subnet.public[local.seats[each.value.seat].subnet].id
  security_groups = [aws_security_group.seat_disk[each.value.seat].id]
}
# NFS from a seat to its own disks and nothing else: the main task and the other seat are members of neither group
resource "aws_security_group" "seat_nfs" {
  for_each    = local.seats
  name        = "${local.prefix}-seat-${each.key}-nfs"
  description = "seat ${each.key}: out to its own disks"
  vpc_id      = aws_vpc.this.id
}
resource "aws_security_group" "seat_disk" {
  for_each    = local.seats
  name        = "${local.prefix}-seat-${each.key}-disk"
  description = "seat ${each.key} disks: from the task of that seat only"
  vpc_id      = aws_vpc.this.id
}
resource "aws_vpc_security_group_egress_rule" "seat_nfs" {
  for_each                     = local.seats
  security_group_id            = aws_security_group.seat_nfs[each.key].id
  referenced_security_group_id = aws_security_group.seat_disk[each.key].id
  ip_protocol                  = "tcp"
  from_port                    = 2049
  to_port                      = 2049
}
resource "aws_vpc_security_group_ingress_rule" "seat_disk" {
  for_each                     = local.seats
  security_group_id            = aws_security_group.seat_disk[each.key].id
  referenced_security_group_id = aws_security_group.seat_nfs[each.key].id
  ip_protocol                  = "tcp"
  from_port                    = 2049
  to_port                      = 2049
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
    security_groups  = [aws_security_group.task.id, aws_security_group.seat_nfs["a"].id]
    assign_public_ip = true
  }
  depends_on = [terraform_data.seats_ready, aws_iam_role_policy.seat_exec, aws_route_table_association.public, aws_vpc_security_group_egress_rule.task,
  aws_efs_mount_target.seat, aws_vpc_security_group_egress_rule.seat_nfs, aws_vpc_security_group_ingress_rule.seat_disk]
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
    security_groups  = [aws_security_group.task.id, aws_security_group.seat_nfs["b"].id]
    assign_public_ip = true
  }
  depends_on = [aws_ecs_service.seat_a, terraform_data.seats_ready, aws_iam_role_policy.seat_exec, aws_route_table_association.public, aws_vpc_security_group_egress_rule.task,
  aws_efs_mount_target.seat, aws_vpc_security_group_egress_rule.seat_nfs, aws_vpc_security_group_ingress_rule.seat_disk]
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
# price=none: a market whose pools are dead and whose price has stopped; after some minutes anybody can end it at the old mark (keeper#621, #622)
# kind=clock_*: the node's clock is far from ours or cannot be read; a robot on a node that stands still posts nothing and says only this (keeper#631); chain_stands: the same, said by the robot from keeper#645 on
resource "aws_cloudwatch_log_metric_filter" "seat" {
  for_each       = local.seats
  name           = "${local.prefix}-seat-${each.key}-alert"
  log_group_name = aws_cloudwatch_log_group.seat[each.key].name
  pattern        = "?\"ALERT devnet-one\" ?\"price=none\" ?\"kind=clock_apart\" ?\"kind=clock_unread\" ?\"kind=chain_stands\""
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
