#!/usr/bin/env bash
# Copy this template into a website repository for a new domain.
#
#   bash sample/new-site.sh <domain> <target-repo> [options]
#
# Options (defaults in brackets):
#   --region <aws-region>     bucket region [ap-southeast-2]
#   --www                     also serve www.<domain> (apex domains only)
#   --branch <name>           branch that deploys [main]
#   --build "<command>"       build command [npm run build]
#   --test "<command>"        test command [npm test]
#   --dist <dir>              build output folder [dist]
#   --node <version>          Node.js version for CI [lts/*]
#   --zone-id <id>            Cloudflare Zone ID written to terraform.tfvars
#   --force                   overwrite existing files
#
# Creates <target-repo>/infra/<domain>/ and <target-repo>/.github/workflows/publish.yml.
set -euo pipefail

usage() { sed -n '2,17p' "$0" | sed 's/^# \{0,1\}//'; exit "${1:-1}"; }

[[ $# -ge 2 ]] || usage
domain="$1"; target="$2"; shift 2
region="ap-southeast-2"; include_www=false; branch=main
build_cmd="npm run build"; test_cmd="npm test"; dist_dir=dist; node_version="lts/*"
zone_id=""; force=false

while [[ $# -gt 0 ]]; do
  case "$1" in
    --region) region="$2"; shift 2 ;;
    --www) include_www=true; shift ;;
    --branch) branch="$2"; shift 2 ;;
    --build) build_cmd="$2"; shift 2 ;;
    --test) test_cmd="$2"; shift 2 ;;
    --dist) dist_dir="$2"; shift 2 ;;
    --node) node_version="$2"; shift 2 ;;
    --zone-id) zone_id="$2"; shift 2 ;;
    --force) force=true; shift ;;
    -h|--help) usage 0 ;;
    *) echo "Unknown option: $1" >&2; usage ;;
  esac
done

if ! [[ "$domain" =~ ^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$ ]]; then
  echo "Domain must be a lowercase hostname such as app.example.com" >&2; exit 1
fi
if [[ -n "$zone_id" && ! "$zone_id" =~ ^[a-fA-F0-9]{32}$ ]]; then
  echo "--zone-id must be the 32-character Cloudflare Zone ID" >&2; exit 1
fi
[[ -d "$target" ]] || { echo "Target repository not found: $target" >&2; exit 1; }

sample_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
target="$(cd -- "$target" && pwd)"
infra_dest="${target}/infra/${domain}"
workflow_dest="${target}/.github/workflows/publish.yml"

if ! $force; then
  for path in "$infra_dest" "$workflow_dest"; do
    [[ -e "$path" ]] && { echo "Already exists: $path (use --force to overwrite)" >&2; exit 1; }
  done
fi

# Values are passed through the environment so perl never interprets them.
export T_DOMAIN="$domain" T_SLUG="${domain//./-}" T_REGION="$region" T_WWW="$include_www" \
  T_BRANCH="$branch" T_BUILD="$build_cmd" T_TEST="$test_cmd" T_DIST="$dist_dir" T_NODE="$node_version"
render() {
  perl -pe 's/__DOMAIN__/$ENV{T_DOMAIN}/g; s/__SLUG__/$ENV{T_SLUG}/g; s/__REGION__/$ENV{T_REGION}/g;
            s/__INCLUDE_WWW__/$ENV{T_WWW}/g; s/__BRANCH__/$ENV{T_BRANCH}/g; s/__BUILD_COMMAND__/$ENV{T_BUILD}/g;
            s/__TEST_COMMAND__/$ENV{T_TEST}/g; s/__DIST_DIR__/$ENV{T_DIST}/g; s/__NODE_VERSION__/$ENV{T_NODE}/g' "$1" > "$2"
}

mkdir -p "$infra_dest" "$(dirname "$workflow_dest")"
for file in main.tf variables.tf outputs.tf providers.tf terraform.tf routing.js.tftpl publish.sh .gitignore .terraform.lock.hcl; do
  cp "${sample_dir}/infra/site/${file}" "${infra_dest}/${file}"
done
chmod +x "${infra_dest}/publish.sh"
render "${sample_dir}/infra/site/terraform.tfvars.example" "${infra_dest}/terraform.tfvars.example"
render "${sample_dir}/infra/site/README.md" "${infra_dest}/README.md"
render "${sample_dir}/infra/site/404.html" "${infra_dest}/404.html"
render "${sample_dir}/.github/workflows/publish.yml" "$workflow_dest"

if [[ ! -e "${infra_dest}/terraform.tfvars" ]]; then
  if [[ -n "$zone_id" ]]; then
    sed "s|^# cloudflare_zone_id = .*|cloudflare_zone_id = \"${zone_id}\"|" \
      "${infra_dest}/terraform.tfvars.example" > "${infra_dest}/terraform.tfvars"
  else
    cp "${infra_dest}/terraform.tfvars.example" "${infra_dest}/terraform.tfvars"
  fi
fi

if grep -rnI '__[A-Z_]*__' "$infra_dest" "$workflow_dest"; then
  echo "Unreplaced placeholders above" >&2; exit 1
fi

cat <<EOF
Created:
  ${infra_dest}/
  ${workflow_dest}

Next: follow ${infra_dest}/README.md (terraform init/plan/apply, publish, DNS, GitHub settings).
EOF
