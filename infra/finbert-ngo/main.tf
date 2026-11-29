# Reference the existing bucket: never create, import, or delete the bucket itself.
data "aws_s3_bucket" "website" {
  bucket = var.bucket_name
}

data "aws_cloudfront_response_headers_policy" "security" {
  name = "Managed-SecurityHeadersPolicy"
}

resource "aws_s3_bucket_public_access_block" "website" {
  bucket                  = data.aws_s3_bucket.website.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_ownership_controls" "website" {
  bucket = data.aws_s3_bucket.website.id

  rule {
    object_ownership = "BucketOwnerEnforced"
  }
}

resource "aws_s3_bucket_server_side_encryption_configuration" "website" {
  bucket = data.aws_s3_bucket.website.id

  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm = "AES256"
    }
  }
}

resource "aws_s3_bucket_versioning" "website" {
  bucket = data.aws_s3_bucket.website.id

  versioning_configuration {
    status = "Enabled"
  }
}

locals {
  # Built from src/pages/404.astro by `npm run build` at the repository root.
  # The build inlines its styles and images, so this single file is the whole page.
  error_page_file = abspath("${path.module}/../../dist/404.html")
}

resource "aws_s3_object" "error_page" {
  bucket                 = data.aws_s3_bucket.website.id
  key                    = "${var.website_prefix}/404.html"
  source                 = local.error_page_file
  source_hash            = fileexists(local.error_page_file) ? filemd5(local.error_page_file) : null
  content_type           = "text/html; charset=utf-8"
  cache_control          = "public,max-age=0,s-maxage=60,must-revalidate"
  server_side_encryption = "AES256"

  lifecycle {
    precondition {
      condition     = fileexists(local.error_page_file)
      error_message = "dist/404.html is missing. Run `npm install && npm run build` in the repository root, then plan/apply again."
    }
  }

  depends_on = [aws_s3_bucket_ownership_controls.website, aws_s3_bucket_versioning.website]
}

resource "aws_acm_certificate" "website" {
  provider                  = aws.certificate
  domain_name               = var.domain_name
  subject_alternative_names = ["www.${var.domain_name}"]
  validation_method         = "DNS"

  lifecycle {
    create_before_destroy = true
  }
}

# Keys are known before ACM is created, so a full first apply needs no -target.
resource "cloudflare_dns_record" "certificate" {
  for_each = toset([var.domain_name, "www.${var.domain_name}"])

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

  settings = {
    flatten_cname = false
  }
}

resource "aws_acm_certificate_validation" "website" {
  provider                = aws.certificate
  certificate_arn         = aws_acm_certificate.website.arn
  validation_record_fqdns = [for record in cloudflare_dns_record.certificate : record.name]
}

resource "aws_cloudfront_origin_access_control" "website" {
  name                              = "${replace(var.domain_name, ".", "-")}-s3"
  origin_access_control_origin_type = "s3"
  signing_behavior                  = "always"
  signing_protocol                  = "sigv4"
}

resource "aws_cloudfront_cache_policy" "website" {
  name        = "${replace(var.domain_name, ".", "-")}-static"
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
  name    = "${replace(var.domain_name, ".", "-")}-routing"
  runtime = "cloudfront-js-2.0"
  publish = true
  code = templatefile("${path.module}/routing.js.tftpl", {
    domain_name = var.domain_name
  })
}

resource "aws_cloudfront_distribution" "website" {
  enabled             = true
  is_ipv6_enabled     = true
  aliases             = [var.domain_name, "www.${var.domain_name}"]
  comment             = "Static website for ${var.domain_name}"
  default_root_object = "index.html"
  http_version        = "http2and3"
  price_class         = "PriceClass_All"
  wait_for_deployment = true

  origin {
    domain_name              = data.aws_s3_bucket.website.bucket_regional_domain_name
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

  # Private S3 can return 403 for missing keys when ListBucket is not granted.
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

  depends_on = [aws_s3_object.error_page]
}

data "aws_iam_policy_document" "website" {
  statement {
    sid       = "AllowThisCloudFrontDistribution"
    actions   = ["s3:GetObject"]
    resources = ["${data.aws_s3_bucket.website.arn}/${var.website_prefix}/*"]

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
    resources = [data.aws_s3_bucket.website.arn, "${data.aws_s3_bucket.website.arn}/*"]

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
  bucket = data.aws_s3_bucket.website.id
  policy = data.aws_iam_policy_document.website.json

  depends_on = [aws_s3_bucket_public_access_block.website]
}

# Opt in after publishing and testing, so infrastructure setup does not cut over DNS.
resource "cloudflare_dns_record" "website" {
  for_each = var.manage_website_dns ? {
    apex = var.domain_name
    www  = "www.${var.domain_name}"
  } : {}

  zone_id = var.cloudflare_zone_id
  name    = each.value
  type    = "CNAME"
  content = aws_cloudfront_distribution.website.domain_name
  ttl     = 1
  proxied = false
  comment = "Website served by CloudFront; managed by Terraform."

  depends_on = [aws_s3_bucket_policy.website]
}
