# Triển khai finbert.ngo bằng Terraform

Bộ cấu hình này dùng bucket **đã có** `s3://finbert.ngo/`, tạo CloudFront/OAC và certificate ACM tại `us-east-1`. Domain và DNS giữ tại **Cloudflare**; Terraform dùng Cloudflare API token để tự tạo CNAME xác thực ACM. Sau khi publish và kiểm tra CloudFront, bật `manage_website_dns = true` để Terraform tự tạo/cập nhật CNAME website `@`/`www`. Không cần Route 53. Không tạo lại hoặc di chuyển bucket. Nội dung site (trang chủ Astro và các app trong `public/`) được build rồi upload bằng `publish.sh`.

```text
Người xem → HTTPS finbert.ngo → CloudFront → HTTPS + OAC → S3 finbert.ngo
                              ↑
                        ACM us-east-1
Cloudflare DNS (DNS only; apex CNAME flattening) → CloudFront
```

Hành vi sau triển khai:

- `https://finbert.ngo/` phục vụ trang chủ riêng từ `s3://finbert.ngo/website/index.html`, giữ nguyên URL.
- Nếu thiếu `index.html`, CloudFront hiển thị `404.html` với HTTP 404, giữ nguyên URL. Terraform upload và quản lý object `website/404.html` từ `dist/404.html` (build từ `src/pages/404.astro` ở root repo); kiểm tra nội dung cũ nếu key này đã tồn tại.
- `www.finbert.ngo` chuyển hướng về `finbert.ngo`, giữ path và query string.
- HTTP chuyển sang HTTPS. CloudFront đọc S3 bằng OAC ký request `always`.
- Bucket chặn public access; distribution này được đọc toàn bộ prefix `${website_prefix}/*` (mặc định `website/*`). CloudFront dùng origin path `/website`, nên URL website không có prefix này.
- HTML/JSON cache trên CDN 60 giây, browser revalidate; `assets/*` (tên có hash) cache 1 năm; mỗi lần publish invalidation `/*`.
- Có security headers qua managed SecurityHeadersPolicy; policy này không cấu hình CSP riêng.

Đây là website công khai. OAC bảo vệ origin S3, không xác thực người xem. Mọi file build trong `dist/` đều là nội dung công khai sau publish; không đặt tài liệu riêng tư vào `public/` hoặc prefix website trên S3. Policy này chỉ cấp CloudFront quyền đọc prefix website, không cấp quyền đọc các key khác trong bucket.

## GitHub Actions: tự publish khi push vào `main`

Workflow [`.github/workflows/publish.yml`](../../.github/workflows/publish.yml) chạy `npm ci`, tạo AWS profile `finbert-ngo-deploy`, rồi gọi `bash infra/finbert-ngo/publish.sh` để build, upload S3 và chờ invalidation CloudFront hoàn tất. Có thể chạy thủ công qua **Actions → Publish website → Run workflow** trên nhánh `main`. Các lần deploy chạy tuần tự.

### Thiết lập credentials một lần

Trong repo GitHub **Settings → Secrets and variables → Actions → New repository secret**, thêm:

| Secret | Giá trị |
| --- | --- |
| `AWS_ACCESS_KEY_ID` | Access key của credentials dùng deploy |
| `AWS_SECRET_ACCESS_KEY` | Secret key tương ứng |
| `AWS_SESSION_TOKEN` | Chỉ thêm nếu dùng credentials tạm thời; phải cập nhật cả ba secret khi hết hạn |

Runner tạo profile mới từ các secret trên; không sử dụng được profile/SSO session lưu trên máy cá nhân. Không cần OIDC hay Terraform state trên runner. Cách xác thực bằng profile và biến `AWS_PROFILE` được mô tả trong [AWS CLI documentation](https://docs.aws.amazon.com/cli/latest/userguide/cli-configure-profiles.html).

Credentials cần quyền liệt kê/upload trong `s3://finbert.ngo/website/` và tạo/đọc invalidation của distribution `E3BGRFTF218EZG`. Policy cho danh tính deploy:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": "s3:ListBucket",
      "Resource": "arn:aws:s3:::finbert.ngo",
      "Condition": {
        "StringLike": { "s3:prefix": ["website/", "website/*"] }
      }
    },
    {
      "Effect": "Allow",
      "Action": ["s3:PutObject", "s3:AbortMultipartUpload"],
      "Resource": "arn:aws:s3:::finbert.ngo/website/*"
    },
    {
      "Effect": "Allow",
      "Action": ["cloudfront:CreateInvalidation", "cloudfront:GetInvalidation"],
      "Resource": "arn:aws:cloudfront::450114866570:distribution/E3BGRFTF218EZG"
    }
  ]
}
```

Tham chiếu quyền: [S3 API permissions](https://docs.aws.amazon.com/AmazonS3/latest/userguide/using-with-s3-policy-actions.html), [CloudFront actions](https://docs.aws.amazon.com/service-authorization/latest/reference/list_cloudfront.html).

Workflow dùng output đã triển khai: bucket `finbert.ngo`, region `ap-southeast-2`, prefix `website`, distribution `E3BGRFTF218EZG`, URL `https://finbert.ngo/`. Nếu đổi hạ tầng, cập nhật các biến `env` trong workflow tương ứng.

