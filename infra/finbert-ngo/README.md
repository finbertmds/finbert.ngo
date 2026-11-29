# Triển khai finbert.ngo bằng Terraform

Bộ cấu hình này dùng bucket **đã có** `s3://finbert.ngo/`, tạo CloudFront/OAC và certificate ACM tại `us-east-1`. Domain và DNS giữ tại **Cloudflare**; bạn thêm CNAME xác thực ACM và CNAME website bằng tay trên Cloudflare Dashboard. Terraform không quản lý DNS, không cần Route 53 hoặc Cloudflare API token. Không tạo lại hoặc di chuyển bucket. Nội dung site (trang chủ Astro và các app trong `public/`) được build rồi upload bằng `publish.sh`.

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

Chưa đổi record website ở bước này. Chỉ thêm CNAME validation ở bước 4; chuyển traffic sau khi CloudFront và nội dung đã kiểm tra xong ở bước 5.

## 3. Khởi tạo Terraform và nhận quản lý cấu hình cũ

```bash
cp terraform.tfvars.example terraform.tfvars
```

Trang lỗi `404.html` được build từ site Astro ở root repo; build trước mỗi lần plan/apply:

```bash
(cd ../.. && npm install && npm run build)
```

Sửa `bucket_region` theo bucket thực tế; kiểm tra `bucket_name`, `domain_name` và `website_prefix` trong `terraform.tfvars`. Xóa `hosted_zone_id` nếu dùng file từ phiên bản cũ, sau đó:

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

## 4. Tạo certificate, xác thực Cloudflare, triển khai AWS

### 4.1. Bootstrap certificate để lấy CNAME

Lần đầu, tạo riêng certificate trước để có giá trị DNS cần nhập bằng tay:

```bash
terraform plan -target=aws_acm_certificate.website -out=certificate.tfplan
terraform show certificate.tfplan
terraform apply certificate.tfplan
terraform output acm_validation_records
```

Đây là bước bootstrap có chủ đích; Terraform có thể cảnh báo targeted apply chưa cập nhật toàn bộ hạ tầng. Không dùng `-target` cho các lần triển khai thông thường. Bước này không chờ DNS và không thay cấu hình bucket. Nếu certificate đã tồn tại trong state, chỉ cần đọc output; nếu output chưa có, lấy record trong ACM Console tại **us-east-1**.

### 4.2. Thêm CNAME xác thực trên Cloudflare (thủ công)

Vào **DNS → Records → Add record**, thêm **mọi record** từ output `acm_validation_records` (cho apex và `www`):

| Trường Cloudflare | Giá trị |
| --- | --- |
| Type | `CNAME` |
| Name | `name` từ output, ví dụ `_token.finbert.ngo.` |
| Target / Content | `content` từ output, ví dụ `_value.acm-validations.aws.` |
| Proxy status | **DNS only** (mây xám) |
| TTL | Auto |

Cloudflare có thể hiển thị Name rút gọn thành `_token`; kiểm tra FQDN sau lưu không bị lặp `.finbert.ngo`. Không bỏ dấu `_`. Không bật flattening cho CNAME validation và không chọn **Flatten all CNAMEs** trong DNS settings; chỉ dùng flattening mặc định cho apex. Nếu output có record trùng tên và target thì chỉ cần tạo một record. Giữ các CNAME này sau deploy để ACM tự gia hạn.

Kiểm tra từng record và trạng thái certificate:

```bash
# Thay tên bằng name thật từ output; kết quả phải là target ACM.
dig +short CNAME _TOKEN.finbert.ngo
aws acm describe-certificate \
  --region us-east-1 \
  --certificate-arn "$(terraform output -raw acm_certificate_arn)" \
  --query 'Certificate.{Status:Status,Validation:DomainValidationOptions}'
```

Chờ ACM trả `ISSUED`. Nếu đang `PENDING_VALIDATION`, kiểm tra CNAME, proxy/flattening, authoritative DNS và CAA trước khi tiếp tục. Nếu zone có CAA giới hạn CA, tham khảo tài liệu ACM để cho phép Amazon cấp certificate.

### 4.3. Plan/apply đầy đủ

```bash
terraform plan -out=deploy.tfplan
terraform show deploy.tfplan
terraform apply deploy.tfplan
terraform output cloudflare_website_records
```

