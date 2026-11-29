# Triển khai finbert.ngo bằng Terraform

Bộ cấu hình này dùng bucket **đã có** `s3://finbert.ngo/`, tạo CloudFront/OAC, certificate ACM tại `us-east-1`, record xác thực và Alias A/AAAA trong public hosted zone Route 53. Không tạo lại hoặc di chuyển bucket. Nội dung NTQ được upload riêng bằng `publish.sh`.

```text
Người xem → HTTPS finbert.ngo → CloudFront → HTTPS + OAC → S3 finbert.ngo
                              ↑
                        ACM us-east-1
Domain → Route 53 Alias A/AAAA → CloudFront
```

Hành vi sau triển khai:

- `https://finbert.ngo/` phục vụ trang chủ riêng từ `s3://finbert.ngo/index.html`, giữ nguyên URL.
- Nếu thiếu `index.html`, CloudFront hiển thị `404.html` với HTTP 404, giữ nguyên URL. Terraform tự upload và quản lý object `404.html`; kiểm tra nội dung cũ nếu key này đã tồn tại.
- `/interview/ntq` thêm dấu `/`; `/interview/ntq/` lấy object `interview/ntq/index.html`.
- `www.finbert.ngo` chuyển hướng về `finbert.ngo`, giữ path và query string.
- HTTP chuyển sang HTTPS. CloudFront đọc S3 bằng OAC ký request `always`.
- Bucket chặn public access; chỉ distribution này được đọc `interview/ntq/*`.
- HTML/JSON cache trên CDN 60 giây; browser revalidate; upload sẽ invalidation prefix NTQ.
- Có security headers qua managed SecurityHeadersPolicy; policy này không cấu hình CSP riêng.

Đây là website công khai. OAC bảo vệ origin S3, không xác thực người xem. Các tài nguyên ngoài prefix NTQ không được policy này cho CloudFront đọc.

## 1. Điều kiện và kiểm tra hiện trạng

Cần Terraform >= 1.5, AWS CLI v2, AWS credentials của account sở hữu bucket và quyền quản lý S3 bucket configuration/policy, upload object, CloudFront, ACM và Route 53. Dùng AWS profile/SSO hiện có; không đặt access key vào Terraform. Không cấp thêm IAM role cho CloudFront: OAC dùng service principal trong bucket policy.

Chạy từ thư mục này:

```bash
cd /Users/finbertmds/Documents/2company/cv/infra/finbert-ngo
export AWS_PROFILE=YOUR_PROFILE
aws sts get-caller-identity
aws s3api get-bucket-location --bucket finbert.ngo
aws route53 list-hosted-zones-by-name --dns-name finbert.ngo
dig +short NS finbert.ngo
```

Nếu `LocationConstraint` là `null`, bucket ở `us-east-1`; `EU` là `eu-west-1`; giá trị khác chính là region. Ghi đúng region vào `terraform.tfvars`. Không mặc định Tokyo cho bucket đã tồn tại.

Kiểm tra bucket policy, ownership/ACL, encryption, versioning, website configuration hiện tại. **Cấu hình mới thay thế toàn bộ bucket policy**, bật Block Public Access và tắt ACL; nó có thể ảnh hưởng ứng dụng đang dùng bucket. Nếu cần giữ các quyền cũ, ghép các statement hợp lệ vào `data.aws_iam_policy_document.website` trước khi apply. Nếu bucket ACL cấp quyền cho bên khác, cần xử lý ACL đó trước khi bật BucketOwnerEnforced. Object SSE-KMS hiện có không tự đổi mã hóa khi đổi default encryption; script upload NTQ dùng SSE-S3 rõ ràng.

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

## 2. Chuẩn bị DNS

### Domain đã dùng Route 53

Dùng ID của **public hosted zone đang được domain delegate tới**, không phải zone trùng tên nhưng không hoạt động. So sánh nameserver từ `dig` với:

```bash
aws route53 get-hosted-zone --id Z_YOUR_ZONE_ID
aws route53 list-resource-record-sets --hosted-zone-id Z_YOUR_ZONE_ID > backups/dns.json
```

### Domain đang dùng DNS tại nơi mua domain hoặc nhà cung cấp khác

Phương án tự động của bộ này là chuyển DNS về Route 53. Nếu chưa có public zone, tạo một lần:

```bash
aws route53 create-hosted-zone \
  --name finbert.ngo \
  --caller-reference "finbert-ngo-$(date +%s)"
```

Ghi lại `HostedZone.Id` (phần `Z...`) và bốn `DelegationSet.NameServers`. Sao chép record hiện có như MX, TXT/SPF/DKIM/DMARC, subdomain và record dịch vụ vào zone mới **trước khi đổi nameserver**. Nếu domain đang có DNSSEC, xử lý DS tại registrar tương ứng với DNSSEC của zone mới để tránh lỗi phân giải.