`publish.sh` nhận `BUCKET_NAME`, `BUCKET_REGION`, `WEBSITE_PREFIX`, `CLOUDFRONT_DISTRIBUTION_ID`, `WEBSITE_URL` từ môi trường; biến nào chưa đặt sẽ đọc output Terraform local. Chạy local vẫn dùng `AWS_PROFILE=YOUR_PROFILE bash publish.sh`. Trang `404.html` vẫn do Terraform quản lý và không được upload bởi workflow này.

## 1. Điều kiện và kiểm tra hiện trạng

Cần Terraform >= 1.5, AWS CLI v2, AWS credentials của account sở hữu bucket và quyền quản lý S3 bucket configuration/policy, upload object, CloudFront và ACM. Cần quyền sửa DNS của zone `finbert.ngo` trên Cloudflare. Dùng AWS profile/SSO hiện có; không đặt access key vào Terraform. Không cấp thêm IAM role cho CloudFront: OAC dùng service principal trong bucket policy.

Chạy từ thư mục này:

```bash
cd infra/finbert-ngo
export AWS_PROFILE=YOUR_PROFILE
aws sts get-caller-identity
aws s3api get-bucket-location --bucket finbert.ngo
dig +short NS finbert.ngo
```

Nếu `LocationConstraint` là `null`, bucket ở `us-east-1`; `EU` là `eu-west-1`; giá trị khác chính là region. Ghi đúng region vào `terraform.tfvars`. Không mặc định Tokyo cho bucket đã tồn tại.

Kiểm tra bucket policy, ownership/ACL, encryption, versioning, website configuration hiện tại. **Cấu hình mới thay thế toàn bộ bucket policy**, bật Block Public Access và tắt ACL; nó có thể ảnh hưởng ứng dụng đang dùng bucket. Nếu cần giữ các quyền cũ, ghép các statement hợp lệ vào `data.aws_iam_policy_document.website` trước khi apply. Nếu bucket ACL cấp quyền cho bên khác, cần xử lý ACL đó trước khi bật BucketOwnerEnforced. Object SSE-KMS hiện có không tự đổi mã hóa khi đổi default encryption; script `publish.sh` dùng SSE-S3 rõ ràng.

Sao lưu các cấu hình hiện có vào thư mục local, không đưa backup lên website:

```bash
mkdir -p backups
aws s3api get-bucket-policy --bucket finbert.ngo --query Policy --output text > backups/policy.json
aws s3api get-bucket-acl --bucket finbert.ngo > backups/acl.json
aws s3api get-bucket-ownership-controls --bucket finbert.ngo > backups/ownership.json
aws s3api get-bucket-encryption --bucket finbert.ngo > backups/encryption.json
aws s3api get-bucket-versioning --bucket finbert.ngo > backups/versioning.json
aws s3api get-public-access-block --bucket finbert.ngo > backups/public-access.json
aws s3api get-bucket-website --bucket finbert.ngo > backups/website.json
```

Một số lệnh có thể báo cấu hình chưa tồn tại; phân biệt lỗi đó với AccessDenied. Không dùng file backup rỗng để restore. Bucket bản thân nó chỉ là data source trong Terraform nên không bị Terraform xóa, nhưng các cấu hình con được Terraform quản lý.

## 2. Chuẩn bị Cloudflare DNS

Trong Cloudflare Dashboard, mở zone **finbert.ngo** và kiểm tra zone đã **Active**. `dig +short NS finbert.ngo` phải trả về nameserver Cloudflare của zone đó. Giữ nguyên Cloudflare làm authoritative DNS; không tạo hosted zone Route 53 hay đổi nameserver sang AWS.

