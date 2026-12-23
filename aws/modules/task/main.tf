# One Fargate service = one task with several containers that share 127.0.0.1 (one "host" of the Percolator stack).
#  - single instance: the old task stops before the new one starts, because a task owns its signing keys / its database file.
#  - containers restart in place (ECS restart policy), so a crash keeps the task's volumes and does not wait for a new task.
#  - secrets: one Secrets Manager secret (JSON) per task. Only the init container receives the values; it writes them to files.
#  - no inbound rule anywhere, no NAT gateway: the task has a public IP for outbound traffic only.
terraform {
  required_providers { aws = { source = "hashicorp/aws", version = ">= 6.0" } }
}

variable "prefix" { type = string }
variable "name" { type = string }
variable "region" { type = string }
variable "account_id" { type = string }
variable "cluster_arn" { type = string }
variable "subnet_id" { type = string }
variable "security_group_id" { type = string }
variable "cpu" { type = number }
variable "memory" { type = number }
variable "run" {
  type        = bool
  description = "false: everything exists but no task runs"
}
variable "wait" {
  type        = bool
  default     = false
  description = "apply returns only when the service is healthy (used so keeper-b is never replaced while keeper-a is still starting)"
}
variable "init_image" {
  type        = string
  description = "any image with bash, gzip and base64 (the keeper or indexer image)"
}
variable "log_days" { type = number }
variable "task_policy_json" {
  type        = string
  default     = null
  description = "what the containers themselves may do in AWS. null = nothing"
}
variable "has_task_policy" {
  type    = bool
  default = false
}
variable "containers" {
  type = map(object({
    image        = string
    command      = optional(list(string))
    environment  = optional(map(string), {})
    uid          = optional(number, 10001)
    secret_files = optional(map(string), {}) # file under /run/secrets => key of the task's JSON secret
    plain_files  = optional(map(string), {}) # file under /config => content (public config)
    volumes      = optional(map(string), {}) # volume => path, writable, owned by uid
    volumes_ro   = optional(map(string), {}) # volume => path, read-only
    essential    = optional(bool, true)
    one_shot     = optional(bool, false)     # runs once before the others (database restore)
    after        = optional(map(string), {}) # container => HEALTHY | START | SUCCESS
    health       = optional(string)          # a node expression; exit code 0 = healthy
    health_grace = optional(number, 60)
    health_tries = optional(number, 3)
  }))
}

locals {
  full  = "${var.prefix}-${var.name}"
  names = sort(keys(var.containers))

  secret_items = flatten([for c in local.names : [for f in sort(keys(var.containers[c].secret_files)) : { c = c, f = f, key = var.containers[c].secret_files[f], uid = var.containers[c].uid }]])
  plain_items  = flatten([for c in local.names : [for f in sort(keys(var.containers[c].plain_files)) : { c = c, f = f, text = var.containers[c].plain_files[f], uid = var.containers[c].uid }]])
  own_items    = flatten([for c in local.names : [for v in sort(keys(var.containers[c].volumes)) : { v = v, uid = var.containers[c].uid }]])

  init_mounts = distinct(concat([for i in local.secret_items : "sec-${i.c}"], [for i in local.plain_items : "cfg-${i.c}"], [for i in local.own_items : i.v], [for c in local.names : "tmp-${c}"]))
  volumes     = local.init_mounts

  log = { for c in concat(["init"], local.names) : c => { logDriver = "awslogs", options = {
    "awslogs-group" = aws_cloudwatch_log_group.this.name, "awslogs-region" = var.region, "awslogs-stream-prefix" = c
  } } }

  init = {
    name                   = "init"
    image                  = var.init_image
    essential              = false
    user                   = "0"
    entryPoint             = ["/bin/bash", "-c"]
    command                = [file("${path.module}/init.sh")]
    readonlyRootFilesystem = true
    environment = concat(
      [
        { name = "SECRET_MAP", value = join(" ", [for n, i in local.secret_items : "S${n}=sec-${i.c}/${i.f}@${i.uid}"]) },
        { name = "PLAIN_MAP", value = join(" ", [for n, i in local.plain_items : "P${n}=cfg-${i.c}/${i.f}@${i.uid}"]) },
        { name = "OWN_MAP", value = join(" ", distinct(concat(
          [for i in local.own_items : "${i.v}@${i.uid}"],
          [for c in local.names : "tmp-${c}@${var.containers[c].uid}"],
          [for i in local.secret_items : "sec-${i.c}@${i.uid}"],
          [for i in local.plain_items : "cfg-${i.c}@${i.uid}"],
        ))) },
      ],
      [for n, i in local.plain_items : { name = "P${n}", value = base64gzip(i.text) }],
    )
    secrets          = [for n, i in local.secret_items : { name = "S${n}", valueFrom = "${aws_secretsmanager_secret.this.arn}:${i.key}::" }]
    mountPoints      = [for v in local.init_mounts : { sourceVolume = v, containerPath = "/v/${v}", readOnly = false }]
    logConfiguration = local.log["init"]
  }

  main = [for c in local.names : merge(
    {
      name                   = c
      image                  = var.containers[c].image
      essential              = var.containers[c].one_shot ? false : var.containers[c].essential
      user                   = "${var.containers[c].uid}:${var.containers[c].uid}"
      environment            = [for k, v in var.containers[c].environment : { name = k, value = v }]
      readonlyRootFilesystem = true
      linuxParameters        = { capabilities = { drop = ["ALL"] } }
      stopTimeout            = 60
      logConfiguration       = local.log[c]
      dependsOn = concat(
        [{ containerName = "init", condition = "SUCCESS" }],
        [for k, v in var.containers[c].after : { containerName = k, condition = v }],
      )
      mountPoints = concat(
        length(var.containers[c].secret_files) > 0 ? [{ sourceVolume = "sec-${c}", containerPath = "/run/secrets", readOnly = true }] : [],
        length(var.containers[c].plain_files) > 0 ? [{ sourceVolume = "cfg-${c}", containerPath = "/config", readOnly = true }] : [],
        [for v, p in var.containers[c].volumes : { sourceVolume = v, containerPath = p, readOnly = false }],
        [for v, p in var.containers[c].volumes_ro : { sourceVolume = v, containerPath = p, readOnly = true }],
        [{ sourceVolume = "tmp-${c}", containerPath = "/tmp", readOnly = false }],
      )
    },
    var.containers[c].command == null ? {} : { command = var.containers[c].command },
    var.containers[c].one_shot ? {} : { restartPolicy = { enabled = true, restartAttemptPeriod = 60 } },
    var.containers[c].health == null ? {} : { healthCheck = {
      command     = ["CMD", "node", "-e", var.containers[c].health]
      interval    = 60
      timeout     = 10
      retries     = var.containers[c].health_tries
      startPeriod = var.containers[c].health_grace
    } },
  )]
}

