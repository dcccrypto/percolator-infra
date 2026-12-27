output "service" { value = aws_ecs_service.stack.name }
output "parameters_to_fill" { value = sort([for n in values(local.secret_names) : "/${local.prefix}/${n}"]) }
output "log_group" { value = aws_cloudwatch_log_group.stack.name }
output "indexer_bucket" { value = aws_s3_bucket.indexer.bucket }
output "seat_parameters_to_fill" { value = sort(flatten([for k, names in local.seat_secret_names : [for n in values(names) : "/${local.prefix}/${n}"]])) }
