variable "domain_name" {
  description = "Hostname served by CloudFront, e.g. app.example.com or example.com. Must be inside the Cloudflare zone."
  type        = string

  validation {
    condition     = can(regex("^([a-z0-9]([a-z0-9-]*[a-z0-9])?\\.)+[a-z]{2,}$", var.domain_name))
    error_message = "Use a lowercase hostname without scheme or path."
  }
}

variable "include_www" {
  description = "Also serve www.<domain_name> and redirect it to the bare domain. Use for apex domains only."
  type        = bool
  default     = false
}

variable "bucket_name" {
  description = "Private S3 bucket created for this site; null uses domain_name. Must not exist yet."
  type        = string
  default     = null
}

variable "bucket_region" {
  description = "Region of the website bucket."
  type        = string
  default     = "ap-southeast-2"
}

variable "cloudflare_zone_id" {
  description = "Zone ID of the Cloudflare zone that contains domain_name; supply via TF_VAR_cloudflare_zone_id or tfvars."
  type        = string

  validation {
    condition     = can(regex("^[a-fA-F0-9]{32}$", var.cloudflare_zone_id))
    error_message = "Cloudflare zone ID must be the 32-character hexadecimal Zone ID, not the account ID or domain name."
  }
}

variable "deploy_iam_user" {
  description = "Existing IAM user whose access keys GitHub Actions uses; the deploy policy is attached to it. Empty: only create the policy."
  type        = string
  default     = ""
}

variable "manage_website_dns" {
  description = "Manage the website CNAME(s) in Cloudflare. Enable after publishing and testing CloudFront; keep enabled thereafter."
  type        = bool
  default     = false
}

variable "noncurrent_version_days" {
  description = "Days to keep replaced or deleted object versions."
  type        = number
  default     = 30
}

variable "price_class" {
  description = "CloudFront price class: PriceClass_All, PriceClass_200 or PriceClass_100."
  type        = string
  default     = "PriceClass_All"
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
