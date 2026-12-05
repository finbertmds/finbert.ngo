# Triển khai __DOMAIN__ (S3 + CloudFront, DNS trên Cloudflare)

Tạo từ template `sample/` của repo irregular_verbs.

- **S3** `__DOMAIN__` (__REGION__): bucket private, chỉ CloudFront (OAC) đọc được prefix `website/`; versioning, phiên bản cũ hết hạn sau 30 ngày; `prevent_destroy`.
- **ACM** (us-east-1), xác thực DNS tự động bằng CNAME trên Cloudflare.
- **CloudFront**: HTTPS, HTTP/2+3, function `routing` (thêm `/` cuối, `…/` → `…/index.html`, `www` → domain gốc nếu `include_www`), lỗi 403/404 trả `/404.html`.
- **Cloudflare**: CNAME website (DNS only), bật bằng `manage_website_dns`.
- **IAM policy** `__SLUG__-deploy`: quyền tối thiểu cho CI.

## 1. Chuẩn bị

- Terraform ≥ 1.5, AWS CLI v2 đã đăng nhập, Node.
- Cloudflare API token quyền **Zone → DNS → Edit** cho zone chứa domain.
- `terraform.tfvars` có `cloudflare_zone_id` (Cloudflare → zone → Overview → Zone ID).
- Build phải sinh `index.html`. Nếu build không có `404.html`, `publish.sh` dùng trang mặc định `404.html` trong thư mục này (sửa tùy ý, giữ tự chứa).

```bash
read -r -s -p 'Cloudflare API token: ' CLOUDFLARE_API_TOKEN; printf '\n'; export CLOUDFLARE_API_TOKEN
```

## 2. Tạo hạ tầng

```bash
cd infra/__DOMAIN__
terraform init
terraform plan -out=deploy.tfplan   # chỉ được có "create"
terraform apply deploy.tfplan
```

## 3. Publish thử, kiểm tra qua domain CloudFront

```bash
BUILD_COMMAND='__BUILD_COMMAND__' DIST_DIR=__DIST_DIR__ bash publish.sh
curl -sI "https://$(terraform output -raw cloudfront_domain_name)/" | head -1
```

## 4. Trỏ domain

Đặt `manage_website_dns = true` trong `terraform.tfvars` rồi `terraform apply`. Record phải là **DNS only** (không proxy). Nếu Cloudflare đã có record cùng tên, xóa hoặc `terraform import` trước.

```bash
curl -sI https://__DOMAIN__/ | head -1
```

## 5. GitHub Actions

Workflow `.github/workflows/publish.yml` chạy khi push vào `__BRANCH__` hoặc *Run workflow*: `npm ci` → test → build → `publish.sh`.

| Loại | Tên | Giá trị |
| --- | --- | --- |
| Secret | `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` (tùy chọn `AWS_SESSION_TOKEN`) | Access key của IAM user deploy |
| Variable | `CLOUDFRONT_DISTRIBUTION_ID` | `terraform output -raw cloudfront_distribution_id` |

```bash
gh variable set CLOUDFRONT_DISTRIBUTION_ID --body "$(terraform output -raw cloudfront_distribution_id)"
gh secret set AWS_ACCESS_KEY_ID
gh secret set AWS_SECRET_ACCESS_KEY
```

IAM user deploy cần policy `terraform output -raw deploy_policy_arn`: đặt `deploy_iam_user` trong tfvars để Terraform tự gắn, hoặc gắn thủ công.

## Ghi chú

- State local (`terraform.tfstate`, gitignore). Sao lưu nó; không copy state sang site khác.
- Muốn xóa site: bỏ `prevent_destroy`, làm rỗng bucket, rồi `terraform destroy`.
