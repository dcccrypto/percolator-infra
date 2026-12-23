# Run once, by hand, with local state: the bucket that holds the state of aws/devnet. Costs nothing measurable.
terraform {
  required_version = ">= 1.11"
  required_providers { aws = { source = "hashicorp/aws", version = "~> 6.0" } }
}
variable "account_id" { type = string }
provider "aws" {
  region              = "eu-west-2"
  allowed_account_ids = [var.account_id]
}
resource "aws_s3_bucket" "state" {
  bucket = "percolator-devnet-tofu-${var.account_id}"
  lifecycle { prevent_destroy = true }
}
resource "aws_s3_bucket_versioning" "state" {
  bucket = aws_s3_bucket.state.id
  versioning_configuration { status = "Enabled" }
}
resource "aws_s3_bucket_public_access_block" "state" {
  bucket                  = aws_s3_bucket.state.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}
output "bucket" { value = aws_s3_bucket.state.id }
