#!/usr/bin/env bash
# Build the Astro site and publish dist/ to the website prefix in S3, then invalidate CloudFront.
# dist/ holds the home page, hashed assets and every in-project app under public/
# (e.g. interview/ntq/). 404.html is excluded: Terraform publishes it
# (aws_s3_object.error_page). Nothing is deleted from the bucket.
set -euo pipefail

infra_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
repo_dir="$(cd -- "${infra_dir}/../.." && pwd)"
dist_dir="${repo_dir}/dist"

cd "$infra_dir"
# CI provides these values without needing local Terraform state.
# Local runs continue to read any values not provided from Terraform outputs.
bucket_name="${BUCKET_NAME:-$(terraform output -raw bucket_name)}"
bucket_region="${BUCKET_REGION:-$(terraform output -raw bucket_region)}"
website_prefix="${WEBSITE_PREFIX:-$(terraform output -raw website_prefix)}"
distribution_id="${CLOUDFRONT_DISTRIBUTION_ID:-$(terraform output -raw cloudfront_distribution_id)}"
website_url="${WEBSITE_URL:-$(terraform output -raw website_url)}"

(cd "$repo_dir" && npm run build)
test -s "${dist_dir}/index.html"

# Hashed build files never change under the same name: cache them for a year.
aws s3 sync "${dist_dir}/assets" "s3://${bucket_name}/${website_prefix}/assets" \
  --region "$bucket_region" --sse AES256 \
  --cache-control 'public,max-age=31536000,immutable'

# Everything else (HTML, JSON, icons): short CDN cache, browsers revalidate.
# Uploaded after assets so new HTML never points at files that are not there yet.
aws s3 sync "$dist_dir" "s3://${bucket_name}/${website_prefix}/" \
  --region "$bucket_region" --sse AES256 \
  --exclude 'assets/*' --exclude '404.html' --exclude '.DS_Store' \
  --cache-control 'public,max-age=0,s-maxage=60,must-revalidate'

invalidation_id="$(aws cloudfront create-invalidation \
  --distribution-id "$distribution_id" \
  --paths '/*' --query 'Invalidation.Id' --output text)"

aws cloudfront wait invalidation-completed \
  --distribution-id "$distribution_id" --id "$invalidation_id"

printf '%s\n' "$website_url"