Xuất bản sao DNS hiện tại trong **DNS → Records → Import and Export**. Ghi lại record đang phục vụ apex (`@`) và `www` để rollback. Giữ các record MX, TXT/SPF/DKIM/DMARC và subdomain khác. Nếu apex đang có MX/TXT, Cloudflare CNAME flattening hỗ trợ dùng CNAME tại apex cùng các record đó.

Chưa đổi record website ở bước này. Terraform sẽ tạo CNAME validation ở bước 4; chuyển traffic sau khi CloudFront và nội dung đã kiểm tra xong ở bước 5.

### 2.1. Tạo API token Cloudflare

1. Mở **My Profile → API Tokens → Create Token**, chọn template **Edit zone DNS**.
2. Đặt tên, ví dụ `terraform-finbert-ngo-acm`.
3. Permissions: **Zone → DNS → Edit**. Trong **Zone Resources**, chọn **Include → Specific zone → finbert.ngo**. Không cần quyền toàn account hoặc Global API Key; cấu hình dùng Zone ID trực tiếp nên không cần quyền tìm kiếm zone.
4. Kiểm tra summary rồi **Create Token**. Lưu secret vào trình quản lý mật khẩu; Cloudflare chỉ hiển thị một lần. Nếu đặt ngày hết hạn/IP restriction, bảo đảm máy chạy Terraform đáp ứng điều kiện đó.
5. Mở **Overview** của zone `finbert.ngo`, sao chép **Zone ID** (32 ký tự hex), không dùng Account ID.

Token cấp quyền sửa DNS trong zone; Terraform quản lý các CNAME validation trong `cloudflare_dns_record.certificate`; khi bật `manage_website_dns`, nó quản lý thêm hai CNAME website trong `cloudflare_dns_record.website`. Cùng token DNS Edit và Zone ID dùng cho cả hai phần.

### 2.2. Nạp token và Zone ID vào terminal

Các lệnh dưới chạy trong **Bash**, tương thích Bash 3.2 trên macOS. Nếu đang dùng zsh, chạy `bash` trước. Nhập token ẩn để không đưa secret vào shell history:

```bash
read -r -s -p 'Cloudflare API token: ' CLOUDFLARE_API_TOKEN
printf '\n'
export CLOUDFLARE_API_TOKEN
export TF_VAR_cloudflare_zone_id='REPLACE_WITH_YOUR_ZONE_ID'
```

Có thể khai báo `cloudflare_zone_id = "..."` trong `terraform.tfvars` thay cho `TF_VAR_cloudflare_zone_id`; Zone ID không phải secret. Không khai báo token trong tfvars, provider, file `.env` được commit hoặc command có token literal. Cloudflare provider tự đọc `CLOUDFLARE_API_TOKEN`. Cần nạp biến trong cùng terminal trước các lệnh plan/apply/import có Cloudflare và khi mở terminal mới. CI dùng secret store để inject biến tương ứng; `publish.sh` chỉ upload AWS nên không cần token Cloudflare.

Kiểm tra token bằng API (cần `curl`; `jq` giúp đọc JSON nếu có):

```bash
curl --fail --silent --show-error \
  'https://api.cloudflare.com/client/v4/user/tokens/verify' \
  --header "Authorization: Bearer ${CLOUDFLARE_API_TOKEN}"
```

Kỳ vọng `success: true`, `result.status: "active"`. Verify chỉ kiểm tra token hoạt động; quyền đúng zone còn được kiểm tra khi provider đọc/ghi record. Xong phiên Terraform có thể chạy `unset CLOUDFLARE_API_TOKEN`; việc bỏ biến hoặc đổi token không xóa DNS và không ngăn ACM gia hạn nếu CNAME vẫn còn.

## 3. Khởi tạo Terraform và nhận quản lý cấu hình cũ

```bash
# Chỉ copy khi chưa có file; giữ tfvars hiện tại nếu đã import/deploy.
cp -n terraform.tfvars.example terraform.tfvars
```

Trang lỗi `404.html` được build từ site Astro ở root repo; build trước mỗi lần plan/apply:

```bash
(cd ../.. && npm install && npm run build)
```

Sửa `bucket_region` theo bucket thực tế; kiểm tra `bucket_name`, `domain_name`, `website_prefix` và Zone ID Cloudflare (biến môi trường ở bước 2 hoặc tfvars) trong `terraform.tfvars`. Xóa `hosted_zone_id` nếu dùng file từ phiên bản cũ, sau đó:

```bash
terraform init
terraform fmt -check
terraform validate
```