Tại nơi mua domain, đổi nameserver thành bốn giá trị Route 53 trả về. Nếu registrar là Route 53 Domains, có thể dùng `aws route53domains update-domain-nameservers` thay cho thao tác trên giao diện. Chỉ tạo hosted zone không tự thay nameserver ở registrar.

Đợi `dig +short NS finbert.ngo` trả về nameserver mới rồi triển khai. Nếu DNS chưa delegate, Terraform vẫn ghi record vào zone nhưng ACM validation có thể chờ tới timeout.

Nếu muốn giữ DNS ngoài Route 53, không apply nguyên bộ này: cần đổi phần record thành API/provider của nhà cung cấp đó, tạo ACM validation CNAME và apex ALIAS/ANAME/CNAME flattening trỏ CloudFront. Không đặt CNAME thông thường tại apex `finbert.ngo`.

## 3. Khởi tạo Terraform và nhận quản lý cấu hình cũ

```bash
cp terraform.tfvars.example terraform.tfvars
```

Sửa `bucket_region` và `hosted_zone_id` trong `terraform.tfvars`, sau đó:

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

Nếu record domain A/AAAA hoặc www đã tồn tại, nhận quản lý bằng import thay vì ghi đè ngầm. Ví dụ cho A tại apex:

```bash
terraform import 'aws_route53_record.website["apex_a"]' Z_YOUR_ZONE_ID_finbert.ngo_A
```

Tương tự dùng key `apex_aaaa`, `www_a`, `www_aaaa` và ID dạng `ZONEID_www.finbert.ngo_A`. Nếu `www` hiện là CNAME, cần xử lý chuyển từ CNAME sang Alias A/AAAA trước khi tạo record mới. Record ACM trùng sẵn cũng cần import hoặc tái sử dụng có chủ đích. Nếu domain đã gắn vào CloudFront distribution khác, phải giải phóng/chuyển alias trước; bộ này tạo distribution mới.

Không để hai Terraform state cùng quản lý các resource này. Commit `.terraform.lock.hcl` sau init; giữ state và tfvars trong nơi an toàn. Bộ này dùng local state để bắt đầu; khi làm việc nhóm nên chuyển sang backend S3 private riêng có state locking, không đặt state vào prefix website.

## 4. Xem và triển khai thay đổi

```bash
terraform plan -out=deploy.tfplan
terraform show deploy.tfplan
terraform apply deploy.tfplan
```

Kiểm tra plan trước apply, đặc biệt phần thay bucket policy và record DNS đang hoạt động. Terraform sẽ tạo certificate, ghi CNAME xác thực, chờ ACM, tạo CloudFront/OAC/function, cập nhật bucket policy rồi trỏ DNS. Không có bước tự động upload tài liệu khác trong workspace.

Không cần bật S3 Static website hosting. Nếu bucket đã bật tính năng đó, CloudFront vẫn dùng REST endpoint; có thể tắt sau khi kiểm tra không còn phụ thuộc endpoint cũ:

```bash
aws s3api delete-bucket-website --bucket finbert.ngo
```

Lệnh trên nằm ngoài Terraform; backup cấu hình website trước nếu cần khôi phục. Bucket vẫn private nhờ Block Public Access.

## 5. Upload NTQ và kiểm tra

```bash
bash publish.sh
terraform output
```

Script chỉ upload hai file `interview/ntq/cards.json` và `interview/ntq/index.html`, đặt Content-Type/cache/SSE-S3 rồi chờ invalidation hoàn tất. Nó không dùng `--delete`. Region/bucket/distribution được đọc từ Terraform outputs. Khi cập nhật nội dung, chạy lại script; chỉ apply Terraform khi thay hạ tầng.

```bash
curl -I https://finbert.ngo/
curl -I https://finbert.ngo/interview/ntq
curl -I https://finbert.ngo/interview/ntq/
curl -I https://finbert.ngo/interview/ntq/cards.json
curl -I https://www.finbert.ngo/interview/ntq/
curl -I http://finbert.ngo/interview/ntq/
```

Kỳ vọng: root trả 200 sau khi upload trang chủ; URL thư mục thiếu slash trả 301; HTML/JSON trả 200; www về apex; HTTP sang HTTPS. Mở trang trong trình duyệt để kiểm tra thẻ tải được. `fetch("cards.json")` cần slash canonical để không gọi nhầm `/interview/cards.json`.

## 6. Mở rộng, giám sát và khôi phục

Trang chủ riêng dùng object `index.html` tại root bucket; routing và quyền đọc mặc định đã hỗ trợ. Chuẩn bị nội dung trang chủ rồi upload file đó vào `s3://finbert.ngo/index.html` với Content-Type `text/html; charset=utf-8` và Cache-Control như HTML của NTQ. Script `publish.sh` chỉ upload NTQ, không tạo hay upload trang chủ. Nếu chưa có object trang chủ, root hiển thị trang lỗi `404.html` với HTTP 404, không chuyển hướng.

