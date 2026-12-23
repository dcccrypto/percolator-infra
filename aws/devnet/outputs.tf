output "services" { value = local.services }
output "secrets_to_fill" { value = { a = module.keeper_a.secret_name, b = module.keeper_b.secret_name, indexer = module.indexer.secret_name } }
output "log_groups" { value = [module.keeper_a.log_group, module.keeper_b.log_group, module.indexer.log_group] }
output "indexer_bucket" { value = aws_s3_bucket.indexer.bucket }
