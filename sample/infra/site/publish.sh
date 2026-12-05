#!/usr/bin/env bash
# Build the site, publish the build folder to the website prefix in S3, then
# invalidate CloudFront.
#
#   BUILD_COMMAND  build command run at the repository root (default: npm run build)
#   DIST_DIR       build output relative to the repository root (default: dist)
#   ASSETS_DIR     hashed files inside DIST_DIR cached for a year (default: assets)
#   SKIP_BUILD=1   reuse an existing build (CI builds and tests in an earlier step)
#
# Bucket, region, prefix, distribution and URL come from the environment (CI) or
# from `terraform output` in this folder (local runs).
set -euo pipefail

infra_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
repo_dir="$(cd -- "${infra_dir}/../.." && pwd)"
dist_dir="${repo_dir}/${DIST_DIR:-dist}"
assets_dir="${ASSETS_DIR:-assets}"

tf_output() { terraform -chdir="$infra_dir" output -raw "$1"; }

bucket_name="${BUCKET_NAME:-$(tf_output bucket_name)}"
bucket_region="${BUCKET_REGION:-$(tf_output bucket_region)}"
website_prefix="${WEBSITE_PREFIX:-$(tf_output website_prefix)}"
distribution_id="${CLOUDFRONT_DISTRIBUTION_ID:-$(tf_output cloudfront_distribution_id)}"
website_url="${WEBSITE_URL:-$(tf_output website_url)}"

if [[ "${SKIP_BUILD:-0}" != "1" ]]; then
  (cd "$repo_dir" && bash -c "${BUILD_COMMAND:-npm run build}")
fi
test -s "${dist_dir}/index.html" || { echo "Missing ${dist_dir}/index.html" >&2; exit 1; }
# CloudFront answers missing paths with /404.html. A site without its own error
# page gets the default one kept next to this script.
if [[ ! -s "${dist_dir}/404.html" ]]; then
  echo "No 404.html in the build: using ${infra_dir}/404.html" >&2
  cp "${infra_dir}/404.html" "${dist_dir}/404.html"
fi

destination="s3://${bucket_name}/${website_prefix}"

# Hashed build files never change under the same name: cache them for a year.
# Old hashes are kept so pages still cached by browsers/CDN keep working.
if [[ -d "${dist_dir}/${assets_dir}" ]]; then
  aws s3 sync "${dist_dir}/${assets_dir}" "${destination}/${assets_dir}" \
    --region "$bucket_region" --sse AES256 \
    --cache-control 'public,max-age=31536000,immutable'
fi

# Everything else: short CDN cache, browsers revalidate. Uploaded after assets so
# new HTML never points at missing files. --delete removes pages that no longer
# exist (bucket versioning keeps a copy).
aws s3 sync "$dist_dir" "${destination}/" \
  --region "$bucket_region" --sse AES256 --delete \
  --exclude "${assets_dir}/*" --exclude '.DS_Store' \
  --cache-control 'public,max-age=0,s-maxage=60,must-revalidate'

invalidation_id="$(aws cloudfront create-invalidation \
  --distribution-id "$distribution_id" \
  --paths '/*' --query 'Invalidation.Id' --output text)"

aws cloudfront wait invalidation-completed \
  --distribution-id "$distribution_id" --id "$invalidation_id"

printf '%s\n' "$website_url"
