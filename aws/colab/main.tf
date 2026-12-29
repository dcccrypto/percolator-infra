# The private bucket for `colab-job` (jobs on Google Colab started from the Mac mini).
# Colab machines get NO AWS key: the Mac signs short-lived addresses for single objects and hands those over.
# Applied by hand by the operator, never by CI. README.md has the steps.
terraform {
  required_version = ">= 1.11"
  required_providers { aws = { source = "hashicorp/aws", version = "~> 6.0" } }
  # bucket: the state bucket made by aws/bootstrap, passed with -backend-config="bucket=..."
  backend "s3" {
    key          = "colab/tofu.tfstate"
    region       = "eu-west-2"
    use_lockfile = true
    encrypt      = true
  }
}

variable "account_id" { type = string }
variable "alert_email" { type = string }

provider "aws" {
  region              = "eu-west-2"
  allowed_account_ids = [var.account_id]
  default_tags { tags = { Project = "percolator-colab", Environment = "colab", ManagedBy = "opentofu" } }
}

locals {
  bucket = "percolator-colab-${var.account_id}"
  arn    = "arn:aws:s3:::${local.bucket}"
}

resource "aws_s3_bucket" "colab" {
  bucket = local.bucket
  lifecycle { prevent_destroy = true }
}

resource "aws_s3_bucket_public_access_block" "colab" {
  bucket                  = aws_s3_bucket.colab.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_ownership_controls" "colab" {
  bucket = aws_s3_bucket.colab.id
  rule { object_ownership = "BucketOwnerEnforced" }
}

resource "aws_s3_bucket_server_side_encryption_configuration" "colab" {
  bucket = aws_s3_bucket.colab.id
  rule {
    apply_server_side_encryption_by_default { sse_algorithm = "AES256" }
  }
}

resource "aws_s3_bucket_policy" "tls_only" {
  bucket     = aws_s3_bucket.colab.id
  depends_on = [aws_s3_bucket_public_access_block.colab]
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Sid       = "TlsOnly"
      Effect    = "Deny"
      Principal = "*"
      Action    = "s3:*"
      Resource  = [local.arn, "${local.arn}/*"]
      Condition = { Bool = { "aws:SecureTransport" = "false" } }
    }]
  })
}

# raw/ = inputs, saved progress, status: gone after 60 days. results/ is kept.
# No versioning: progress is overwritten every few minutes.
resource "aws_s3_bucket_lifecycle_configuration" "colab" {
  bucket = aws_s3_bucket.colab.id
  rule {
    id     = "raw-expires"
    status = "Enabled"
    filter { prefix = "raw/" }
    expiration { days = 60 }
  }
  rule {
    id     = "unfinished-uploads"
    status = "Enabled"
    filter { prefix = "" }
    abort_incomplete_multipart_upload { days_after_initiation = 2 }
  }
}

# The Mac's only AWS identity for this: read and write objects in this one bucket. No delete.
# ListBucket is needed so that a missing object answers "not found" and not "denied".
# The access key is made by aws/scripts/colab-setup-mac.sh, so it never enters the OpenTofu state.
resource "aws_iam_user" "mac" {
  name = "percolator-colab-mac"
}

resource "aws_iam_user_policy" "mac" {
  name = "colab-bucket"
  user = aws_iam_user.mac.name
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      { Effect = "Allow", Action = ["s3:GetObject", "s3:PutObject"], Resource = ["${local.arn}/raw/*", "${local.arn}/results/*"] },
      { Effect = "Allow", Action = ["s3:ListBucket"], Resource = [local.arn] },
    ]
  })
}

# Counts only what is tagged Project=percolator-colab, so the devnet's own S3 use is not in it.
# It sees nothing until the cost tag "Project" is activated in Billing (README.md, step 3).
resource "aws_budgets_budget" "colab" {
  name         = "percolator-colab-3usd"
  budget_type  = "COST"
  limit_amount = "3"
  limit_unit   = "USD"
  time_unit    = "MONTHLY"

  cost_filter {
    name   = "TagKeyValue"
    values = [format("user:Project$%s", "percolator-colab")]
  }

  notification {
    comparison_operator        = "GREATER_THAN"
    threshold                  = 100
    threshold_type             = "PERCENTAGE"
    notification_type          = "ACTUAL"
    subscriber_email_addresses = [var.alert_email]
  }
  notification {
    comparison_operator        = "GREATER_THAN"
    threshold                  = 100
    threshold_type             = "PERCENTAGE"
    notification_type          = "FORECASTED"
    subscriber_email_addresses = [var.alert_email]
  }
}

output "bucket" { value = aws_s3_bucket.colab.id }
