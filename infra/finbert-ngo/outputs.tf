output "bucket_name" {
  description = "Existing website bucket name."
  value       = data.aws_s3_bucket.website.id
}

output "bucket_region" {
  description = "Region used by the existing website bucket."
  value       = var.bucket_region
}

output "cloudfront_domain_name" {
  description = "CloudFront hostname for diagnostics."
  value       = aws_cloudfront_distribution.website.domain_name
}

output "cloudfront_distribution_id" {
  description = "Distribution ID for invalidations."
  value       = aws_cloudfront_distribution.website.id
}

output "website_url" {
  description = "NTQ website URL."
  value       = "https://${var.domain_name}/interview/ntq/"
}
