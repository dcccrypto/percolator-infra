# No cloud call: the provider is mocked. Run: tofu test -var-file=devnet.tfvars -var-file=tests/running.tfvars -var account_id=000000000000
mock_provider "aws" {
  mock_resource "aws_iam_role" { defaults = { arn = "arn:aws:iam::000000000000:role/mock" } }
  mock_resource "aws_sns_topic" { defaults = { arn = "arn:aws:sns:eu-west-2:000000000000:mock" } }
  mock_resource "aws_ecs_cluster" { defaults = { arn = "arn:aws:ecs:eu-west-2:000000000000:cluster/mock" } }
  mock_resource "aws_cloudwatch_log_group" { defaults = { arn = "arn:aws:logs:eu-west-2:000000000000:log-group:mock" } }
  mock_resource "aws_ecs_task_definition" { defaults = { arn = "arn:aws:ecs:eu-west-2:000000000000:task-definition/mock:1" } }
}

# devnet.tfvars records what is applied, and the runs are read on top of it: no run sees recorded seats unless it sets its own
variables {
  plan_read    = "ecs-1231" # hold.tf
  seats        = {}
  snap_url     = ""
  pushfeed_env = {}
}

run "running" {
  command = apply

  assert {
    condition     = length(distinct([for s in aws_subnet.public : s.availability_zone])) == 2 && alltrue([for s in aws_subnet.public : startswith(s.availability_zone, "eu-west-2")])
    error_message = "two London zones"
  }
  assert {
    condition     = alltrue([for s in aws_subnet.public : !coalesce(s.map_public_ip_on_launch, false)])
    error_message = "only tasks get public IPs"
  }
  assert {
    condition     = length(aws_vpc_security_group_egress_rule.task) == 3 && length(aws_security_group.task.ingress) == 0
    error_message = "outbound 443 and 7844 only, nothing inbound"
  }
  assert {
    condition     = aws_ecs_service.stack.desired_count == 1 && aws_ecs_service.stack.deployment_maximum_percent == 100 && aws_ecs_service.stack.deployment_minimum_healthy_percent == 0 && aws_ecs_service.stack.availability_zone_rebalancing == "DISABLED"
    error_message = "never two tasks: the old one stops before the new one starts"
  }
  assert {
    condition     = length(jsondecode(aws_ecs_task_definition.stack.container_definitions)) == 1 && aws_ecs_task_definition.stack.cpu == "512" && aws_ecs_task_definition.stack.memory == "2048" && one(aws_ecs_task_definition.stack.runtime_platform).cpu_architecture == "ARM64"
    error_message = "one ARM container, 0.5 vCPU, 2 GB"
  }
  assert {
    condition = alltrue([for c in jsondecode(aws_ecs_task_definition.stack.container_definitions) :
    c.readonlyRootFilesystem && !can(c.privileged) && length(try(c.linuxParameters.capabilities.add, ["?"])) == 0 && length(setsubtract(["AUDIT_WRITE", "FSETID", "MKNOD", "NET_BIND_SERVICE", "NET_RAW", "SETFCAP", "SETPCAP", "SYS_CHROOT"], c.linuxParameters.capabilities.drop)) == 0])
    error_message = "read-only root, no extra capability"
  }
  # secrets come from exactly these parameters and nowhere else; a first start needs two
  assert {
    condition = toset([for s in jsondecode(aws_ecs_task_definition.stack.container_definitions)[0].secrets : "${s.name}=${s.valueFrom}"]) == toset([
      "KEEPER_KEYPAIR=arn:aws:ssm:eu-west-2:000000000000:parameter/percolator-devnet/keeper-keypair",
      "RPC_URLS=arn:aws:ssm:eu-west-2:000000000000:parameter/percolator-devnet/rpc-urls",
    ])
    error_message = "the keeper key and the keyed RPC url, from Parameter Store"
  }
  assert {
    condition     = alltrue([for e in jsondecode(aws_ecs_task_definition.stack.container_definitions)[0].environment : !contains(["KEEPER_KEYPAIR", "PUSHER_KEYPAIR", "PUSHFEED_KEYPAIR", "HERMES_KEY", "TUNNEL_TOKEN", "RPC_URLS", "INDEXER_WS_URL", "SENTRY_DSN"], e.name)])
    error_message = "no secret as a plain environment value"
  }
  assert {
    condition = alltrue([for s in jsondecode(aws_iam_role_policy.exec.policy).Statement :
    !contains(s.Action, "ssm:GetParameters") || (length(s.Resource) == 2 && alltrue([for r in s.Resource : startswith(r, "arn:aws:ssm:eu-west-2:000000000000:parameter/percolator-devnet/") && !strcontains(r, "*")]))])
    error_message = "the role reads exactly its own parameters"
  }
  assert {
    condition     = alltrue(flatten([for s in jsondecode(aws_iam_role_policy.task.policy).Statement : [for a in s.Action : startswith(a, "s3:")]])) && alltrue(flatten([for s in jsondecode(aws_iam_role_policy.task.policy).Statement : [for r in s.Resource : startswith(r, "arn:aws:s3:::percolator-devnet-indexer-")]]))
    error_message = "the container may only use the database bucket: no secret is readable from inside it"
  }
  assert {
    condition     = aws_s3_bucket_versioning.indexer.versioning_configuration[0].status == "Enabled" && alltrue(flatten([for s in jsondecode(aws_iam_role_policy.task.policy).Statement : [for a in s.Action : !strcontains(a, "Version") && !strcontains(a, "*") && a != "s3:DeleteBucket"]]))
    error_message = "the task cannot destroy the copy's history: versions are kept and it may not delete them"
  }
  assert {
    condition     = aws_s3_bucket_lifecycle_configuration.indexer.rule[0].expiration[0].expired_object_delete_marker == true
    error_message = "delete markers are removed, or listings slow down"
  }
  # the database copy: the settings file, filled with this account's bucket and the copy's name (aws/rehearse/dbcopy.py shows what the settings do)
  assert {
    condition     = strcontains(local.litestream_config, "monitor-interval: 60s") && strcontains(local.litestream_config, "bucket: percolator-devnet-indexer-000000000000\n") && strcontains(local.litestream_config, "path: ${var.indexer_copy}\n")
    error_message = "the database copy makes a file a minute, to this account's bucket and the named copy"
  }
  assert {
    condition     = one([for e in jsondecode(aws_ecs_task_definition.stack.container_definitions)[0].environment : e.value if e.name == "LITESTREAM_GZ_B64"]) == base64gzip(local.litestream_config)
    error_message = "the task gets those settings"
  }
  # the health check judges the supervisor only
  assert {
    condition = alltrue([for c in jsondecode(aws_ecs_task_definition.stack.container_definitions) :
    strcontains(c.healthCheck.command[3], "/run/sup/heartbeat") && !strcontains(c.healthCheck.command[3], "fetch(") && !strcontains(c.healthCheck.command[3], "http") && c.stopTimeout >= 100])
    error_message = "health = the supervisor's heartbeat; a slow indexer or one crashing process must not replace the task"
  }
  assert {
    condition     = one([for e in jsondecode(aws_ecs_task_definition.stack.container_definitions)[0].environment : e.value if e.name == "LIVE"]) == "on" && alltrue([for e in jsondecode(aws_ecs_task_definition.stack.container_definitions)[0].environment : e.value == "off" if contains(["PUSHFEED", "PYTH_PUSHER", "KEEPER_WS_URL"], e.name)])
    error_message = "signs only with live = true; price pushers off; the second keeper has no websocket"
  }
  assert {
    condition     = length(aws_cloudwatch_metric_alarm.down) == 1 && aws_cloudwatch_metric_alarm.down[0].treat_missing_data == "breaching"
    error_message = "a missing task raises an alarm"
  }
  assert {
    condition     = strcontains(aws_cloudwatch_log_metric_filter.process.pattern, "ALERT devnet-one") && aws_cloudwatch_metric_alarm.process.metric_name == "process_alerts" && aws_cloudwatch_metric_alarm.process.threshold == 1 && length(aws_cloudwatch_metric_alarm.process.alarm_actions) == 1
    error_message = "a stuck process inside the task raises an alarm"
  }
  assert {
    condition     = length(aws_budgets_budget.month) == 1 && aws_budgets_budget.month[0].limit_amount == "75" && !one(aws_budgets_budget.month[0].cost_types).include_credit && length(aws_budgets_budget.month[0].notification) == 3
    error_message = "a 75 USD budget alert on usage before credits"
  }
}