Nếu các cấu hình S3 dưới đây **đã tồn tại**, import từng resource tương ứng. Không import mục chưa tồn tại; Terraform sẽ tạo cấu hình đó. Không import bucket vào resource `aws_s3_bucket` vì bộ này chỉ tham chiếu bucket qua data source.

```bash
terraform import aws_s3_bucket_public_access_block.website finbert.ngo
terraform import aws_s3_bucket_ownership_controls.website finbert.ngo
terraform import aws_s3_bucket_server_side_encryption_configuration.website finbert.ngo
terraform import aws_s3_bucket_versioning.website finbert.ngo
terraform import aws_s3_bucket_policy.website finbert.ngo
```

Nếu domain đã gắn vào CloudFront distribution khác, phải giải phóng/chuyển alias trước; bộ này tạo distribution mới.

**Nếu đã apply bản Route 53 trước đây:** chạy `terraform state list` và sao lưu state trước khi chuyển sang bản này. Những resource `aws_route53_record.certificate[...]` và `aws_route53_record.website[...]` có trong state sẽ bị Terraform lên kế hoạch xóa vì đã bỏ khỏi code. Nếu cần giữ record cũ, dùng `terraform state rm 'ĐỊA_CHỈ_RESOURCE_ĐÚNG_TRONG_STATE'` cho từng record để bỏ quản lý mà không xóa DNS, rồi kiểm tra lại plan. Không chạy `state rm` cho resource AWS khác. Sao chép DNS cần thiết sang Cloudflare và kiểm tra delegation trước khi cutover; không apply plan có xóa DNS ngoài dự kiến. Nếu chưa từng apply bản cũ, bỏ qua phần chuyển đổi state này.

Không để hai Terraform state cùng quản lý các resource này. Commit `.terraform.lock.hcl` sau init; giữ state và tfvars trong nơi an toàn. Bộ này dùng local state để bắt đầu; khi làm việc nhóm nên chuyển sang backend S3 private riêng có state locking, không đặt state vào prefix website.

## 4. Tự động xác thực Cloudflare và triển khai AWS

### 4.1. Nếu đã tạo certificate hoặc CNAME từ quy trình cũ

Giữ nguyên state hiện có. Certificate đã được bootstrap bằng `-target` sẽ được tái sử dụng; không tạo lại chỉ để chuyển sang tự động. Từ bây giờ không cần `-target` vì Terraform tự nối dependency ACM → Cloudflare CNAME → ACM validation → CloudFront.

Nếu bạn **đã thêm CNAME validation thủ công**, import record trước khi full apply để tránh lỗi trùng. Lấy DNS record ID từ Cloudflare API (cần `jq` cho ví dụ sau; thay `_TOKEN...` bằng tên thật từ ACM output):

```bash
curl --fail --silent --show-error --get \
  "https://api.cloudflare.com/client/v4/zones/${TF_VAR_cloudflare_zone_id}/dns_records" \
  --header "Authorization: Bearer ${CLOUDFLARE_API_TOKEN}" \
  --data-urlencode 'type=CNAME' \
  --data-urlencode 'name=_TOKEN.finbert.ngo' \
  | jq '.result[] | {id, name, content, proxied}'
```

Nếu Zone ID chỉ nằm trong tfvars, thay `${TF_VAR_cloudflare_zone_id}` trong URL bằng Zone ID thật. Kiểm tra name/target đúng certificate trước khi import. Provider v5 dùng ID dạng **ZONE_ID/RECORD_ID**:

```bash
terraform import 'cloudflare_dns_record.certificate["finbert.ngo"]' 'ZONE_ID/RECORD_ID_APEX_VALIDATION'
terraform import 'cloudflare_dns_record.certificate["www.finbert.ngo"]' 'ZONE_ID/RECORD_ID_WWW_VALIDATION'
```

Chỉ import CNAME validation thực sự tồn tại; không import record website `@`/`www` vào các địa chỉ này. Nếu chưa tạo CNAME thủ công, bỏ qua các lệnh import; Terraform sẽ tạo chúng. Các S3 resource đã import không cần import lại. Nếu bucket chưa có bucket policy và import báo `Cannot import non-existent remote object`, bỏ qua import đó; full apply sẽ tạo policy.

### 4.2. Plan/apply đầy đủ

```bash
terraform plan -out=deploy.tfplan
terraform show deploy.tfplan
terraform apply deploy.tfplan
terraform output acm_validation_records
terraform output cloudflare_website_records
```

