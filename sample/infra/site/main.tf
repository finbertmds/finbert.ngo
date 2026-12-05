locals {
  name_prefix = replace(var.domain_name, ".", "-")
  www_name    = "www.${var.domain_name}"
  # Hostnames on the certificate and the distribution.
  hostnames = var.include_www ? [var.domain_name, local.www_name] : [var.domain_name]
}

# One private bucket per site, so stacks never fight over a bucket policy.
resource "aws_s3_bucket" "website" {
  bucket = coalesce(var.bucket_name, var.domain_name)

  lifecycle {
    prevent_destroy = true
  }
}

data "aws_cloudfront_response_headers_policy" "security" {
  name = "Managed-SecurityHeadersPolicy"
}

resource "aws_s3_bucket_public_access_block" "website" {
  bucket                  = aws_s3_bucket.website.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_ownership_controls" "website" {
  bucket = aws_s3_bucket.website.id

  rule {
    object_ownership = "BucketOwnerEnforced"
  }
}

resource "aws_s3_bucket_server_side_encryption_configuration" "website" {
  bucket = aws_s3_bucket.website.id

  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm = "AES256"
    }
  }
}

resource "aws_s3_bucket_versioning" "website" {
  bucket = aws_s3_bucket.website.id

  versioning_configuration {
    status = "Enabled"
  }
}

# publish.sh deletes stale HTML; versioning keeps the old copies, so expire them.
resource "aws_s3_bucket_lifecycle_configuration" "website" {
  bucket = aws_s3_bucket.website.id

  rule {
    id     = "expire-old-versions"
    status = "Enabled"

    filter {}

    noncurrent_version_expiration {
      noncurrent_days = var.noncurrent_version_days
    }

    abort_incomplete_multipart_upload {
      days_after_initiation = 7
    }
  }

  depends_on = [aws_s3_bucket_versioning.website]
}

resource "aws_acm_certificate" "website" {
  provider                  = aws.certificate
  domain_name               = var.domain_name
  subject_alternative_names = var.include_www ? [local.www_name] : []
  validation_method         = "DNS"

  lifecycle {
    create_before_destroy = true
  }
}

# Keys are known before ACM is created, so a full first apply needs no -target.
resource "cloudflare_dns_record" "certificate" {
  for_each = toset(local.hostnames)

  zone_id = var.cloudflare_zone_id
  name = trimsuffix(one([
    for option in aws_acm_certificate.website.domain_validation_options :
    option.resource_record_name if option.domain_name == each.key
  ]), ".")
  content = trimsuffix(one([
    for option in aws_acm_certificate.website.domain_validation_options :
    option.resource_record_value if option.domain_name == each.key
  ]), ".")
  type    = "CNAME"
  ttl     = 1
  proxied = false
  comment = "ACM DNS validation for ${each.key}; retain for certificate renewal."
}

resource "aws_acm_certificate_validation" "website" {
  provider                = aws.certificate
  certificate_arn         = aws_acm_certificate.website.arn
  validation_record_fqdns = [for record in cloudflare_dns_record.certificate : record.name]
}

resource "aws_cloudfront_origin_access_control" "website" {
  name                              = "${local.name_prefix}-s3"
  origin_access_control_origin_type = "s3"
  signing_behavior                  = "always"
  signing_protocol                  = "sigv4"
}

resource "aws_cloudfront_cache_policy" "website" {
  name        = "${local.name_prefix}-static"
  min_ttl     = 0
  default_ttl = 60
  max_ttl     = 31536000

  parameters_in_cache_key_and_forwarded_to_origin {
    enable_accept_encoding_brotli = true
    enable_accept_encoding_gzip   = true

    cookies_config {
      cookie_behavior = "none"
    }
    headers_config {
      header_behavior = "none"
    }
    query_strings_config {
      query_string_behavior = "none"
    }
  }
}

resource "aws_cloudfront_function" "routing" {
  name    = "${local.name_prefix}-routing"
  runtime = "cloudfront-js-2.0"
  publish = true
  code = templatefile("${path.module}/routing.js.tftpl", {
    domain_name = var.domain_name
    www_name    = var.include_www ? local.www_name : ""
  })
}

