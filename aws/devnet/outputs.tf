output "service" { value = aws_ecs_service.stack.name }
output "parameters_to_fill" { value = sort([for n in values(local.secret_names) : "/${local.prefix}/${n}"]) }
output "log_group" { value = aws_cloudwatch_log_group.stack.name }
output "indexer_bucket" { value = aws_s3_bucket.indexer.bucket }
