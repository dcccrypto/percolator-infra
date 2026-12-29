# Offline: the provider is mocked, nothing is ever applied.
mock_provider "aws" {}

variables {
  account_id  = "000000000000"
  alert_email = "nobody@example.com"
}

run "private_bucket_results_kept_alarm_at_three_dollars" {
  command = plan

  assert {
    condition = alltrue([
      aws_s3_bucket_public_access_block.colab.block_public_acls,
      aws_s3_bucket_public_access_block.colab.block_public_policy,
      aws_s3_bucket_public_access_block.colab.ignore_public_acls,
      aws_s3_bucket_public_access_block.colab.restrict_public_buckets,
    ])
    error_message = "all public access must be off"
  }

  assert {
    condition = alltrue([
      for r in aws_s3_bucket_lifecycle_configuration.colab.rule :
      r.filter[0].prefix == "raw/" && r.expiration[0].days == 60 if length(r.expiration) > 0
    ])
    error_message = "only raw/ may expire, after 60 days: results are kept"
  }

  assert {
    condition     = length([for r in aws_s3_bucket_lifecycle_configuration.colab.rule : r if length(r.expiration) > 0]) == 1
    error_message = "there must be one expiry rule"
  }

  assert {
    condition     = aws_budgets_budget.colab.limit_amount == "3" && aws_budgets_budget.colab.limit_unit == "USD"
    error_message = "the spend alarm is at 3 USD"
  }

  assert {
    condition     = !strcontains(aws_iam_user_policy.mac.policy, "s3:Delete") && !strcontains(aws_iam_user_policy.mac.policy, "s3:*")
    error_message = "the Mac's user may not delete or do everything"
  }
}