Terraform tự upload `404.html` từ thư mục cấu hình và luôn cho phép distribution đọc key này, kể cả khi bạn tùy chỉnh `public_object_patterns`. Có thể sửa nội dung file rồi apply. Custom error response áp dụng cho toàn distribution: cả lỗi 403/404 từ origin đều hiển thị trang lỗi và trả HTTP 404. S3 private có thể trả 403 khi thiếu object vì CloudFront không có quyền ListBucket; cấu hình không cấp thêm quyền liệt kê bucket. Khi chẩn đoán lỗi quyền, lưu ý lỗi đó cũng có thể hiển thị thành 404.

Sau khi apply thay đổi trang lỗi, invalidate `/`, `/index.html` và `/404.html` để cập nhật cache hiện có. Kiểm tra khi chưa upload trang chủ bằng `curl -i https://finbert.ngo/`: kỳ vọng HTTP 404 và nội dung trang lỗi; khi có trang chủ, kỳ vọng HTTP 200. Không xóa trang chủ đang hoạt động chỉ để thử lỗi.

Nếu đã tạo `terraform.tfvars` từ bản cũ, sửa `public_object_patterns = ["index.html", "interview/ntq/*"]` trong file đó; thay default không ghi đè biến đã khai báo. Chạy plan/apply để cập nhật function và bucket policy, rồi invalidation các path `/` và `/index.html`. Nếu trình duyệt đã lưu redirect 301 cũ, kiểm tra bằng cửa sổ riêng tư hoặc xóa cache trình duyệt.

Mỗi mục mới thêm pattern riêng, ví dụ `assets/*` hoặc `projects/*`; trang chủ có CSS/JS/ảnh riêng cũng cần quyền đọc đúng các key/prefix đó. Không mặc định mở toàn bộ bucket nếu bucket có tài liệu cá nhân. Không đổi mọi lỗi 403/404 thành HTTP 200: JSON thiếu phải trả lỗi để dễ phát hiện.

Khuyến nghị bật CloudFront access logs và S3 server access logs vào bucket private riêng, có SSE-S3 và lifecycle; CloudTrail data events giới hạn thao tác ghi/xóa trên prefix website; theo dõi CloudWatch 4xx/5xx và đặt alarm theo traffic thực tế. Bộ Terraform hiện tại chưa tạo log destination, trail hoặc alarm để tránh can thiệp hệ thống giám sát hiện có. Khi dùng CloudTrail, mã hóa trail bằng KMS và giới hạn quyền đọc log. Có thể thêm WAF rate limiting khi cần kiểm soát request.

Chi phí gồm S3 storage/request, CloudFront theo gói hoặc usage được chọn trong account, Route 53 hosted zone/query và phí domain; logs, CloudTrail data events, WAF/alarms và invalidation có thể phát sinh thêm. Versioning giữ bản cũ làm tăng storage; bộ này không tự xóa version cũ. Đánh giá lifecycle trước khi bật tự xóa; không áp lifecycle toàn bucket một cách mặc định.

Nếu upload sai, dùng S3 Versioning để chọn phiên bản cũ cho đúng hai key rồi chạy invalidation. Nếu đổi hạ tầng sai, sửa Terraform về cấu hình mong muốn, plan/apply lại. Không dùng `terraform destroy` làm rollback: nó xóa DNS/CloudFront và các cấu hình con của bucket được quản lý, dù bucket và object vẫn còn. Trước khi bỏ quản lý Terraform, cần quyết định rõ resource nào giữ lại và sao lưu state.

Lỗi thường gặp:

- ACM chờ: kiểm tra authoritative nameserver, CNAME validation và CAA có cho phép Amazon cấp certificate.
- CloudFront 403: kiểm tra key, `public_object_patterns`, distribution ARN trong policy; nếu object cũ dùng SSE-KMS thì cần quyền KMS tương ứng hoặc upload lại NTQ bằng script SSE-S3.
- Ownership controls báo InvalidBucketAclWithObjectOwnership: kiểm tra các ACL grant hiện có và xử lý quyền bên thứ ba trước khi tắt ACL.
- Trang cũ: kiểm tra invalidation hoàn tất và cache headers.
- `CNAMEAlreadyExists`: domain đang gắn ở CloudFront distribution khác.
- Terraform báo record exists: import record đã có, xem lại plan, không bật overwrite toàn cục.

## Tài liệu chính thức

- [CloudFront OAC và bucket policy](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/private-content-restricting-access-to-s3.html)
- [Certificate CloudFront phải ở us-east-1](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/cnames-and-https-requirements.html)
- [Route 53 Alias tới CloudFront](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/routing-to-cloudfront-distribution.html)
- [Cache expiration và Minimum TTL](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/Expiration.html)
- [Terraform import](https://developer.hashicorp.com/terraform/language/import)
- [Giá S3](https://aws.amazon.com/s3/pricing/), [CloudFront](https://aws.amazon.com/cloudfront/pricing/), [Route 53](https://aws.amazon.com/route53/pricing/)
