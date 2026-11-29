#!/usr/bin/env bash
set -euo pipefail

infra_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
source_dir="${infra_dir}/../../interview/ntq"
cd "$infra_dir"

bucket_name="$(terraform output -raw bucket_name)"
bucket_region="$(terraform output -raw bucket_region)"
distribution_id="$(terraform output -raw cloudfront_distribution_id)"

test -s "${source_dir}/cards.json"
test -s "${source_dir}/index.html"

# Upload data first; publish HTML after the data is available. No recursive upload.
aws s3 cp "${source_dir}/cards.json" "s3://${bucket_name}/interview/ntq/cards.json" \
  --region "$bucket_region" --sse AES256 \
  --content-type 'application/json; charset=utf-8' \
  --cache-control 'public,max-age=0,s-maxage=60,must-revalidate'

aws s3 cp "${source_dir}/index.html" "s3://${bucket_name}/interview/ntq/index.html" \
  --region "$bucket_region" --sse AES256 \
  --content-type 'text/html; charset=utf-8' \
  --cache-control 'public,max-age=0,s-maxage=60,must-revalidate'

invalidation_id="$(aws cloudfront create-invalidation \
  --distribution-id "$distribution_id" \
  --paths '/interview/ntq/*' --query 'Invalidation.Id' --output text)"

aws cloudfront wait invalidation-completed \
  --distribution-id "$distribution_id" --id "$invalidation_id"

terraform output -raw website_url
printf '\n'