run "nothing_runs_and_nothing_signs_by_default" {
  command = plan
  variables { # null = the default of variables.tf, whatever the var files say
    run              = null
    live             = null
    longtail_pushers = null
    pyth_pusher      = null
    tunnel           = null
    indexer_own_key  = null
    keeper           = null
    limits_store     = null
  }
  assert {
    condition     = !contains([for e in jsondecode(aws_ecs_task_definition.stack.container_definitions)[0].environment : e.name], "KEEPER")
    error_message = "the launch keeper by default"
  }
  assert {
    condition     = aws_ecs_service.stack.desired_count == 0 && length(aws_cloudwatch_metric_alarm.down) == 0
    error_message = "no task, no task alarm"
  }
  assert {
    condition     = alltrue([for e in jsondecode(aws_ecs_task_definition.stack.container_definitions)[0].environment : e.value == "off" if contains(["LIVE", "PUSHFEED", "PYTH_PUSHER"], e.name)])
    error_message = "dry and no price pushers by default"
  }
  assert {
    condition     = toset([for s in jsondecode(aws_ecs_task_definition.stack.container_definitions)[0].secrets : s.name]) == toset(["KEEPER_KEYPAIR", "RPC_URLS"])
    error_message = "no switch on by default"
  }
}

run "each_switch_adds_its_parameters" {
  command = apply
  variables {
    tunnel          = true
    indexer_own_key = true
    pyth_pusher     = true
  }
  assert {
    condition     = toset([for s in jsondecode(aws_ecs_task_definition.stack.container_definitions)[0].secrets : s.name]) == toset(["KEEPER_KEYPAIR", "RPC_URLS", "TUNNEL_TOKEN", "INDEXER_WS_URL", "PUSHER_KEYPAIR", "HERMES_KEY"])
    error_message = "tunnel, own indexer key and Pyth pusher"
  }
  assert {
    condition     = one([for e in jsondecode(aws_ecs_task_definition.stack.container_definitions)[0].environment : e.value if e.name == "PYTH_PUSHER"]) == "on" && one([for e in jsondecode(aws_ecs_task_definition.stack.container_definitions)[0].environment : e.value if e.name == "PUSHER_PUBKEY"]) == "DdPgeMUwWteU7rQF7XqehhrSmoWs2vE7hV8JkBUuhKDy"
    error_message = "the pusher is switched on with its address"
  }
}

run "the_limit_store_adds_its_token_and_nothing_else" {
  command = apply
  variables {
    tunnel       = true
    limits_store = true
  }
  assert {
    condition     = toset([for s in jsondecode(aws_ecs_task_definition.stack.container_definitions)[0].secrets : s.name]) == toset(["KEEPER_KEYPAIR", "RPC_URLS", "TUNNEL_TOKEN", "LIMITS_TOKEN"])
    error_message = "the store's token, from its parameter"
  }
  assert {
    condition     = one([for s in jsondecode(aws_ecs_task_definition.stack.container_definitions)[0].secrets : s.valueFrom if s.name == "LIMITS_TOKEN"]) == "arn:aws:ssm:eu-west-2:000000000000:parameter/percolator-devnet/limits-token"
    error_message = "its own parameter"
  }
  assert {
    condition     = contains(one([for s in jsondecode(aws_iam_role_policy.exec.policy).Statement : s.Resource if contains(s.Action, "ssm:GetParameters")]), "arn:aws:ssm:eu-west-2:000000000000:parameter/percolator-devnet/limits-token")
    error_message = "the task's starter may read it"
  }
}
run "refuses_a_limit_store_without_the_tunnel" {
  command = plan
  variables {
    tunnel       = false
    limits_store = true
  }
  expect_failures = [terraform_data.ready]
}