Tạo plan mới sau khi đổi code; không apply lại file plan đã lưu từ quy trình cũ. Kiểm tra plan: Terraform tạo/tái sử dụng certificate ở `us-east-1`, tạo hai CNAME validation với `proxied = false` (**DNS only**) và `ttl = 1` (**Auto**), chờ ACM `ISSUED`, rồi tạo CloudFront/OAC/function, cập nhật bucket policy và upload `website/404.html`. Giữ `manage_website_dns = false` ở lần apply hạ tầng đầu tiên: Terraform chưa quản lý `@`/`www`, nên chưa chuyển traffic. Distribution được cấu hình chờ `Deployed`.

Trong Cloudflare DNS settings, chỉ dùng CNAME flattening mặc định cho apex; không chọn **Flatten all CNAMEs** hoặc bật flattening riêng cho CNAME validation. Resource đặt `settings.flatten_cname = false` cho từng CNAME validation; không đổi thiết lập flattening toàn zone. Giữ CNAME validation để ACM gia hạn tự động; không xóa trên Dashboard sau deploy. Token hết hạn không xóa record, nhưng cần token hợp lệ cho lần chạy Terraform tiếp theo.

Nếu apply đang chờ ACM, có thể kiểm tra từ terminal khác:

```bash
# Thay tên bằng name thật trong ACM Console/output.
dig +short CNAME _TOKEN.finbert.ngo
aws acm describe-certificate \
  --region us-east-1 \
  --certificate-arn "$(terraform output -raw acm_certificate_arn)" \
  --query 'Certificate.{Status:Status,Validation:DomainValidationOptions}'
```

Nếu output chưa được lưu vì apply đầu tiên còn đang chạy, lấy ARN/CNAME trong ACM Console tại **us-east-1**. `PENDING_VALIDATION` kéo dài: kiểm tra đúng zone/nameserver, CNAME DNS only, flattening và CAA có cho Amazon cấp certificate. Nếu timeout, sửa nguyên nhân rồi plan/apply lại; không cần tạo certificate mới.

Không cần bật S3 Static website hosting. Nếu bucket đã bật tính năng đó, CloudFront vẫn dùng REST endpoint; có thể tắt sau khi kiểm tra không còn phụ thuộc endpoint cũ:

```bash
aws s3api delete-bucket-website --bucket finbert.ngo
```

Lệnh trên nằm ngoài Terraform; backup cấu hình website trước nếu cần khôi phục. Bucket vẫn private nhờ Block Public Access.

## 5. Publish site, kiểm tra và trỏ domain trên Cloudflare

```bash
bash publish.sh
terraform output
```

Script chạy `npm run build` ở root repo rồi `aws s3 sync` thư mục `dist/` lên `s3://finbert.ngo/website/` (theo output `website_prefix`): trước tiên `assets/*` với cache 1 năm, sau đó phần còn lại (trang chủ, icon) với cache ngắn, SSE-S3, cuối cùng invalidation `/*` và chờ hoàn tất. `404.html` bị loại vì Terraform publish nó. Script không dùng `--delete`, nên file cũ đã đổi tên/xóa khỏi repo vẫn còn trên S3 và có thể còn truy cập được; xóa đúng key trong prefix website bằng tay nếu cần gỡ nội dung. Region/bucket/prefix/distribution được đọc từ Terraform outputs. Khi cập nhật nội dung, chạy lại script; chỉ apply Terraform khi thay hạ tầng.

Trước khi đổi DNS website, kiểm tra qua CloudFront với domain thật để xác minh cả TLS và routing:

```bash
cf_domain="$(terraform output -raw cloudfront_domain_name)"
curl -I --connect-to "finbert.ngo:443:${cf_domain}:443" https://finbert.ngo/
curl -I --connect-to "www.finbert.ngo:443:${cf_domain}:443" 'https://www.finbert.ngo/interview/ntq/?check=1'
curl -I --connect-to "finbert.ngo:443:${cf_domain}:443" https://finbert.ngo/interview/ntq/
```

Kỳ vọng root và app trả 200; `www` trả 301 về apex, giữ path/query. Lệnh `--connect-to` giữ hostname/SNI thật nhưng kết nối tới CloudFront mới, nên không cần đổi DNS để thử. Có thể kiểm tra hostname `cloudfront_domain_name` cho origin, nhưng hostname đó không thay thế việc kiểm tra redirect `www`.

### 5.1. Cho Terraform quản lý DNS website

