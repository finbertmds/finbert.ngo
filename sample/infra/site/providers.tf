provider "aws" {
  region = var.bucket_region

  default_tags {
    tags = {
      Project   = replace(var.domain_name, ".", "-")
      ManagedBy = "Terraform"
    }
  }
}

# CloudFront only accepts ACM certificates from us-east-1.
provider "aws" {
  alias  = "certificate"
  region = "us-east-1"
}

# Read the token from CLOUDFLARE_API_TOKEN; never store it in Terraform files.
provider "cloudflare" {}