# hold.tf: what ecs.py changed is not in tofu's state, so no plan and no apply until somebody gives the word
run "refused_while_held" {
  command = plan
  variables { plan_read = "" }
  expect_failures = [terraform_data.ready]
}
run "refused_with_another_word" {
  command = plan
  variables { plan_read = "yes" }
  expect_failures = [terraform_data.ready]
}
run "refused_while_held_with_a_seat_alone_too" { # an apply with -target of one seat does not look at `ready`
  command = plan
  variables {
    plan_read = ""
    seats     = { a = { pubkey = "5zKbWgq1dotkTrSeS6NBNEPWK5PMsnfmTHsGMoqtmtj2", moved_key = true } }
  }
  expect_failures = [terraform_data.ready, terraform_data.seats_ready]
}

run "refuses_unpinned_image" {
  command = plan
  variables { image = "ghcr.io/dcccrypto/percolator-devnet-one:latest" }
  expect_failures = [terraform_data.ready]
}
run "refuses_a_mac_key" {
  command = plan
  variables { keeper_pubkey = "CaRitkB3TRkZJoPuRbSYm5ChqBriDU1W3pqXBXwBnpBd" }
  expect_failures = [terraform_data.ready]
}
run "refuses_one_key_for_keeper_and_pusher" {
  command = plan
  variables {
    pyth_pusher   = true
    pusher_pubkey = "E5W7TWXFGL32ZryuJNEGCa4bEb4LyhtN2ouQ8s4kQ8hd"
  }
  expect_failures = [terraform_data.ready]
}
run "refuses_an_admin_key" {
  command = plan
  variables { keeper_pubkey = "D7nJbvUtW5hpWkUHY2qf4Xb69WLG72bUkoNjparfeYMm" } # upgrade authority in the manifest
  expect_failures = [terraform_data.ready]
}
run "refuses_the_guard_keeper_of_the_mac" {
  command = plan
  variables { keeper_pubkey = "EYuzNkhCuWmZGa8Vzh8HWZtrKRBZMXEjUPH4Pcjbp5aN" }
  expect_failures = [terraform_data.ready]
}
run "refuses_a_mac_key_for_the_pusher" {
  command = plan
  variables {
    pyth_pusher   = true
    pusher_pubkey = "B8WKsN9shHtSMZ4fmuGP5F8cqGtfz7wahxK2yD7KtDYc"
  }
  expect_failures = [terraform_data.ready]
}
run "refuses_a_keyed_upstream_as_a_setting" {
  command = plan
  variables { gw_upstreams = "https://devnet.helius-rpc.com/?api-key=not-a-real-key" }
  expect_failures = [var.gw_upstreams]
}
run "refuses_a_keyed_websocket_as_a_setting" {
  command = plan
  variables { keeper_ws_url = "wss://devnet.helius-rpc.com/?api-key=not-a-real-key" }
  expect_failures = [var.keeper_ws_url]
}
run "refuses_to_run_without_an_alert_address" {
  command = plan
  variables { alert_email = null }
  expect_failures = [terraform_data.ready]
}
run "refuses_longtail_pushers_without_their_key" {
  command = plan
  variables { longtail_pushers = true }
  expect_failures = [terraform_data.ready]
}
run "refuses_a_key_in_the_path_of_an_upstream" {
  command = plan
  variables { gw_upstreams = "https://rpc.example.invalid/v2/notarealkeynotarealkey123" }
  expect_failures = [var.gw_upstreams]
}
run "refuses_a_keyed_pool_rpc_for_longtail" {
  command = plan
  variables { pushfeed_env = { PFP_POOL_RPC_URL = "https://mainnet.helius-rpc.com/?api-key=not-a-real-key" } }
  expect_failures = [var.pushfeed_env]
}
run "refuses_a_mac_pusher_for_longtail" {
  command = plan
  variables {
    longtail_pushers = true
    pushfeed_pubkey  = "ErU5mjgtzsYMKA9bcAgmDZrSak6G2wqtLghDTcyZS4Wt"
  }
  expect_failures = [terraform_data.ready]
}
run "refuses_another_region" {
  command = plan
  variables { azs = { a = "eu-west-2a", b = "eu-west-1a" } }
  expect_failures = [var.azs]
}
run "refuses_one_zone_twice" {
  command = plan
  variables { azs = { a = "eu-west-2a", b = "eu-west-2a" } }
  expect_failures = [var.azs]
}
run "refuses_long_log_retention" {
  command = plan
  variables { log_days = 30 }
  expect_failures = [var.log_days]
}

# ---- the long-tail price seats (seats.tf) --------------------------------------------------------------------------------------------------
run "no_seat_by_default" {
  command = plan
  variables {
    seats = null # the default of variables.tf
  }
  assert {
    condition     = length(aws_ecs_task_definition.seat) == 0 && length(aws_ecs_service.seat_a) == 0 && length(aws_ecs_service.seat_b) == 0 && length(aws_cloudwatch_log_group.seat) == 0
    error_message = "nothing of a seat without the setting"
  }
}