Dùng chính Cloudflare API token/Zone ID ở bước 2; không cần cài CLI riêng hoặc gọi API để tạo record. Terraform tự lấy hostname từ distribution, chẳng hạn `d15zj5rqjnnzad.cloudfront.net`; không hardcode hostname hoặc distribution ID vào tfvars.

Sau khi kiểm tra CloudFront và publish xong, sửa **file `terraform.tfvars` đang dùng** (không chỉ file example):

```hcl
manage_website_dns = true
```

Nếu chưa có CNAME website, không cần import. Nếu đã tạo CNAME `finbert.ngo` hoặc `www.finbert.ngo` thủ công, import từng record có sẵn **sau khi bật biến trên**, trước khi apply. Tra record ID bằng Cloudflare API (cần `jq`):

```bash
# Nếu Zone ID chỉ lưu trong tfvars, thay biến trong URL bằng Zone ID thật.
for dns_name in finbert.ngo www.finbert.ngo; do
  curl --fail --silent --show-error --get \
    "https://api.cloudflare.com/client/v4/zones/${TF_VAR_cloudflare_zone_id}/dns_records" \
    --header "Authorization: Bearer ${CLOUDFLARE_API_TOKEN}" \
    --data-urlencode "name=${dns_name}" \
    | jq '.result[] | {id, type, name, content, proxied}'
done

# Chỉ chạy lệnh tương ứng record đã có; thay ZONE_ID/RECORD_ID bằng giá trị thật.
terraform import 'cloudflare_dns_record.website["apex"]' 'ZONE_ID/RECORD_ID_APEX'
terraform import 'cloudflare_dns_record.website["www"]' 'ZONE_ID/RECORD_ID_WWW'
```

Không import MX/TXT hoặc CNAME validation vào các địa chỉ website. Nếu tên website còn A/AAAA thay vì CNAME, sao lưu và xử lý các A/AAAA xung đột của đúng tên đó trước khi tạo CNAME; Terraform không tự xóa record ngoài state. Không xóa MX/TXT/SPF/DKIM/DMARC hoặc DNS subdomain khác. Tránh xóa record website trước bước cutover vì có thể gián đoạn truy cập.

### 5.2. Apply chuyển DNS

Bảo đảm token/Zone ID vẫn được nạp trong terminal, rồi chạy từ `infra/finbert-ngo`:

```bash
terraform plan -out=dns.tfplan
terraform show dns.tfplan
terraform apply dns.tfplan
terraform output cloudflare_website_records
```

Plan phải tạo/cập nhật hai resource `cloudflare_dns_record.website["apex"]` và `["www"]`. Xem cả các thay đổi khác trong plan trước apply. Kết quả mong muốn:

| Type | Name | Target | Proxy status | TTL |
| --- | --- | --- | --- | --- |
| CNAME | `finbert.ngo` (`@`) | hostname CloudFront từ resource Terraform | **DNS only** | Auto |
| CNAME | `www.finbert.ngo` | cùng hostname CloudFront | **DNS only** | Auto |

Cloudflare tự flatten CNAME apex thành câu trả lời A/AAAA; không cần IP CloudFront cố định, Alias Route 53 hoặc AAAA riêng. `www` chuyển hướng bằng CloudFront Function đã có. Terraform cập nhật target nếu distribution hostname đổi.

**Giữ `manage_website_dns = true` sau cutover.** Đổi về `false` rồi apply sẽ xóa hai record do Terraform quản lý; đó không phải thao tác tạm ngừng quản lý hoặc rollback. Nếu muốn chuyển lại sang sửa thủ công mà giữ DNS, sao lưu state rồi bỏ đúng hai resource website khỏi state bằng `terraform state rm` trước khi đổi biến về false; không bỏ resource validation. Không dùng API/script khác để sửa cùng record trong lúc Terraform còn quản lý.

Giữ **DNS only** theo cấu hình này: HTTPS được kết thúc tại CloudFront bằng certificate ACM; phần SSL/TLS mode của Cloudflare không tham gia luồng truy cập DNS only. Không cần Cloudflare Origin Certificate. Nếu có Cloudflare Redirect Rules/Workers cũ cho website, ghi lại cấu hình để đối chiếu khi kiểm tra.

Đợi cache DNS cũ hết TTL rồi kiểm tra:

```bash
dig +short A finbert.ngo
dig +short AAAA finbert.ngo
dig +short CNAME www.finbert.ngo
```

Ở apex, `dig CNAME` có thể không trả record vì flattening; đó là bình thường. Kiểm tra HTTPS:

```bash
curl -I https://finbert.ngo/
curl -I https://www.finbert.ngo/
```

