variable "bucket_name" {
  description = "Existing S3 bucket owned by the deployment account."
  type        = string
  default     = "finbert.ngo"
}

variable "bucket_region" {
  description = "Actual region of the existing bucket; Terraform does not move it."
  type        = string
  default     = "ap-northeast-1"
}

variable "cloudflare_zone_id" {
  description = "Existing authoritative Cloudflare zone ID; supply via TF_VAR_cloudflare_zone_id or tfvars."
  type        = string

  validation {
    condition     = can(regex("^[a-fA-F0-9]{32}$", var.cloudflare_zone_id))
    error_message = "Cloudflare zone ID must be the 32-character hexadecimal Zone ID, not the account ID or domain name."
  }
}

variable "domain_name" {
  description = "Apex domain served by CloudFront."
  type        = string
  default     = "finbert.ngo"
}

variable "manage_website_dns" {
  description = "Manage apex/www CNAMEs in Cloudflare. Enable after publishing and testing CloudFront; keep enabled thereafter."
  type        = bool
  default     = false
}

variable "website_prefix" {
  description = "S3 prefix containing the entire public build; CloudFront may read only this prefix."
  type        = string
  default     = "website"

  validation {
    condition     = can(regex("^[a-zA-Z0-9][a-zA-Z0-9_-]*$", var.website_prefix))
    error_message = "Use a non-empty single prefix containing only letters, digits, underscores or hyphens, starting with a letter or digit."
  }
}