run "two_seats" {
  command = apply
  variables {
    image = "ghcr.io/dcccrypto/percolator-devnet-one@sha256:1111111111111111111111111111111111111111111111111111111111111111"
    seats = {
      a = { pubkey = "5zKbWgq1dotkTrSeS6NBNEPWK5PMsnfmTHsGMoqtmtj2", moved_key = true, run = true, live = true, tunnel = true }
      b = { pubkey = "F3Hi7takka81FwyDXwdWEko7ohobfGZrr5h2Vnu7JjyC", moved_key = true, run = true, orders_live = true }
    }
  }
  assert {
    condition     = local.seats["a"].subnet == "a" && local.seats["b"].subnet == "b" && aws_subnet.public["a"].availability_zone != aws_subnet.public["b"].availability_zone && length(one(aws_ecs_service.seat_a[0].network_configuration).subnets) == 1 && length(one(aws_ecs_service.seat_b[0].network_configuration).subnets) == 1
    error_message = "each seat in its own zone"
  }
  assert {
    condition     = alltrue([for s in [aws_ecs_service.seat_a[0], aws_ecs_service.seat_b[0]] : s.desired_count == 1 && s.deployment_maximum_percent == 100 && s.deployment_minimum_healthy_percent == 0 && s.availability_zone_rebalancing == "DISABLED" && s.wait_for_steady_state])
    error_message = "one task per seat, never two with one key, and a settled one before the apply goes on"
  }
  # ECS reads these disks back with no iam at all (seen on the deployed tasks): naming one replaces both seat tasks in every plan
  assert {
    condition     = alltrue([for d in aws_ecs_task_definition.seat : alltrue([for v in d.volume : try(v.efs_volume_configuration[0].authorization_config[0].iam, null) == null if length(v.efs_volume_configuration) > 0]) && length([for v in d.volume : v if length(v.efs_volume_configuration) > 0]) == 2])
    error_message = "a seat disk names no iam"
  }
  assert {
    condition     = alltrue([for d in aws_ecs_task_definition.seat : d.cpu == "256" && d.memory == "2048" && one(d.runtime_platform).cpu_architecture == "ARM64" && d.task_role_arn == null])
    error_message = "a small ARM task with no AWS role of its own"
  }
  assert {
    condition = alltrue([for d in aws_ecs_task_definition.seat : alltrue([for c in jsondecode(d.container_definitions) :
    c.image == var.image && c.readonlyRootFilesystem && length(try(c.linuxParameters.capabilities.add, ["?"])) == 0 && length(c.linuxParameters.capabilities.drop) == 8 && strcontains(c.healthCheck.command[3], "/run/sup/heartbeat")])])
    error_message = "the one image, hardened like the main task"
  }
  assert {
    condition = toset([for s in jsondecode(aws_ecs_task_definition.seat["a"].container_definitions)[0].secrets : "${s.name}=${s.valueFrom}"]) == toset([
      for n, p in { PUSHFEED_KEYPAIR = "keypair", RPC_URLS = "rpc-urls", ORDERS_WS_KEY = "ws-key", POOL_KEY_1 = "pool-key-1", POOL_KEY_3 = "pool-key-3", TUNNEL_TOKEN = "tunnel-token" } :
      "${n}=arn:aws:ssm:eu-west-2:000000000000:parameter/percolator-devnet/seat-a-${p}"
    ]) && toset([for s in jsondecode(aws_ecs_task_definition.seat["b"].container_definitions)[0].secrets : s.name]) == toset(["PUSHFEED_KEYPAIR", "RPC_URLS", "ORDERS_WS_KEY", "POOL_KEY_1", "POOL_KEY_3"])
    error_message = "each seat has its own parameters: the providers name the pool keys, the tunnel is a switch"
  }
  assert {
    condition = alltrue([for k, p in aws_iam_role_policy.seat_exec : alltrue([for s in jsondecode(p.policy).Statement :
    !contains(s.Action, "ssm:GetParameters") || alltrue([for r in s.Resource : startswith(r, "arn:aws:ssm:eu-west-2:000000000000:parameter/percolator-devnet/seat-${k}-")])])])
    error_message = "a seat's role reads its own parameters only"
  }
  assert {
    condition = alltrue([for k, d in aws_ecs_task_definition.seat : alltrue([
      one([for e in jsondecode(d.container_definitions)[0].environment : e.value if e.name == "ROLE"]) == "seat",
      strcontains(one([for e in jsondecode(d.container_definitions)[0].environment : e.value if e.name == "DENY_PUBKEYS"]), "ErU5mjgtzsYMKA9bcAgmDZrSak6G2wqtLghDTcyZS4Wt"),
      strcontains(one([for e in jsondecode(d.container_definitions)[0].environment : e.value if e.name == "DENY_PUBKEYS"]), "CybhmHCCfYaevK86jkNZx7mYaZLWAdZ67VRxSoo2U5E5"),
      strcontains(one([for e in jsondecode(d.container_definitions)[0].environment : e.value if e.name == "DENY_PUBKEYS"]), "E5W7TWXFGL32ZryuJNEGCa4bEb4LyhtN2ouQ8s4kQ8hd"),
      length([for e in jsondecode(d.container_definitions)[0].environment : e if contains(["PUSHFEED_KEYPAIR", "RPC_URLS", "ORDERS_WS_KEY", "POOL_KEY_1", "POOL_KEY_3", "TUNNEL_TOKEN"], e.name)]) == 0,
    ])])
    error_message = "a seat runs as a seat, denies the Mac's, admin and keeper keys, and has no secret as a plain value"
  }
  assert {
    condition     = one([for e in jsondecode(aws_ecs_task_definition.seat["a"].container_definitions)[0].environment : e.value if e.name == "SEAT_IDX"]) == "1" && one([for e in jsondecode(aws_ecs_task_definition.seat["b"].container_definitions)[0].environment : e.value if e.name == "SEAT_IDX"]) == "2" && one([for e in jsondecode(aws_ecs_task_definition.seat["a"].container_definitions)[0].environment : e.value if e.name == "SET_KEYS"]) == join(",", var.set_pubkeys)
    error_message = "a holds the set's key 1, b its key 2"
  }
  # one setting each: the robot's and the price server's
  assert {
    condition     = one([for e in jsondecode(aws_ecs_task_definition.seat["a"].container_definitions)[0].environment : e.value if e.name == "LIVE"]) == "on" && one([for e in jsondecode(aws_ecs_task_definition.seat["a"].container_definitions)[0].environment : e.value if e.name == "ORDERS"]) == "dry" && one([for e in jsondecode(aws_ecs_task_definition.seat["b"].container_definitions)[0].environment : e.value if e.name == "LIVE"]) == "off" && one([for e in jsondecode(aws_ecs_task_definition.seat["b"].container_definitions)[0].environment : e.value if e.name == "ORDERS"]) == "live"
    error_message = "each seat's robot and price server go live only when told to, each by its own setting"
  }
  assert {
    condition     = one([for e in jsondecode(aws_ecs_task_definition.seat["a"].container_definitions)[0].environment : e.value if e.name == "PFP_TICK_PHASE_MS"]) == "3333" && one([for e in jsondecode(aws_ecs_task_definition.seat["b"].container_definitions)[0].environment : e.value if e.name == "PFP_TICK_PHASE_MS"]) == "6666"
    error_message = "the three seats post a third of a round apart"
  }
  assert {
    condition     = [for p in jsondecode(one([for e in jsondecode(aws_ecs_task_definition.seat["a"].container_definitions)[0].environment : e.value if e.name == "ROBOT_PROVIDERS"])) : try(p.key, "")] == ["POOL_KEY_1", "", "POOL_KEY_3"] && jsondecode(one([for e in jsondecode(aws_ecs_task_definition.seat["a"].container_definitions)[0].environment : e.value if e.name == "ROBOT_PROVIDERS"]))[1].callsPerSecond == 0.3 && jsondecode(one([for e in jsondecode(aws_ecs_task_definition.seat["a"].container_definitions)[0].environment : e.value if e.name == "FEED_PROVIDERS"]))[1].callsPerSecond == 0.6
    error_message = "Helius in places 1 and 3, mainnet-beta in place 2 inside its limit per address (0.3 robot + 0.6 feed)"
  }
  assert {
    condition     = [for p in jsondecode(one([for e in jsondecode(aws_ecs_task_definition.seat["a"].container_definitions)[0].environment : e.value if e.name == "ROBOT_PROVIDERS"])) : try(p.sameOperator, false)] == [false, false, true] && one([for e in jsondecode(aws_ecs_task_definition.seat["a"].container_definitions)[0].environment : e.value if e.name == "PFP_MAX_TOKENS"]) == "100"
    error_message = "the second Helius entry says that it is Helius again, and the tokens are held to what the plan carries"
  }
  assert {
    condition     = toset(keys(aws_cloudwatch_metric_alarm.seat_down)) == toset(["a", "b"]) && alltrue([for a in aws_cloudwatch_metric_alarm.seat_down : a.treat_missing_data == "breaching" && length(a.alarm_actions) == 1])
    error_message = "a missing seat raises an alarm"
  }
  assert {
    condition     = toset(keys(aws_cloudwatch_metric_alarm.seat_process)) == toset(["a", "b"]) && alltrue([for k, f in aws_cloudwatch_log_metric_filter.seat : f.pattern == "?\"ALERT devnet-one\" ?\"price=none\" ?\"kind=clock_apart\" ?\"kind=clock_unread\" ?\"kind=chain_stands\"" && aws_cloudwatch_metric_alarm.seat_process[k].metric_name == f.metric_transformation[0].name])
    error_message = "a seat that reads or lands nothing raises its own alarm"
  }
  # what outlives a task: two encrypted disks a seat, one folder each for the robot's user alone, reached by that seat's task and no other
  assert {
    condition     = toset(keys(aws_efs_file_system.seat)) == toset(["a-copy", "a-keep", "b-copy", "b-keep"]) && alltrue([for f in aws_efs_file_system.seat : f.encrypted])
    error_message = "two encrypted disks a seat"
  }
  # EC2 takes only these characters in a security group's description (no apostrophe); the mocks do not check it, the apply fails
  assert {
    condition = alltrue([for g in concat([aws_security_group.task], values(aws_security_group.seat_nfs), values(aws_security_group.seat_disk)) :
    can(regex("^[a-zA-Z0-9 ._:/()#,@\\[\\]+=&;{}!$*-]{1,255}$", g.description))])
    error_message = "a security group description has a character EC2 refuses"
  }
  assert {
    condition     = alltrue([for p in aws_efs_access_point.seat : length(p.posix_user) == 0 && p.root_directory[0].creation_info[0].owner_uid == 10006 && p.root_directory[0].creation_info[0].permissions == "0700"])
    error_message = "one folder for the user of the robot and the server, closed to the others"
  }
  assert {
    condition = alltrue([for k, d in aws_ecs_task_definition.seat : toset([for v in d.volume : v.name if length(v.efs_volume_configuration) > 0]) == toset(["copy", "keep"]) &&
      alltrue([for v in d.volume : length(v.efs_volume_configuration) == 0 || (v.efs_volume_configuration[0].transit_encryption == "ENABLED" && v.efs_volume_configuration[0].file_system_id == aws_efs_file_system.seat["${k}-${v.name}"].id)]) &&
    toset([for m in jsondecode(d.container_definitions)[0].mountPoints : "${m.sourceVolume}:${m.containerPath}"]) == toset(["data:/data", "sup:/run/sup", "tmp:/tmp", "keep:/keep", "copy:/copy"])])
    error_message = "each seat mounts its own two disks, encrypted in transit"
  }
  assert {
    condition     = alltrue([for k, t in aws_efs_mount_target.seat : t.security_groups == toset([aws_security_group.seat_disk[split("-", k)[0]].id]) && t.subnet_id == aws_subnet.public[split("-", k)[0]].id])
    error_message = "a disk is in its seat's zone, behind its seat's own group"
  }
  assert {
    condition = alltrue([for k, r in aws_vpc_security_group_ingress_rule.seat_disk : r.referenced_security_group_id == aws_security_group.seat_nfs[k].id && r.from_port == 2049 && r.to_port == 2049 && r.cidr_ipv4 == null]) && alltrue([
    for k, r in aws_vpc_security_group_egress_rule.seat_nfs : r.referenced_security_group_id == aws_security_group.seat_disk[k].id && r.from_port == 2049 && r.to_port == 2049 && r.cidr_ipv4 == null])
    error_message = "NFS between a seat and its own disks, no address range"
  }
  assert {
    condition     = contains(one(aws_ecs_service.seat_a[0].network_configuration).security_groups, aws_security_group.seat_nfs["a"].id) && contains(one(aws_ecs_service.seat_b[0].network_configuration).security_groups, aws_security_group.seat_nfs["b"].id) && length(aws_security_group.seat_nfs) == 2 && length(aws_security_group.seat_disk) == 2 && length(one(aws_ecs_service.stack.network_configuration).security_groups) == 1
    error_message = "a seat's task reaches its disks; the main task has its one group"
  }
  assert {
    condition     = alltrue([for k, d in aws_ecs_task_definition.seat : one([for e in jsondecode(d.container_definitions)[0].environment : e.value if e.name == "SEAT_KEEP_DIR"]) == "/keep" && one([for e in jsondecode(d.container_definitions)[0].environment : e.value if e.name == "SEAT_COPY_DIR"]) == "/copy" && length([for e in jsondecode(d.container_definitions)[0].environment : e if e.name == "SEAT_LIST_FROM"]) == 0])
    error_message = "the robot and the server are told where to keep"
  }
  # the running task is not touched: a seat never restarts the keeper and the indexer
  assert {
    condition     = length([for e in jsondecode(aws_ecs_task_definition.stack.container_definitions)[0].environment : e if e.name == "ROLE" || e.name == "KEEPER" || startswith(e.name, "PFP_")]) == 0 && one([for e in jsondecode(aws_ecs_task_definition.stack.container_definitions)[0].environment : e.value if e.name == "PUSHFEED"]) == "off"
    error_message = "seats change nothing of the main task"
  }
}

