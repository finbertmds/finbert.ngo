# finbert.ngo

Portfolio cá nhân của Finbert Ngo: một trang Bento Grid dẫn tới bộ sưu tập ứng dụng, DevDocs, blog và GitHub. Dựng bằng [Astro](https://astro.build) + TypeScript, xuất ra file tĩnh trong `dist/`.

- Hero có tên, mascot cá voi xanh, nút tới bộ sưu tập ứng dụng và GitHub.
- Light/Dark/Auto: mặc định theo hệ điều hành, lựa chọn Light/Dark được lưu và áp dụng trước khi vẽ trang.
- Một cột trên điện thoại (từ 320 px), 6 cột trên tablet, 12 cột trên desktop.
- Card có hover nhẹ, focus bàn phím rõ, tắt chuyển động khi bật `prefers-reduced-motion`.

## Chạy

Cần Node.js ≥ 22.23.4.

```bash
npm install
```

```bash
npm run dev
```

```bash
npm run build
```

`npm run build` chạy `astro check` (kiểm tra kiểu cho file cấu hình) rồi build ra `dist/`. Xem bản build bằng bất kỳ static server nào, ví dụ:

```bash
python3 -m http.server 4322 --directory dist
```

`npm run preview` cũng dùng được; Astro 7 có thể chạy nó ở chế độ nền khi không có terminal tương tác, khi đó dừng bằng `npx astro preview stop`.

## Cấu trúc

```text
src/
  config/portfolio.ts    ← nội dung: profile, mascot, links, menu, cards
  config/types.ts        ← kiểu dữ liệu và danh sách kích thước ô
  lib/portfolio.ts       ← đọc cấu hình, kiểm tra ID/URL/kích thước, báo lỗi khi build
  styles/theme.css       ← design tokens (màu, chữ, khoảng cách, bo góc, chuyển động)
  styles/base.css        ← reset, lưới bento, bề mặt card
  components/            ← SiteHeader, ThemeSwitch, BentoGrid, Icon
  components/cards/      ← HeroCard, LinkCard, ListCard, PrivateCard
  lib/private-links.ts   ← (chỉ chạy lúc build) mã hóa link private
  private-links/         ← lõi mã hóa, runtime trình duyệt, popup, integration Astro
  layouts/BaseLayout.astro
  pages/index.astro
  pages/404.astro        ← trang lỗi 404, build thành một file dist/404.html
  assets/404/            ← ảnh và favicon của trang 404 (được nhúng vào HTML khi build)
public/
  assets/mascot/whale.webp
  interview/ntq/         ← app NTQ flashcards (index.html + cards.json), phục vụ tại /interview/ntq/
  favicon.png, apple-touch-icon.png, og.jpg
```

## Customizing

Mọi thay đổi nội dung thường ngày nằm trong [`src/config/portfolio.ts`](src/config/portfolio.ts). Mỗi URL chỉ khai báo một lần trong `links`; `menu`, `cards` và các nút trong Hero tham chiếu link bằng ID (`apps`, `devdocs`, `blog`, `github`). Sau khi sửa, chạy `npm run build`.

Nếu gõ sai ID, khai báo trùng URL hay dùng kích thước không tồn tại, build dừng lại và chỉ ra chỗ sai, ví dụ:

```text
[portfolio config] cards[3].link points to unknown link "blgo". Known links: apps, devdocs, blog, github.
```

### Đổi URL Blog

Chỉ sửa `href` của link `blog`. Mục “Blog” trên menu và ô Blog tự dùng URL mới.

```ts
export const links = {
  // ...
  blog: {
    label: 'Blog',
    href: 'https://blog.example.com/', // URL mới
    description:
      'Personal writing in Vietnamese: weekly journals, current events and learning Japanese.',
  },
  // ...
} satisfies Record<string, LinkDef>;
```

### Bật ô GitHub

GitHub luôn có nút trong Hero. Ô GitHub riêng đã có sẵn ở cuối mảng `cards` nhưng đang tắt; đổi `enabled` thành `true`:

```ts
  {
    type: 'link',
    enabled: true, // false → true
    size: 'full',
    link: 'github',
  },
```

Với `size: 'full'`, ô GitHub nằm hết một hàng dưới DevDocs và Blog. Muốn bốn ô App Collection, DevDocs, Blog, GitHub thành lưới 2 × 2 thì đặt `size: 'md'` cho cả bốn.

### Thay mascot

1. Đặt ảnh mới (nên là PNG/WebP nền trong suốt, rộng khoảng 800 px) vào `public/assets/mascot/`. Có thể chuyển PNG sang WebP bằng:

   ```bash
   cwebp -q 82 -alpha_q 90 my-mascot.png -o public/assets/mascot/my-mascot.webp
   ```

2. Cập nhật `mascot`, dùng đúng kích thước thật của file để trang không bị nhảy bố cục:

   ```ts
   export const mascot: MascotConfig = {
     enabled: true,
     src: '/assets/mascot/my-mascot.webp',
     alt: 'Mô tả ngắn về mascot',
     width: 800,
     height: 640,
   };
   ```

Đặt `enabled: false` để bỏ mascot. Hero chuyển sang một cột và vẫn đủ tên, giới thiệu và các nút. Nếu `src` trỏ tới file không có trong `public/`, build in cảnh báo và hiển thị Hero không có ảnh; nếu ảnh lỗi khi tải trên trình duyệt, ảnh tự được gỡ khỏi Hero.

### Ẩn ô, đổi thứ tự, đổi kích thước

- **Ẩn**: đặt `enabled: false` cho ô đó. Cấu hình vẫn giữ nguyên để bật lại sau.
- **Đổi thứ tự**: di chuyển phần tử trong mảng `cards`. Thứ tự trong mảng là thứ tự hiển thị.
- **Kích thước**: đổi `size`.

| `size` | Desktop (12 cột) | Tablet (6 cột) | Điện thoại |
| ------ | ---------------- | -------------- | ---------- |
| `sm`   | 4 cột            | 3 cột          | 1 cột      |
| `md`   | 6 cột            | 3 cột          | 1 cột      |
| `lg`   | 8 cột            | 6 cột          | 1 cột      |
| `tall` | 6 cột × 2 hàng   | 3 cột × 2 hàng | 1 cột      |
| `full` | 12 cột           | 6 cột          | 1 cột      |

Các ô xếp từ trái sang phải; tổng số cột trên mỗi hàng nên bằng 12 để không để trống. Ví dụ mặc định: Hero `full`, App Collection `tall`, DevDocs và Blog `md` xếp chồng bên phải.

Ô `link` có thêm các tuỳ chọn: `title` và `description` (ghi đè giá trị trong `links`), `highlights` (danh sách ngắn, ví dụ các app) và `featured` (nền nhấn, tiêu đề lớn hơn).

Có ba kiểu ô: `hero` (tên, mascot, nút), `link` (một link lớn) và `list` (nhiều link trong một ô, mỗi dòng một link; với `size: 'lg'`/`'full'` các dòng chia hai cột trên màn hình rộng).

### Thêm link vào ô “More”

Ô `type: 'list'` tên “More” gom các link phụ. Thêm link = khai báo trong `links` rồi thêm ID vào mảng `links` của ô:

```ts
export const links = {
  // ...
  // Link ra ngoài: URL tuyệt đối
  resume: {
    label: 'Resume',
    href: 'https://example.com/resume.pdf',
    description: 'One-page CV.',
  },
  // Link trong project: đường dẫn bắt đầu bằng "/"
  ntq: {
    label: 'NTQ面接フラッシュカード',
    href: '/interview/ntq/',
    description: 'Interview flashcards in Japanese, with Vietnamese notes.',
  },
} satisfies Record<string, LinkDef>;

// trong cards:
{ type: 'list', enabled: true, size: 'full', title: 'More', links: ['examtopics', 'resume'] },
// (NTQ là link private nên nằm trong ô Private, không đặt vào `links` của ô list; xem "Link private".)
```

Link ngoài có icon ↗, link trong site có icon →. Muốn link cũng xuất hiện trên menu thì thêm ID vào `menu`.

**Thêm một trang/app nằm trong project** (giống NTQ):

1. Đặt app tĩnh vào `public/<đường-dẫn>/` (có `index.html`); Astro copy nguyên vào `dist/<đường-dẫn>/`. Nếu là trang viết bằng Astro thì tạo `src/pages/<đường-dẫn>/index.astro`.
2. Khai `href: '/<đường-dẫn>/'`. Đường dẫn tới thư mục **phải kết thúc bằng `/`**, nếu không các file tương đối (như `fetch("cards.json")`) sẽ tải nhầm chỗ; build báo lỗi nếu thiếu. Nếu không tìm thấy file tương ứng trong `public/` hoặc `src/pages/`, build chỉ cảnh báo (trường hợp đường dẫn được deploy theo cách khác).
3. Thêm `"<đường-dẫn>/*"` vào `public_object_patterns` của Terraform (xem phần triển khai), apply, rồi publish.

Trên production, `/interview/ntq` (thiếu `/`) được CloudFront tự chuyển sang `/interview/ntq/`.

### Link private (cần mã truy cập)

Link có `private: true` không hiện trong menu hay các ô khác mà gom vào ô **Private** (`type: 'private'` trong `cards`). Ô này chỉ có nút “Show private links”; bấm nút → popup nhập mã → mã đúng thì danh sách link private (nhãn, mô tả, URL) mới hiện ra. Nhập đúng một lần là đủ cho cả tab: tải lại trang hay mở trang private khác cùng tab không hỏi lại; tab mới phải nhập lại. Nút “Hide private links” quên phiên của tab.

```ts
ntq: {
  label: 'NTQ面接フラッシュカード',
  href: '/interview/ntq/',
  private: true, // chỉ hiện trong ô Private, sau khi nhập mã
},
```

Trang private nằm trong `public/` (như `/interview/ntq/`) cũng tự hiện popup khi mở trực tiếp; nội dung bị ẩn và app chưa chạy cho tới khi nhập đúng mã. App như vậy phải chờ `window.PrivateLinks.pageReady` trước khi khởi động (xem cuối `public/interview/ntq/index.html`). Có thể thêm `<meta name="private-links-lang" content="vi">` để popup dùng tiếng Việt.

Build báo lỗi nếu link private được dùng trong `menu`, ô `hero`/`link`/`list`, nếu không có ô `private`, hoặc nếu thiếu mã.

#### Cấu hình mã khi build

Mã **không** nằm trong source. Build đọc biến môi trường `PRIVATE_LINK_CODE` (không có tiền tố `PUBLIC_`, nên không bao giờ được nhúng vào JavaScript phía trình duyệt):

- **Máy local**: copy `.env.example` thành `.env.local` (đã nằm trong `.gitignore`) rồi điền `PRIVATE_LINK_CODE=…`. `npm run dev` và `npm run build` tự đọc file này. Hoặc truyền trực tiếp: `PRIVATE_LINK_CODE=… npm run build`.
- **GitHub Actions**: thêm repository secret `PRIVATE_LINK_CODE` (Settings → Secrets and variables → Actions). Workflow `publish.yml` dừng ngay nếu thiếu secret này.

Log build chỉ in số link đã mã hóa, không in mã, khóa hay URL.

Tùy chọn:

- `PRIVATE_LINK_ITERATIONS`: số vòng PBKDF2 (mặc định 600000, cho phép 100000–5000000).
- `PRIVATE_LINKS_FILE`: file JSON chứa URL private **không commit** (mặc định `private-links.local.json` ở gốc project, đã ignore). Dùng khi repo công khai mà URL cần giấu: để `href: ''` trong config và đặt URL thật trong file này; hoặc khai báo hẳn link mới:

  ```json
  {
    "hrefs": { "someLink": "https://secret.example.com/" },
    "links": { "extra": { "label": "Extra", "href": "https://other.example.com/", "private": true, "newTab": true } }
  }
  ```

  Trên CI có thể tạo file này từ một secret trước bước build.

#### Đổi mã

1. Đặt giá trị mới cho `PRIVATE_LINK_CODE` (`.env.local` và/hoặc GitHub secret).
2. Build và publish lại. Mỗi lần build tạo salt/IV mới nên mọi phiên đã mở khóa trước đó tự hết hiệu lực; mã cũ không mở được bản mới.
3. `publish.sh` không xóa object cũ trên S3 và CloudFront có cache ngắn, nên bản build cũ (dữ liệu mã hóa bằng mã cũ) có thể còn truy cập được một thời gian qua cache/URL cũ.

#### Cách hoạt động và giới hạn

- Lúc build: `PBKDF2-SHA256(mã, salt ngẫu nhiên, 600000 vòng)` → HKDF tách thành hai giá trị với mục đích riêng: *giá trị kiểm tra* (được publish để báo sai mã) và *khóa AES-256-GCM* (không bao giờ publish). Bảng link private được mã hóa AES-GCM với IV ngẫu nhiên. Trang chỉ chứa ciphertext và tham số công khai; nút chỉ mang ID link.
- Trình duyệt dẫn xuất lại khóa từ mã người dùng nhập; chỉ khi giải mã thành công mới hiện/mở link. Dữ liệu bị sửa → báo lỗi, giữ trạng thái khóa. Sau khi mở khóa, bảng link đã giải mã được lưu trong `sessionStorage` của tab (không lưu mã).
- **Đây không phải bảo mật tuyệt đối.** Mã 4 chữ số có thể bị dò offline từ dữ liệu công khai trong trang (PBKDF2 chỉ làm chậm). Người đã có mã có thể xem và chia sẻ URL. Nội dung trang private trong `public/` (ví dụ `/interview/ntq/` và `cards.json`) vẫn là file công khai: ai biết hoặc đoán được đường dẫn đều tải trực tiếp được. Cơ chế này chỉ ẩn link khỏi giao diện, không thay thế xác thực phía máy chủ.

#### Kiểm tra

```bash
npm run test:private-links
```

Test nhỏ cho mã hóa: đúng/sai/rỗng mã, dữ liệu bị sửa, salt/IV mới mỗi lần build, giá trị kiểm tra không phải khóa.

### Menu và nút Hero

```ts
export const menu: LinkId[] = ['apps', 'devdocs', 'blog', 'github'];
```

Menu dùng `shortLabel` của link (nếu không có thì dùng `label`). Nút trong Hero nằm ở ô `type: 'hero'`: `cta` là nút chính, `secondary` là nút phụ, mỗi nút gồm `link` (ID) và `label`.

### Màu sắc và theme

Tất cả token nằm trong [`src/styles/theme.css`](src/styles/theme.css). Mỗi màu khai báo một lần bằng `light-dark(<light>, <dark>)`. Lựa chọn theme lưu trong `localStorage` với khóa `theme` (`light` hoặc `dark`); chọn “Auto” sẽ xóa khóa này và trang theo lại hệ điều hành.

### Trang 404

Trang lỗi nằm ở [`src/pages/404.astro`](src/pages/404.astro), ảnh và favicon ở `src/assets/404/`. Khi build, CSS được giữ inline và ảnh được nhúng dạng data URL, nên `dist/404.html` là một file tự chứa: CloudFront hiển thị nó cho mọi đường dẫn không tồn tại mà không cần tải thêm file nào. Nút “Take me home” và logo dẫn về `/`, tức trang chủ của chính site đang chạy (local hay production).

Terraform publish trang này lên S3 từ `dist/404.html` (xem phần triển khai bên dưới).

## Triển khai lên finbert.ngo

Push vào `main` sẽ chạy [GitHub Actions](.github/workflows/publish.yml), build và publish qua AWS profile `finbert-ngo-deploy`. Cần thêm GitHub Secrets cho credentials theo [hướng dẫn thiết lập](infra/finbert-ngo/README.md#github-actions-tự-publish-khi-push-vào-main).

`dist/` gồm `index.html`, `404.html`, thư mục `assets/` (CSS, font, mascot), `interview/ntq/` và `favicon.png`, `apple-touch-icon.png`, `og.jpg`. Hạ tầng nằm trong [`infra/finbert-ngo`](infra/finbert-ngo/README.md):

- `404.html` do Terraform publish (`aws_s3_object.error_page` đọc `dist/404.html`), nên chạy `npm run build` trước `terraform plan/apply`.
- Phần còn lại do `infra/finbert-ngo/publish.sh` publish: script tự build, `aws s3 sync` `dist/` lên bucket (trừ `404.html`, không xóa gì), rồi invalidation CloudFront.
- CloudFront đọc nội dung trong prefix `website/*` của bucket; app mới trong `public/` được build và upload bằng cùng workflow, không cần thêm pattern hay chạy Terraform apply.
