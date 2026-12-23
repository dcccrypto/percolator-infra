# No cloud call: the AWS provider is mocked. Run: tofu test -var-file=devnet.tfvars -var-file=tests/running.tfvars -var account_id=000000000000
mock_provider "aws" {
  mock_resource "aws_secretsmanager_secret" { defaults = { arn = "arn:aws:secretsmanager:eu-west-2:000000000000:secret:mock-AbCdEf" } }
  mock_resource "aws_iam_role" { defaults = { arn = "arn:aws:iam::000000000000:role/mock" } }
  mock_resource "aws_sns_topic" { defaults = { arn = "arn:aws:sns:eu-west-2:000000000000:mock" } }
  mock_resource "aws_ecs_cluster" { defaults = { arn = "arn:aws:ecs:eu-west-2:000000000000:cluster/mock" } }
  mock_resource "aws_cloudwatch_log_group" { defaults = { arn = "arn:aws:logs:eu-west-2:000000000000:log-group:mock" } }
  mock_resource "aws_ecs_task_definition" { defaults = { arn = "arn:aws:ecs:eu-west-2:000000000000:task-definition/mock:1" } }
}

run "everything_running" {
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
    condition     = toset([for c in jsondecode(module.keeper_a.containers_json) : c.name]) == toset(["init", "gateway", "keeper", "pusher"])
    error_message = "host A: init, gateway, keeper, pusher"
  }
  assert {
    condition     = toset([for c in jsondecode(module.keeper_b.containers_json) : c.name]) == toset(["init", "gateway", "keeper", "pusher", "monitor", "conservation"])
    error_message = "host B also runs the two monitor jobs"
  }
  # secrets: only the init container gets values; no other container has a `secrets` block or a key in its environment
  assert {
    condition = alltrue([for j in [module.keeper_a.containers_json, module.keeper_b.containers_json, module.indexer.containers_json] :
    alltrue([for c in jsondecode(j) : c.name == "init" || length(try(c.secrets, [])) == 0])])
    error_message = "secret values reach the init container only"
  }
  # a container mounts only its own secret volume
  assert {
    condition = alltrue([for j in [module.keeper_a.containers_json, module.keeper_b.containers_json, module.indexer.containers_json] :
    alltrue([for c in jsondecode(j) : c.name == "init" || alltrue([for m in c.mountPoints : !startswith(m.sourceVolume, "sec-") || (m.sourceVolume == "sec-${c.name}" && m.readOnly)])])])
    error_message = "a container must not see another container's secret files"
  }
  assert {
    condition = alltrue([for j in [module.keeper_a.containers_json, module.keeper_b.containers_json, module.indexer.containers_json] :
    alltrue([for c in jsondecode(j) : c.readonlyRootFilesystem && (c.name == "init" || (c.linuxParameters.capabilities.drop[0] == "ALL" && !startswith(c.user, "0")))])])
    error_message = "read-only root, no capabilities, non-root"
  }
  # only the keeper, its gateway and the indexer may take a task down
  assert {
    condition = toset(flatten([for j in [module.keeper_a.containers_json, module.keeper_b.containers_json, module.indexer.containers_json] :
    [for c in jsondecode(j) : c.name if c.essential]])) == toset(["gateway", "keeper", "indexer"])
    error_message = "a sidecar failure must not stop a keeper"
  }
  assert {
    condition     = alltrue([for c in jsondecode(module.keeper_b.containers_json) : c.name == "init" || try(c.restartPolicy.enabled, false)])
    error_message = "containers restart in place"
  }
  # the keeper's liveness must not depend on feeds or RPC
  assert {
    condition     = alltrue([for c in jsondecode(module.keeper_a.containers_json) : c.name != "keeper" || (strcontains(c.healthCheck.command[3], "health-relay.json") && !strcontains(c.healthCheck.command[3], "fetch(") && c.healthCheck.retries == 10 && c.healthCheck.startPeriod == 300)])
    error_message = "keeper liveness = its health file is being written; long first start allowed"
  }
  # a slow RPC must not restart the indexer: judged by the age of its last pass (30 min), not by the 503 it gives after 5 min
  assert {
    condition     = alltrue([for c in jsondecode(module.indexer.containers_json) : c.name != "indexer" || (strcontains(c.healthCheck.command[3], "lastPassAgeSec<1800") && !strcontains(c.healthCheck.command[3], "r.ok"))])
    error_message = "indexer liveness = it answers and finished a pass within 30 min"
  }
  assert {
    condition     = alltrue([for c in jsondecode(module.indexer.containers_json) : c.name != "indexer" || contains([for d in c.dependsOn : "${d.containerName}:${d.condition}"], "restore:SUCCESS")])
    error_message = "the indexer starts only after the database restore"
  }
  assert {
    condition     = alltrue([for c in jsondecode(module.indexer.containers_json) : !strcontains(jsonencode(c), "TUNNEL_TOKEN")])
    error_message = "the tunnel token is a file"
  }
  assert {
    condition     = length(aws_cloudwatch_metric_alarm.down) == 3 && alltrue([for a in aws_cloudwatch_metric_alarm.down : a.treat_missing_data == "breaching"])
    error_message = "a missing task raises an alarm"
  }
}

run "nothing_runs_by_default" {
  command = plan
  variables { run = { a = false, b = false, indexer = false } }
  assert {
    condition     = length(aws_cloudwatch_metric_alarm.down) == 0
    error_message = "no alarms for tasks that are off"
  }
}

run "refuses_unpinned_image" {
  command = plan
  variables { indexer_image = "ghcr.io/dcccrypto/percolator-lean-indexer:latest" }
  expect_failures = [terraform_data.ready]
}

run "refuses_a_shared_key" {
  command = plan
  variables {
    host = {
      a = { fee_payer = "CvSivycoF6LGmpqtuhb7FwUBRwHE1E56dZrHpNo4riYE", liq_portfolios = ["E5W7TWXFGL32ZryuJNEGCa4bEb4LyhtN2ouQ8s4kQ8hd"], rpc_upstreams = "https://x" }
      b = { fee_payer = "CvSivycoF6LGmpqtuhb7FwUBRwHE1E56dZrHpNo4riYE", liq_portfolios = ["DdPgeMUwWteU7rQF7XqehhrSmoWs2vE7hV8JkBUuhKDy"], rpc_upstreams = "https://x" }
    }
  }
  expect_failures = [terraform_data.ready]
}

run "refuses_a_keeper_without_portfolio" {
  command = plan
  variables {
    host = {
      a = { fee_payer = "CvSivycoF6LGmpqtuhb7FwUBRwHE1E56dZrHpNo4riYE", liq_portfolios = [], rpc_upstreams = "https://x" }
      b = { fee_payer = "7E8WKNgm12bJ9BPxYXzAf5rUWx5Xzjqa4SssfEmvAN28", liq_portfolios = ["DdPgeMUwWteU7rQF7XqehhrSmoWs2vE7hV8JkBUuhKDy"], rpc_upstreams = "https://x" }
    }
  }
  expect_failures = [terraform_data.ready]
}

run "refuses_another_region" {
  command = plan
  variables { azs = { a = "eu-west-2a", b = "eu-west-1a" } }
  expect_failures = [var.azs]
}

run "refuses_both_hosts_in_one_zone" {
  command = plan
  variables { azs = { a = "eu-west-2a", b = "eu-west-2a" } }
  expect_failures = [var.azs]
}

run "refuses_long_log_retention" {
  command = plan
  variables { log_days = 30 }
  expect_failures = [var.log_days]
}
