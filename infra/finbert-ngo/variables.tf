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

variable "domain_name" {
  description = "Apex domain served by CloudFront."
  type        = string
  default     = "finbert.ngo"
}

variable "hosted_zone_id" {
  description = "Existing authoritative public Route 53 hosted zone ID for domain_name."
  type        = string
}

variable "public_object_patterns" {
  description = "Object key patterns CloudFront may read. Expand explicitly for additional public sections."
  type        = list(string)
  default     = ["index.html", "interview/ntq/*"]

  validation {
    condition     = length(var.public_object_patterns) > 0
    error_message = "At least one public object key pattern is required."
  }
}