run "a_seat_is_made_stopped_and_dry" {
  command = apply
  variables {
    seats = { a = { pubkey = "5zKbWgq1dotkTrSeS6NBNEPWK5PMsnfmTHsGMoqtmtj2", moved_key = true } }
  }
  assert {
    condition     = aws_ecs_service.seat_a[0].desired_count == 0 && length(aws_cloudwatch_metric_alarm.seat_down) == 0 && length(aws_ecs_service.seat_b) == 0
    error_message = "parameters first, then the task"
  }
  assert {
    condition     = one([for e in jsondecode(aws_ecs_task_definition.seat["a"].container_definitions)[0].environment : e.value if e.name == "LIVE"]) == "off" && one([for e in jsondecode(aws_ecs_task_definition.seat["a"].container_definitions)[0].environment : e.value if e.name == "ORDERS"]) == "dry"
    error_message = "dry by default"
  }
}

run "a_seat_takes_a_list_when_told_to" {
  command = plan
  variables {
    seats = { a = { pubkey = "5zKbWgq1dotkTrSeS6NBNEPWK5PMsnfmTHsGMoqtmtj2", moved_key = true, list_from = "/copy/user-feeds.json" } }
  }
  assert {
    condition     = local.seat_environment["a"].SEAT_LIST_FROM == "/copy/user-feeds.json"
    error_message = "the robot is given the file"
  }
}
run "refuses_a_list_from_outside_the_seats_disks" {
  command = plan
  variables {
    seats = { a = { pubkey = "5zKbWgq1dotkTrSeS6NBNEPWK5PMsnfmTHsGMoqtmtj2", moved_key = true, list_from = "/run/sup/secrets/pushfeed/keypair.json" } }
  }
  expect_failures = [var.seats]
}

