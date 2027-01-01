terraform {
  required_version = ">= 1.11"
  required_providers { aws = { source = "hashicorp/aws", version = "~> 6.0" } }
  # bucket: made by aws/bootstrap, passed with -backend-config="bucket=..."
  backend "s3" {
    key          = "devnet/tofu.tfstate"
    region       = "eu-west-2"
    use_lockfile = true
    encrypt      = true
  }
}

# London only: the provider is set to eu-west-2 and var.azs takes no zone of another Region. Nothing here stops the account from using one.
provider "aws" {
  region                      = "eu-west-2"
  allowed_account_ids         = var.offline ? null : [var.account_id]
  access_key                  = var.offline ? "offline" : null
  secret_key                  = var.offline ? "offline" : null
  skip_credentials_validation = var.offline
  skip_requesting_account_id  = var.offline
  skip_metadata_api_check     = var.offline
  skip_region_validation      = var.offline
  default_tags { tags = { Project = "percolator", Environment = "devnet", ManagedBy = "opentofu" } }
}