resource "aws_cloudfront_distribution" "website" {
  enabled             = true
  is_ipv6_enabled     = true
  aliases             = local.hostnames
  comment             = "Static website for ${var.domain_name}"
  default_root_object = "index.html"
  http_version        = "http2and3"
  price_class         = var.price_class
  wait_for_deployment = true

  origin {
    domain_name              = aws_s3_bucket.website.bucket_regional_domain_name
    origin_id                = "s3-website"
    origin_path              = "/${var.website_prefix}"
    origin_access_control_id = aws_cloudfront_origin_access_control.website.id
  }

  default_cache_behavior {
    target_origin_id           = "s3-website"
    viewer_protocol_policy     = "redirect-to-https"
    allowed_methods            = ["GET", "HEAD"]
    cached_methods             = ["GET", "HEAD"]
    compress                   = true
    cache_policy_id            = aws_cloudfront_cache_policy.website.id
    response_headers_policy_id = data.aws_cloudfront_response_headers_policy.security.id

    function_association {
      event_type   = "viewer-request"
      function_arn = aws_cloudfront_function.routing.arn
    }
  }

  # Private S3 returns 403 for missing keys (no ListBucket); the build must produce 404.html.
  dynamic "custom_error_response" {
    for_each = toset([403, 404])

    content {
      error_code            = custom_error_response.value
      response_code         = 404
      response_page_path    = "/404.html"
      error_caching_min_ttl = 10
    }
  }

  restrictions {
    geo_restriction {
      restriction_type = "none"
    }
  }

  viewer_certificate {
    acm_certificate_arn      = aws_acm_certificate_validation.website.certificate_arn
    ssl_support_method       = "sni-only"
    minimum_protocol_version = "TLSv1.2_2021"
  }
}

data "aws_iam_policy_document" "website" {
  statement {
    sid       = "AllowThisCloudFrontDistribution"
    actions   = ["s3:GetObject"]
    resources = ["${aws_s3_bucket.website.arn}/${var.website_prefix}/*"]

    principals {
      type        = "Service"
      identifiers = ["cloudfront.amazonaws.com"]
    }

    condition {
      test     = "StringEquals"
      variable = "AWS:SourceArn"
      values   = [aws_cloudfront_distribution.website.arn]
    }
  }

  statement {
    sid       = "DenyInsecureTransport"
    effect    = "Deny"
    actions   = ["s3:*"]
    resources = [aws_s3_bucket.website.arn, "${aws_s3_bucket.website.arn}/*"]

    principals {
      type        = "*"
      identifiers = ["*"]
    }

    condition {
      test     = "Bool"
      variable = "aws:SecureTransport"
      values   = ["false"]
    }
  }
}

resource "aws_s3_bucket_policy" "website" {
  bucket = aws_s3_bucket.website.id
  policy = data.aws_iam_policy_document.website.json

  depends_on = [aws_s3_bucket_public_access_block.website]
}

# Opt in after publishing and testing, so infrastructure setup does not cut over DNS.
resource "cloudflare_dns_record" "website" {
  for_each = var.manage_website_dns ? toset(local.hostnames) : toset([])

  zone_id = var.cloudflare_zone_id
  name    = each.key
  type    = "CNAME"
  content = aws_cloudfront_distribution.website.domain_name
  ttl     = 1
  proxied = false
  comment = "Website served by CloudFront; managed by Terraform."

  depends_on = [aws_s3_bucket_policy.website]
}

# Least-privilege permissions for publish.sh / GitHub Actions.
data "aws_iam_policy_document" "deploy" {
  statement {
    sid       = "ListWebsitePrefix"
    actions   = ["s3:ListBucket"]
    resources = [aws_s3_bucket.website.arn]

    condition {
      test     = "StringLike"
      variable = "s3:prefix"
      values   = ["${var.website_prefix}/*", "${var.website_prefix}/"]
    }
  }

  statement {
    sid       = "WriteWebsitePrefix"
    actions   = ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"]
    resources = ["${aws_s3_bucket.website.arn}/${var.website_prefix}/*"]
  }

  statement {
    sid       = "InvalidateDistribution"
    actions   = ["cloudfront:CreateInvalidation", "cloudfront:GetInvalidation"]
    resources = [aws_cloudfront_distribution.website.arn]
  }
}

resource "aws_iam_policy" "deploy" {
  name        = "${local.name_prefix}-deploy"
  description = "Publish ${var.domain_name} to S3 and invalidate its CloudFront distribution."
  policy      = data.aws_iam_policy_document.deploy.json
}

resource "aws_iam_user_policy_attachment" "deploy" {
  count = var.deploy_iam_user == "" ? 0 : 1

  user       = var.deploy_iam_user
  policy_arn = aws_iam_policy.deploy.arn
}