run "a_moved_seat_is_let_off_its_own_key_and_nothing_else" {
  command = plan
  variables {
    seats = {
      a = { pubkey = "5zKbWgq1dotkTrSeS6NBNEPWK5PMsnfmTHsGMoqtmtj2", moved_key = true }
      b = { pubkey = "F3Hi7takka81FwyDXwdWEko7ohobfGZrr5h2Vnu7JjyC", moved_key = true }
    }
  }
  assert {
    condition = alltrue([for k, own in { a = "5zKbWgq1dotkTrSeS6NBNEPWK5PMsnfmTHsGMoqtmtj2", b = "F3Hi7takka81FwyDXwdWEko7ohobfGZrr5h2Vnu7JjyC" } :
      !contains(split(",", local.seat_environment[k].DENY_PUBKEYS), own)
      && contains(split(",", local.seat_environment[k].DENY_PUBKEYS), "ErU5mjgtzsYMKA9bcAgmDZrSak6G2wqtLghDTcyZS4Wt")
    && length(split(",", local.seat_environment[k].DENY_PUBKEYS)) == length(var.mac_pubkeys) + length(var.push_admin_pubkeys) + 1])
    error_message = "a moved seat is let off its own key and nothing else"
  }
}

# a new key that the set names (put in on chain first): no moved_key
run "a_seat_with_a_new_key_of_the_set" {
  command = plan
  variables {
    set_pubkeys = ["ErU5mjgtzsYMKA9bcAgmDZrSak6G2wqtLghDTcyZS4Wt", "3yFwqXBfZY4jBVUafQ1YEXw189y2dN3V5KQq9uzBDy1E", "F3Hi7takka81FwyDXwdWEko7ohobfGZrr5h2Vnu7JjyC"]
    seats       = { a = { pubkey = "3yFwqXBfZY4jBVUafQ1YEXw189y2dN3V5KQq9uzBDy1E" } }
  }
  assert {
    condition     = contains(split(",", local.seat_environment["a"].DENY_PUBKEYS), "5zKbWgq1dotkTrSeS6NBNEPWK5PMsnfmTHsGMoqtmtj2")
    error_message = "without moved_key every Mac key stays refused"
  }
}

