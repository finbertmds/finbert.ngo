output "acm_certificate_arn" {
  description = "ACM certificate ARN in us-east-1 for status checks."
  value       = aws_acm_certificate.website.arn
}

output "bucket_name" {
  description = "Website bucket name (GitHub variable BUCKET_NAME)."
  value       = aws_s3_bucket.website.id
}

output "bucket_region" {
  description = "Website bucket region (GitHub variable BUCKET_REGION)."
  value       = var.bucket_region
}

output "cloudflare_website_records" {
  description = "Website CNAMEs; Terraform manages them when manage_website_dns is true."
  value = {
    for name in local.hostnames : name => {
      type    = "CNAME"
      content = aws_cloudfront_distribution.website.domain_name
      proxied = false
    }
  }
}

output "cloudfront_distribution_id" {
  description = "Distribution ID for invalidations (GitHub variable CLOUDFRONT_DISTRIBUTION_ID)."
  value       = aws_cloudfront_distribution.website.id
}

output "cloudfront_domain_name" {
  description = "CloudFront hostname for testing before DNS cutover."
  value       = aws_cloudfront_distribution.website.domain_name
}

output "deploy_policy_arn" {
  description = "IAM policy to attach to the CI deploy identity."
  value       = aws_iam_policy.deploy.arn
}

output "website_prefix" {
  description = "S3 destination prefix for publish.sh; hidden from viewer URLs by CloudFront origin_path."
  value       = var.website_prefix
}

output "website_url" {
  description = "Website URL."
  value       = "https://${var.domain_name}/"
}
