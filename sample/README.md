# Template: website tĩnh trên AWS S3 + CloudFront, DNS Cloudflare

Template dùng lại hạ tầng của `infra/ivenglish.finbert.ngo` cho một website mới.

```
sample/
├── new-site.sh                     # copy template vào repo mới và thay placeholder
├── infra/site/                     # Terraform + publish.sh (→ infra/<domain>/)
│   ├── main.tf variables.tf outputs.tf providers.tf terraform.tf
│   ├── routing.js.tftpl            # CloudFront Function: /path → /path/, www → apex
│   ├── publish.sh                  # build → s3 sync → invalidate
│   ├── 404.html                    # trang lỗi mặc định, tự chứa (ảnh inline)
│   ├── terraform.tfvars.example    # có placeholder __DOMAIN__, __REGION__…
│   └── README.md                   # hướng dẫn cho site được tạo ra
└── .github/workflows/publish.yml   # workflow CI (→ .github/workflows/publish.yml)
```

Thư mục `sample/.github` không chạy trên GitHub (GitHub chỉ đọc `.github` ở root repo).

## Yêu cầu với website mới

- Site tĩnh build ra một thư mục (mặc định `dist/`) có `index.html`.
- `404.html`: nếu build có sẵn thì dùng bản đó; nếu không, `publish.sh` dùng `infra/<domain>/404.html` (trang mặc định, đã điền domain). Muốn đổi nội dung thì sửa file này — giữ nó tự chứa vì CloudFront trả nó cho mọi đường dẫn.
- Trang con nằm dạng `<path>/index.html` (CloudFront Function tự thêm `/` và `index.html`).
- File có hash nằm trong `dist/assets/` (đổi bằng `ASSETS_DIR` nếu khác) được cache 1 năm.
- Domain nằm trong một zone Cloudflare bạn quản lý; bucket tên = domain chưa tồn tại.

## Các bước tạo website mới

### 1. Sinh file từ template

```bash
bash sample/new-site.sh app.example.com ../my-new-site \
  --region ap-southeast-2 \
  --zone-id <CLOUDFLARE_ZONE_ID> \
  --build "npm run build" --test "npm test" --dist dist --node 24
```

Domain gốc (apex, ví dụ `example.com`) thì thêm `--www` để phục vụ cả `www.example.com` và redirect về domain gốc. Lệnh tạo:

- `../my-new-site/infra/app.example.com/` (Terraform, `publish.sh`, `terraform.tfvars`, README riêng)
- `../my-new-site/.github/workflows/publish.yml`

Lệnh từ chối ghi đè file đã có, trừ khi thêm `--force`. Nó kiểm tra không còn placeholder `__…__`.

### 2. Tạo hạ tầng

```bash
cd ../my-new-site/infra/app.example.com
export CLOUDFLARE_API_TOKEN=...      # token Zone → DNS → Edit
terraform init
terraform plan -out=deploy.tfplan    # chỉ được có create
terraform apply deploy.tfplan
```

### 3. Publish thử và kiểm tra

```bash
bash publish.sh
curl -sI "https://$(terraform output -raw cloudfront_domain_name)/"
```

### 4. Trỏ DNS

`manage_website_dns = true` trong `terraform.tfvars` → `terraform apply` → kiểm tra `https://app.example.com/`.

### 5. Bật CI

```bash
gh variable set CLOUDFRONT_DISTRIBUTION_ID --body "$(terraform output -raw cloudfront_distribution_id)"
gh secret set AWS_ACCESS_KEY_ID
gh secret set AWS_SECRET_ACCESS_KEY
```

Gắn policy `terraform output -raw deploy_policy_arn` cho IAM user của key đó (hoặc đặt `deploy_iam_user` trong tfvars). Commit `infra/<domain>/` (trừ file gitignore: state, tfvars, plan) và `.github/workflows/publish.yml`, push lên nhánh deploy.

## Lưu ý an toàn

- **Không bao giờ copy `terraform.tfstate`** từ site khác: Terraform sẽ coi resource của site cũ là của site mới và có thể xóa chúng. `new-site.sh` không copy state.
- Mỗi site một bucket, một state, một IAM policy.
- Cập nhật template: sửa trong `sample/`, chạy `terraform fmt` và thử `new-site.sh` vào một thư mục tạm.