Kỳ vọng: root trả 200 sau khi upload trang chủ; URL thư mục thiếu slash trả 301; HTML/JSON trả 200; www về apex; HTTP sang HTTPS.

## 6. Mở rộng, giám sát và khôi phục

Trang chủ riêng dùng object `website/index.html` trong prefix website; routing và quyền đọc mặc định đã hỗ trợ. Trang chủ được build từ site Astro ở root repo và upload bằng `publish.sh` cùng các file trong `dist/`. Nếu chưa có object trang chủ, root hiển thị trang lỗi `404.html` với HTTP 404, không chuyển hướng.

Terraform upload `../../dist/404.html` vào `${website_prefix}/404.html`; CloudFront vẫn dùng URL `/404.html`. Trang được build từ `src/pages/404.astro` thành một file tự chứa (CSS inline, ảnh nhúng), nên không cần thêm quyền đọc file nào khác. Để đổi trang lỗi: sửa `src/pages/404.astro`, chạy `npm run build` ở root repo, rồi plan/apply; nếu chưa build, plan dừng với thông báo thiếu `dist/404.html`. Custom error response áp dụng cho toàn distribution: cả lỗi 403/404 từ origin đều hiển thị trang lỗi và trả HTTP 404. S3 private có thể trả 403 khi thiếu object vì CloudFront không có quyền ListBucket; cấu hình không cấp thêm quyền liệt kê bucket. Khi chẩn đoán lỗi quyền, lưu ý lỗi đó cũng có thể hiển thị thành 404.

Sau khi apply thay đổi trang lỗi, invalidate `/`, `/index.html` và `/404.html` để cập nhật cache hiện có. Kiểm tra khi chưa upload trang chủ bằng `curl -i https://finbert.ngo/`: kỳ vọng HTTP 404 và nội dung trang lỗi; khi có trang chủ, kỳ vọng HTTP 200. Không xóa trang chủ đang hoạt động chỉ để thử lỗi.

### Thêm folder hoặc trang mới

Ví dụ thêm `public/projects/demo/index.html`: Astro copy thành `dist/projects/demo/index.html`, `publish.sh` upload thành `s3://finbert.ngo/website/projects/demo/index.html`, và site phục vụ tại `https://finbert.ngo/projects/demo/`.

Chỉ cần chạy từ thư mục hạ tầng:

```bash
bash publish.sh
```

Không cần sửa tfvars, bucket policy, CloudFront hay DNS và không cần Terraform apply cho folder mới. Mọi file bên trong prefix website đã được CloudFront đọc. Không đổi mọi lỗi 403/404 thành HTTP 200: JSON thiếu phải trả lỗi để dễ phát hiện.

### Chuyển từ cấu hình danh sách pattern cũ (một lần)

Nếu đã có `terraform.tfvars`, xóa `public_object_patterns` và thêm `website_prefix = "website"`. Kiểm tra prefix này chưa chứa dữ liệu riêng tư. Build trước plan/apply; Terraform đổi origin path, giới hạn policy vào prefix mới và chuyển object lỗi sang `website/404.html`. Sau apply chạy `bash publish.sh` để upload toàn bộ build vào prefix mới và invalidate CDN. Nếu website đang hoạt động, nên upload trước nội dung `dist/` vào prefix mới (SSE-S3, cache headers như script) để tránh khoảng trống giữa apply và publish. Các object ở root bucket từ lần publish cũ không tự được di chuyển/xóa và không còn được distribution này đọc qua policy mới. Cloudflare DNS và URL công khai giữ nguyên.

Khuyến nghị bật CloudFront access logs và S3 server access logs vào bucket private riêng, có SSE-S3 và lifecycle; CloudTrail data events giới hạn thao tác ghi/xóa trên prefix website; theo dõi CloudWatch 4xx/5xx và đặt alarm theo traffic thực tế. Bộ Terraform hiện tại chưa tạo log destination, trail hoặc alarm để tránh can thiệp hệ thống giám sát hiện có. Khi dùng CloudTrail, mã hóa trail bằng KMS và giới hạn quyền đọc log. Có thể thêm WAF rate limiting khi cần kiểm soát request.

Chi phí gồm S3 storage/request, CloudFront theo gói hoặc usage được chọn trong account, phí gia hạn domain/Cloudflare theo gói đang dùng; không có phí hosted zone/query Route 53 từ bộ này; logs, CloudTrail data events, WAF/alarms và invalidation có thể phát sinh thêm. Versioning giữ bản cũ làm tăng storage; bộ này không tự xóa version cũ. Đánh giá lifecycle trước khi bật tự xóa; không áp lifecycle toàn bucket một cách mặc định.

