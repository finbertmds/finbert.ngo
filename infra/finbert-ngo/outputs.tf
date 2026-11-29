output "acm_certificate_arn" {
  description = "ACM certificate ARN in us-east-1 for status checks."
  value       = aws_acm_certificate.website.arn
}

output "acm_validation_records" {
  description = "ACM validation CNAMEs managed by Terraform in Cloudflare as DNS only; retain for renewal."
  value = {
    for option in aws_acm_certificate.website.domain_validation_options : option.domain_name => {
      name    = option.resource_record_name
      type    = option.resource_record_type
      content = option.resource_record_value
      proxied = false
    }
  }
}

output "bucket_name" {
  description = "Existing website bucket name."
  value       = data.aws_s3_bucket.website.id
}

output "bucket_region" {
  description = "Region used by the existing website bucket."
  value       = var.bucket_region
}

output "cloudflare_website_records" {
  description = "Desired website CNAMEs; Terraform manages them when manage_website_dns is true. Apex uses Cloudflare default flattening."
  value = {
    for name in ["@", "www"] : name => {
      name    = name
      type    = "CNAME"
      content = aws_cloudfront_distribution.website.domain_name
      proxied = false
    }
  }
}

output "cloudfront_distribution_id" {
  description = "Distribution ID for invalidations."
  value       = aws_cloudfront_distribution.website.id
}

output "cloudfront_domain_name" {
  description = "CloudFront hostname for diagnostics."
  value       = aws_cloudfront_distribution.website.domain_name
}

output "website_prefix" {
  description = "S3 destination prefix for publish.sh; hidden from viewer URLs by CloudFront origin_path."
  value       = var.website_prefix
}

output "website_url" {
  description = "Website URL."
  value       = "https://${var.domain_name}/"
}