run "refuses_a_mac_key_for_a_seat" {
  command = plan
  variables {
    seats = { a = { pubkey = "5zKbWgq1dotkTrSeS6NBNEPWK5PMsnfmTHsGMoqtmtj2" } }
  }
  expect_failures = [terraform_data.seats_ready]
}
run "refuses_a_key_that_is_not_at_the_seats_place" {
  command = plan
  variables {
    seats = { a = { pubkey = "F3Hi7takka81FwyDXwdWEko7ohobfGZrr5h2Vnu7JjyC", moved_key = true } }
  }
  expect_failures = [terraform_data.seats_ready]
}
run "refuses_a_moved_key_that_is_not_a_movable_price_key" {
  command = plan
  variables {
    set_pubkeys = ["5zKbWgq1dotkTrSeS6NBNEPWK5PMsnfmTHsGMoqtmtj2", "ErU5mjgtzsYMKA9bcAgmDZrSak6G2wqtLghDTcyZS4Wt", "F3Hi7takka81FwyDXwdWEko7ohobfGZrr5h2Vnu7JjyC"]
    seats       = { a = { pubkey = "ErU5mjgtzsYMKA9bcAgmDZrSak6G2wqtLghDTcyZS4Wt", moved_key = true } }
  }
  expect_failures = [terraform_data.seats_ready]
}
run "refuses_the_price_set_admin_on_a_seat" {
  command = plan
  variables {
    set_pubkeys = ["ErU5mjgtzsYMKA9bcAgmDZrSak6G2wqtLghDTcyZS4Wt", "CybhmHCCfYaevK86jkNZx7mYaZLWAdZ67VRxSoo2U5E5", "F3Hi7takka81FwyDXwdWEko7ohobfGZrr5h2Vnu7JjyC"]
    seats       = { a = { pubkey = "CybhmHCCfYaevK86jkNZx7mYaZLWAdZ67VRxSoo2U5E5" } }
  }
  expect_failures = [terraform_data.seats_ready]
}
run "refuses_the_keeper_key_on_a_seat" {
  command = plan
  variables {
    set_pubkeys = ["ErU5mjgtzsYMKA9bcAgmDZrSak6G2wqtLghDTcyZS4Wt", "E5W7TWXFGL32ZryuJNEGCa4bEb4LyhtN2ouQ8s4kQ8hd", "F3Hi7takka81FwyDXwdWEko7ohobfGZrr5h2Vnu7JjyC"]
    seats       = { a = { pubkey = "E5W7TWXFGL32ZryuJNEGCa4bEb4LyhtN2ouQ8s4kQ8hd" } }
  }
  expect_failures = [terraform_data.seats_ready]
}
run "refuses_an_upgrade_key_on_a_seat" {
  command = plan
  variables {
    set_pubkeys = ["ErU5mjgtzsYMKA9bcAgmDZrSak6G2wqtLghDTcyZS4Wt", "D7nJbvUtW5hpWkUHY2qf4Xb69WLG72bUkoNjparfeYMm", "F3Hi7takka81FwyDXwdWEko7ohobfGZrr5h2Vnu7JjyC"]
    seats       = { a = { pubkey = "D7nJbvUtW5hpWkUHY2qf4Xb69WLG72bUkoNjparfeYMm" } }
  }
  expect_failures = [terraform_data.seats_ready]
}
run "refuses_one_key_for_both_seats" {
  command = plan
  variables {
    seats = { a = { pubkey = "5zKbWgq1dotkTrSeS6NBNEPWK5PMsnfmTHsGMoqtmtj2", moved_key = true }, b = { pubkey = "5zKbWgq1dotkTrSeS6NBNEPWK5PMsnfmTHsGMoqtmtj2", moved_key = true } }
  }
  expect_failures = [terraform_data.seats_ready]
}
run "refuses_to_run_an_unpinned_seat" {
  command = plan
  variables {
    run   = false
    image = "ghcr.io/dcccrypto/percolator-devnet-one:latest"
    seats = { a = { pubkey = "5zKbWgq1dotkTrSeS6NBNEPWK5PMsnfmTHsGMoqtmtj2", moved_key = true, run = true } }
  }
  expect_failures = [terraform_data.seats_ready]
}
run "refuses_a_running_seat_without_an_alert_address" {
  command = plan
  variables {
    alert_email = null
    run         = false
    image       = "ghcr.io/dcccrypto/percolator-devnet-one@sha256:1111111111111111111111111111111111111111111111111111111111111111"
    seats       = { a = { pubkey = "5zKbWgq1dotkTrSeS6NBNEPWK5PMsnfmTHsGMoqtmtj2", moved_key = true, run = true } }
  }
  expect_failures = [terraform_data.seats_ready]
}
run "refuses_seats_beside_the_old_switch" {
  command = plan
  variables {
    longtail_pushers = true
    pushfeed_pubkey  = "DdPgeMUwWteU7rQF7XqehhrSmoWs2vE7hV8JkBUuhKDy"
    seats            = { a = { pubkey = "5zKbWgq1dotkTrSeS6NBNEPWK5PMsnfmTHsGMoqtmtj2", moved_key = true } }
  }
  expect_failures = [terraform_data.seats_ready]
}
run "refuses_a_third_seat" {
  command = plan
  variables {
    seats = { c = { pubkey = "7Np41oeYqPefeNQEHSv1UDhYrehxin3NStELsSKCT4K2" } }
  }
  expect_failures = [var.seats]
}
run "refuses_a_key_in_the_providers" {
  command = plan
  variables {
    robot_providers = "[{\"url\":\"https://rpc.example/?api-key=not-a-real-key\"}]"
  }
  expect_failures = [var.robot_providers]
}
run "refuses_a_key_in_the_feed_providers" {
  command = plan
  variables {
    feed_providers = "[{\"url\":\"https://rpc.example/?api-key=not-a-real-key\"}]"
  }
  expect_failures = [var.feed_providers]
}

# ---- the saver (keeper = "saver") -------------------------------------------------------------------------------------------------------------
run "the_saver_and_the_outsider" {
  command = apply
  variables {
    keeper        = "saver"
    watch_pubkeys = ["3yFwqXBfZY4jBVUafQ1YEXw189y2dN3V5KQq9uzBDy1E"]
  }
  assert {
    condition     = toset([for s in jsondecode(aws_ecs_task_definition.stack.container_definitions)[0].secrets : s.name]) == toset(["KEEPER_KEYPAIR", "RPC_URLS", "SAVER_RPC_URL"])
    error_message = "the saver's keyed node is a parameter"
  }
  assert {
    condition     = one([for e in jsondecode(aws_ecs_task_definition.stack.container_definitions)[0].environment : e.value if e.name == "KEEPER"]) == "saver" && length(split(",", one([for e in jsondecode(aws_ecs_task_definition.stack.container_definitions)[0].environment : e.value if e.name == "SAVER_NODES"]))) == 2 && length(split(",", one([for e in jsondecode(aws_ecs_task_definition.stack.container_definitions)[0].environment : e.value if e.name == "OUTSIDER_NODES"]))) == 2 && one([for e in jsondecode(aws_ecs_task_definition.stack.container_definitions)[0].environment : e.value if e.name == "KEEPER_KEYS"]) == "E5W7TWXFGL32ZryuJNEGCa4bEb4LyhtN2ouQ8s4kQ8hd,3yFwqXBfZY4jBVUafQ1YEXw189y2dN3V5KQq9uzBDy1E"
    error_message = "three nodes for the saver with the keyed one, and the outsider counts every keeper's key"
  }
}
run "refuses_a_saver_with_two_nodes" {
  command = plan
  variables {
    keeper           = "saver"
    saver_keyed_node = false
  }
  expect_failures = [terraform_data.ready]
}
run "refuses_a_keyed_saver_node_as_a_setting" {
  command = plan
  variables {
    saver_nodes = ["https://devnet.helius-rpc.com/?api-key=not-a-real-key"]
  }
  expect_failures = [var.saver_nodes]
}
run "refuses_an_outsider_with_one_node" {
  command = plan
  variables {
    outsider_nodes = ["https://api.devnet.solana.com"]
  }
  expect_failures = [var.outsider_nodes]
}
run "refuses_an_unknown_keeper" {
  command = plan
  variables {
    keeper = "both"
  }
  expect_failures = [var.keeper]
}
run "refuses_a_named_server_with_a_key" {
  command = plan
  variables {
    orders_peers = ["wss://a.example/?k=1", "wss://b.example", "wss://c.example"]
  }
  expect_failures = [var.orders_peers]
}