Nếu upload sai, dùng S3 Versioning để chọn phiên bản cũ cho đúng các key bị ảnh hưởng rồi chạy invalidation. Nếu đổi hạ tầng sai, sửa Terraform về cấu hình mong muốn, plan/apply lại. Không dùng `terraform destroy` làm rollback: nó xóa CloudFront/certificate và các cấu hình con của bucket được quản lý, bucket và nội dung do publish.sh upload vẫn còn, nhưng object `${website_prefix}/404.html` do Terraform quản lý cũng bị xóa. CNAME validation và CNAME website do Terraform quản lý cũng bị xóa khi destroy; record website chưa được nhận quản lý thì vẫn tồn tại; nếu xóa CloudFront, phải sửa/xóa CNAME website để tránh trỏ vào distribution không còn tồn tại. Khi cần rollback cutover, khôi phục record apex/`www` từ backup Cloudflare và đợi TTL; nếu Terraform đang quản lý record, phải cập nhật hoặc bỏ quản lý có chủ đích để lần apply sau không ghi đè rollback. Trước khi bỏ quản lý Terraform, cần quyết định rõ resource nào giữ lại và sao lưu state.

Lỗi thường gặp:

- ACM chờ: kiểm tra authoritative nameserver Cloudflare, CNAME validation DNS only, tắt flattening cho validation và CAA có cho phép Amazon cấp certificate. Nếu validation timeout, sửa DNS rồi plan/apply lại; không tạo certificate mới chỉ vì chờ DNS.
- CloudFront 403: kiểm tra key trong `website_prefix`, CloudFront origin path, distribution ARN trong policy; nếu object cũ dùng SSE-KMS thì cần quyền KMS tương ứng hoặc upload lại bằng `publish.sh` (SSE-S3).
- Ownership controls báo InvalidBucketAclWithObjectOwnership: kiểm tra các ACL grant hiện có và xử lý quyền bên thứ ba trước khi tắt ACL.
- Trang cũ: kiểm tra invalidation hoàn tất và cache headers.
- `CNAMEAlreadyExists`: domain đang gắn ở CloudFront distribution khác.
- Cloudflare API báo Authentication/403: kiểm tra token còn hiệu lực, quyền DNS Edit đúng zone, Zone ID và IP restriction.
- CNAME validation đã tồn tại: import `cloudflare_dns_record.certificate[...]` theo bước 4.1, không xóa record đang dùng để gia hạn.
- CNAME website đã tồn tại: import `cloudflare_dns_record.website[...]` theo bước 5.1.
- Cloudflare báo record xung đột: kiểm tra A/AAAA/CNAME cũ của đúng tên đang sửa; sao lưu trước khi thay. Không xóa record mail hoặc validation.
- Cloudflare 52x hoặc thấy hai lớp cache: kiểm tra record website có bị bật Proxied thay vì DNS only hay không.

## Tài liệu chính thức

- [Cloudflare: tạo API token](https://developers.cloudflare.com/fundamentals/api/get-started/create-token/)
- [Cloudflare Terraform provider và biến môi trường](https://developers.cloudflare.com/api/terraform/)
- [Cloudflare DNS record resource và import](https://registry.terraform.io/providers/cloudflare/cloudflare/latest/docs/resources/dns_record)

- [CloudFront origin path: prefix S3 không đổi URL](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/DownloadDistValuesOrigin.html#DownloadDistValuesOriginPath)
- [CloudFront OAC và bucket policy](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/private-content-restricting-access-to-s3.html)
- [Certificate CloudFront phải ở us-east-1](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/cnames-and-https-requirements.html)
- [ACM DNS validation và CNAME gia hạn](https://docs.aws.amazon.com/acm/latest/userguide/dns-validation.html)
- [Cloudflare apex CNAME flattening](https://developers.cloudflare.com/dns/cname-flattening/set-up-cname-flattening/)
- [Cloudflare CNAME verification: DNS only và không flatten validation](https://developers.cloudflare.com/dns/manage-dns-records/troubleshooting/cname-domain-verification/)
- [Cache expiration và Minimum TTL](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/Expiration.html)
- [Terraform import](https://developer.hashicorp.com/terraform/language/import)
- [Giá S3](https://aws.amazon.com/s3/pricing/), [CloudFront](https://aws.amazon.com/cloudfront/pricing/)