resource "aws_cloudwatch_log_group" "this" {
  name              = "/${var.prefix}/${var.name}"
  retention_in_days = var.log_days
}

# the value is put by an operator (scripts/put-secrets.sh); OpenTofu never sees it, so it is not in the state
resource "aws_secretsmanager_secret" "this" {
  name                    = "${var.prefix}/${var.name}"
  description             = "JSON, one key per file: ${join(", ", distinct([for i in local.secret_items : i.key]))}"
  recovery_window_in_days = 7
}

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

# used by ECS itself to start the task: read this task's secret, write this task's logs. Nothing else (images are public on GHCR).
resource "aws_iam_role" "exec" {
  name               = "${local.full}-exec"
  assume_role_policy = local.assume
}
resource "aws_iam_role_policy" "exec" {
  name = "own-secret-and-logs"
  role = aws_iam_role.exec.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      { Effect = "Allow", Action = ["secretsmanager:GetSecretValue"], Resource = [aws_secretsmanager_secret.this.arn] },
      { Effect = "Allow", Action = ["logs:CreateLogStream", "logs:PutLogEvents"], Resource = ["${aws_cloudwatch_log_group.this.arn}:*"] },
    ]
  })
}

# what the containers may do in AWS
resource "aws_iam_role" "task" {
  name               = "${local.full}-task"
  assume_role_policy = local.assume
}
resource "aws_iam_role_policy" "task" {
  count  = var.has_task_policy ? 1 : 0
  name   = "task"
  role   = aws_iam_role.task.id
  policy = var.task_policy_json
}

resource "aws_ecs_task_definition" "this" {
  family                   = local.full
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = var.cpu
  memory                   = var.memory
  execution_role_arn       = aws_iam_role.exec.arn
  task_role_arn            = aws_iam_role.task.arn
  container_definitions    = jsonencode(concat([local.init], local.main))
  runtime_platform {
    cpu_architecture        = "ARM64"
    operating_system_family = "LINUX"
  }
  dynamic "volume" {
    for_each = toset(local.volumes)
    content { name = volume.value }
  }
}

resource "aws_ecs_service" "this" {
  name                               = local.full
  cluster                            = var.cluster_arn
  task_definition                    = aws_ecs_task_definition.this.arn
  desired_count                      = var.run ? 1 : 0
  launch_type                        = "FARGATE"
  enable_execute_command             = false
  deployment_maximum_percent         = 100
  deployment_minimum_healthy_percent = 0
  availability_zone_rebalancing      = "DISABLED"
  wait_for_steady_state              = var.wait && var.run
  propagate_tags                     = "SERVICE"
  deployment_circuit_breaker {
    enable   = true
    rollback = true
  }
  network_configuration {
    subnets          = [var.subnet_id]
    security_groups  = [var.security_group_id]
    assign_public_ip = true
  }
  depends_on = [aws_iam_role_policy.exec, aws_iam_role_policy.task]
}

output "service_name" { value = aws_ecs_service.this.name }
output "secret_name" { value = aws_secretsmanager_secret.this.name }
output "log_group" { value = aws_cloudwatch_log_group.this.name }
output "containers_json" { value = aws_ecs_task_definition.this.container_definitions }
output "exec_policy_json" { value = aws_iam_role_policy.exec.policy }