Kiểm tra plan trước apply, đặc biệt phần thay bucket policy. Terraform chờ ACM được xác thực, tạo CloudFront/OAC/function, cập nhật bucket policy và upload `404.html`. Nó không sửa DNS Cloudflare; nội dung còn lại được upload ở bước 5. Sau apply hãy đợi distribution `Deployed` (Terraform đã cấu hình chờ deployment).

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

Sau khi kiểm tra, tại Cloudflare **DNS → Records**, sửa/thêm hai record từ `terraform output cloudflare_website_records`:

| Type | Name | Target | Proxy status | TTL |
| --- | --- | --- | --- | --- |
| CNAME | `@` | hostname `d….cloudfront.net` từ output | **DNS only** | Auto |
| CNAME | `www` | cùng hostname CloudFront | **DNS only** | Auto |

Target chỉ là hostname, không có `https://` hoặc path. Thay các A/AAAA/CNAME cũ của **đúng hai tên website này** để tránh xung đột; không sửa MX/TXT hay CNAME validation. Không điền IP cố định của CloudFront. Cloudflare tự flatten CNAME apex thành câu trả lời A/AAAA; không cần tạo Alias Route 53 hoặc record AAAA riêng. `www` chuyển hướng bằng CloudFront Function đã có; không cần tạo redirect rule trên Cloudflare.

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

Nếu upload sai, dùng S3 Versioning để chọn phiên bản cũ cho đúng các key bị ảnh hưởng rồi chạy invalidation. Nếu đổi hạ tầng sai, sửa Terraform về cấu hình mong muốn, plan/apply lại. Không dùng `terraform destroy` làm rollback: nó xóa CloudFront/certificate và các cấu hình con của bucket được quản lý, bucket và nội dung do publish.sh upload vẫn còn, nhưng object `${website_prefix}/404.html` do Terraform quản lý cũng bị xóa. DNS Cloudflare được quản lý thủ công nên vẫn tồn tại; nếu xóa CloudFront, phải sửa/xóa CNAME website để tránh trỏ vào distribution không còn tồn tại. Khi cần rollback cutover, khôi phục record apex/`www` từ backup Cloudflare và đợi TTL. Trước khi bỏ quản lý Terraform, cần quyết định rõ resource nào giữ lại và sao lưu state.

Lỗi thường gặp:

- ACM chờ: kiểm tra authoritative nameserver Cloudflare, CNAME validation DNS only, tắt flattening cho validation và CAA có cho phép Amazon cấp certificate. Nếu validation timeout, sửa DNS rồi plan/apply lại; không tạo certificate mới chỉ vì chờ DNS.
- CloudFront 403: kiểm tra key trong `website_prefix`, CloudFront origin path, distribution ARN trong policy; nếu object cũ dùng SSE-KMS thì cần quyền KMS tương ứng hoặc upload lại bằng `publish.sh` (SSE-S3).
- Ownership controls báo InvalidBucketAclWithObjectOwnership: kiểm tra các ACL grant hiện có và xử lý quyền bên thứ ba trước khi tắt ACL.
- Trang cũ: kiểm tra invalidation hoàn tất và cache headers.
- `CNAMEAlreadyExists`: domain đang gắn ở CloudFront distribution khác.
- Cloudflare báo record xung đột: kiểm tra A/AAAA/CNAME cũ của đúng tên đang sửa; sao lưu trước khi thay. Không xóa record mail hoặc validation.
- Cloudflare 52x hoặc thấy hai lớp cache: kiểm tra record website có bị bật Proxied thay vì DNS only hay không.

## Tài liệu chính thức

- [CloudFront origin path: prefix S3 không đổi URL](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/DownloadDistValuesOrigin.html#DownloadDistValuesOriginPath)
- [CloudFront OAC và bucket policy](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/private-content-restricting-access-to-s3.html)
- [Certificate CloudFront phải ở us-east-1](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/cnames-and-https-requirements.html)
- [ACM DNS validation và CNAME gia hạn](https://docs.aws.amazon.com/acm/latest/userguide/dns-validation.html)
- [Cloudflare apex CNAME flattening](https://developers.cloudflare.com/dns/cname-flattening/set-up-cname-flattening/)
- [Cloudflare CNAME verification: DNS only và không flatten validation](https://developers.cloudflare.com/dns/manage-dns-records/troubleshooting/cname-domain-verification/)
- [Cache expiration và Minimum TTL](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/Expiration.html)
- [Terraform import](https://developer.hashicorp.com/terraform/language/import)
- [Giá S3](https://aws.amazon.com/s3/pricing/), [CloudFront](https://aws.amazon.com/cloudfront/pricing/)
