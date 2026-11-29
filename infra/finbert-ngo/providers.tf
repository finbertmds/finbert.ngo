provider "aws" {
  region = var.bucket_region

  default_tags {
    tags = {
      Project   = "finbert-ngo"
      ManagedBy = "Terraform"
    }
  }
}

provider "aws" {
  alias  = "certificate"
  region = "us-east-1"
}