# ---- the helper beside the Mac's, and the alarm for a keeper that has gone quiet (both off unless asked for) ------------------------------
run "no_helper_and_no_quiet_alarm_unless_asked" {
  command = plan
  variables { keeper = "saver" }
  assert {
    condition     = alltrue([for e in jsondecode(aws_ecs_task_definition.stack.container_definitions)[0].environment : !startswith(e.name, "HELPER") && e.name != "QUIET_KEEPERS"])
    error_message = "nothing changes for a task without them"
  }
  assert {
    condition     = length(aws_cloudwatch_metric_alarm.quiet) == 0 && length(aws_cloudwatch_log_metric_filter.quiet) == 0 && alltrue([for s in jsondecode(aws_ecs_task_definition.stack.container_definitions)[0].secrets : s.name != "HELPER_KEYPAIR"])
    error_message = "no alarm and no parameter for them"
  }
}
run "a_helper_has_its_own_parameter_and_starts_dry" {
  command = plan
  variables {
    keeper        = "saver"
    helper        = true
    helper_pubkey = "7Np41oeYqPefeNQEHSv1UDhYrehxin3NStELsSKCT4K2"
    quiet_keepers = "saver:mac=HzXi7byo6QtTGPcf4bHCb6qaP5GiVfm5sanKxCcRf912"
  }
  assert {
    condition     = contains([for s in jsondecode(aws_ecs_task_definition.stack.container_definitions)[0].secrets : "${s.name}=${s.valueFrom}"], "HELPER_KEYPAIR=arn:aws:ssm:eu-west-2:000000000000:parameter/percolator-devnet/helper-keypair")
    error_message = "the helper's key from its own parameter"
  }
  assert {
    condition     = one([for e in jsondecode(aws_ecs_task_definition.stack.container_definitions)[0].environment : e.value if e.name == "HELPER_LIVE"]) == "off"
    error_message = "a helper signs only when helper_live says so"
  }
  assert {
    condition     = strcontains(one([for e in jsondecode(aws_ecs_task_definition.stack.container_definitions)[0].environment : e.value if e.name == "KEEPER_KEYS"]), "7Np41oeYqPefeNQEHSv1UDhYrehxin3NStELsSKCT4K2")
    error_message = "the outsider watches the helper's SOL too"
  }
  assert {
    condition     = one([for e in jsondecode(aws_ecs_task_definition.stack.container_definitions)[0].environment : e.value if e.name == "QUIET_KEEPERS"]) == "saver:mac=HzXi7byo6QtTGPcf4bHCb6qaP5GiVfm5sanKxCcRf912,saver:aws=E5W7TWXFGL32ZryuJNEGCa4bEb4LyhtN2ouQ8s4kQ8hd"
    error_message = "the signing AWS saver is watched too, a dry helper is not"
  }
  assert {
    condition     = length(aws_cloudwatch_metric_alarm.quiet) == 2 && alltrue([for r in ["saver", "helper"] : aws_cloudwatch_metric_alarm.quiet[r].metric_name == "quiet_${r}s" && aws_cloudwatch_log_metric_filter.quiet[r].pattern == "\"KEEPER-QUIET ${r} \""])
    error_message = "a quiet keeper reaches the alarm mail, and each kind has an alarm of its own"
  }
}
run "refuses_the_savers_key_for_the_helper" {
  command = plan
  variables {
    keeper        = "saver"
    helper        = true
    helper_pubkey = "E5W7TWXFGL32ZryuJNEGCa4bEb4LyhtN2ouQ8s4kQ8hd"
  }
  expect_failures = [terraform_data.helper_ready]
}
run "refuses_a_mac_key_for_the_helper" {
  command = plan
  variables {
    keeper        = "saver"
    helper        = true
    helper_pubkey = "CaRitkB3TRkZJoPuRbSYm5ChqBriDU1W3pqXBXwBnpBd"
  }
  expect_failures = [terraform_data.helper_ready]
}
run "refuses_the_macs_helper_key_for_the_helper" {
  command = plan
  variables {
    keeper        = "saver"
    helper        = true
    watch_pubkeys = ["4ztqXPi1cURA2EoK7LJpjE88m236kxynLDvkRxRXGjcU"]
    helper_pubkey = "4ztqXPi1cURA2EoK7LJpjE88m236kxynLDvkRxRXGjcU"
  }
  expect_failures = [terraform_data.helper_ready]
}
run "refuses_a_helper_beside_the_launch_keeper" {
  command = plan
  variables {
    helper        = true
    helper_pubkey = "7Np41oeYqPefeNQEHSv1UDhYrehxin3NStELsSKCT4K2"
  }
  expect_failures = [terraform_data.helper_ready]
}
run "refuses_to_watch_one_keeper_twice" {
  command = plan
  variables {
    keeper        = "saver"
    quiet_keepers = "saver:mac=E5W7TWXFGL32ZryuJNEGCa4bEb4LyhtN2ouQ8s4kQ8hd"
  }
  expect_failures = [terraform_data.ready]
}
run "refuses_a_helper_without_the_keyed_node" {
  command = plan
  variables {
    keeper           = "saver"
    saver_keyed_node = false
    saver_nodes      = ["https://api.devnet.solana.com", "https://a.example.org", "https://b.example.org"]
    helper           = true
    helper_pubkey    = "7Np41oeYqPefeNQEHSv1UDhYrehxin3NStELsSKCT4K2"
  }
  expect_failures = [terraform_data.helper_ready]
}
run "refuses_the_macs_saver_key_for_the_saver" {
  command = plan
  variables {
    keeper        = "saver"
    watch_pubkeys = ["HzXi7byo6QtTGPcf4bHCb6qaP5GiVfm5sanKxCcRf912"]
    keeper_pubkey = "HzXi7byo6QtTGPcf4bHCb6qaP5GiVfm5sanKxCcRf912"
  }
  expect_failures = [terraform_data.ready]
}
run "refuses_the_price_guardians_key_for_the_saver" {
  command = plan
  variables {
    keeper        = "saver"
    keeper_pubkey = "892uruNC3UBK4qsztj5nKcD8HFh7HujYUbz8iBYvGQkJ"
  }
  expect_failures = [terraform_data.ready]
}
