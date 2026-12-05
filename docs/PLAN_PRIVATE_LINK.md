# Kế hoạch: mã truy cập cho link private

Tài liệu bàn giao cho Claude Code, ngày 2026-12-05. Chỉ triển khai chức năng khi nhận prompt triển khai; việc tạo tài liệu này chưa thay đổi ứng dụng.

## Mục tiêu và quyết định

- Khai báo `private: true` trong `src/config/portfolio.ts`. NTQ (`/interview/ntq/`) là link private đầu tiên; các link khác giữ trạng thái public hiện tại.
- Áp dụng cơ chế cho cả link nội bộ và link ngoài website.
- **Mã mặc định dùng chung: `xxxx`.** Người dùng yêu cầu lưu mã trong kế hoạch để triển khai.
- `list-card__link` dùng `<button type="button">` thay thẻ `<a>`, cho cả mục public và private. Bấm button mới xử lý điều hướng; mục private yêu cầu mã nếu chưa có phiên.
- Website tiếp tục là Astro static. URL private được mã hóa trong bước build, nhập đúng mã mới giải mã trong trình duyệt.
- Nhập đúng một lần ghi nhớ trong cùng tab bằng `sessionStorage`; tải lại và chuyển giữa các trang private cùng origin không hỏi lại. Đóng tab kết thúc phiên thông thường của trình duyệt.
- Khi mở trực tiếp `/interview/ntq`, `/interview/ntq/` hoặc đường dẫn index tương đương, NTQ tự hiện popup nếu chưa có phiên. Không để nội dung lóe lên trước popup.

## Giới hạn đã nêu trong quá trình lập kế hoạch

`xxxx` là mã 4 chữ số và có thể bị đoán offline từ dữ liệu mã hóa hoặc giá trị kiểm tra công khai. PBKDF2 chỉ làm chậm quá trình đoán. Không tuyên bố rằng thiết kế này bảo đảm tuyệt đối người dùng DevTools không lấy được URL trước khi nhập mã trên giao diện.

Sau khi giải mã, người xem có thể biết và chia sẻ URL. Đường dẫn đã công khai hoặc có thể đoán như `/interview/ntq/` vẫn có thể được tìm thấy độc lập. Nội dung NTQ và `cards.json` vẫn là tài nguyên public; phạm vi này không bao gồm bảo mật nội dung, backend, xác thực máy chủ hay giới hạn thử mã phía máy chủ.

Tài liệu này chứa mã gốc theo yêu cầu. Không publish PLAN.md hoặc tài liệu prompt ra website. Nếu repository công khai, việc đưa tài liệu này vào repository cũng công khai mã; không tự commit/push các tài liệu.

## Hiện trạng cần kiểm tra lại khi triển khai

- `astro.config.mjs`: `output: 'static'`.
- `src/config/types.ts`: `LinkDef` hiện chưa có cờ private.
- `src/lib/portfolio.ts`: resolver cung cấp `href` và `display` dạng rõ.
- `src/components/cards/ListCard.astro`: hiện render `href={link.href}` và `{link.display}`.
- Kiểm tra cả `LinkCard.astro`, `HeroCard.astro`, `SiteHeader.astro` và các nơi khác dùng resolver để không rò URL private ngoài list-card.
- `public/interview/ntq/index.html` được copy nguyên vào dist, không đi qua Astro layout; hiện khởi động flashcards và fetch `cards.json` ngay. Phải tích hợp cổng kiểm tra ở chính trang đích.
- Script publish hiện không xóa tự động toàn bộ object cũ trên S3. Nếu triển khai sau này, xem xét cache và artifact cũ có URL dạng rõ; không tự triển khai cloud trong công việc này.

## Thiết kế triển khai

### 1. Cấu hình và dữ liệu build

Thêm cờ private và truyền qua resolver bằng kiểu dữ liệu phân biệt public/private. Không để một private resolved link vô tình mang `href` hoặc `display` rõ vào phần render hoặc client bundle.

Cấu hình URL dạng rõ chỉ được dùng phía build. Nếu repository public, dùng nguồn URL build riêng không commit cho các URL cần giữ kín; đường dẫn NTQ vốn đã công khai là ngoại lệ được ghi nhận. Giữ labels/descriptions thân thiện nhưng không hiển thị URL private.

Đọc mã từ biến môi trường build riêng, ví dụ `PRIVATE_LINK_CODE`, giá trị triển khai ban đầu là `xxxx`. Không dùng tiền tố `PUBLIC_`, không hardcode mã làm fallback trong client hoặc source ứng dụng. Thiếu mã khi có link private phải báo lỗi build rõ ràng, không âm thầm xuất URL rõ. Giữ cách chạy dev hoạt động qua cấu hình môi trường local phù hợp.

### 2. Mã hóa và kiểm tra mã

- Dẫn xuất khóa từ mã gốc bằng PBKDF2, dùng salt và tham số nhất quán giữa build/runtime; chọn số vòng hợp lý sau khi đo trên mobile.
- Mã hóa URL bằng AES-GCM; mỗi lần mã hóa dùng IV ngẫu nhiên, không tái sử dụng IV với cùng khóa.
- Chỉ publish ciphertext, ID và tham số giải mã công khai cần thiết. Không publish mã gốc hoặc khóa.
- Giữ yêu cầu băm mã rồi đối chiếu giá trị kiểm tra cố định. Giá trị này cố định theo cấu hình/build mã hiện tại; không băm SHA-256 nhanh trực tiếp trên PIN. Dùng dẫn xuất PBKDF2 với mục đích riêng cho giá trị kiểm tra và khóa giải mã.
- **Không dùng hash công khai làm khóa AES.** Build phải có mã gốc qua môi trường để tạo khóa.
- Chỉ mã đúng và giải mã thành công mới mở đích. Ciphertext bị sửa, tham số lỗi hoặc Web Crypto không dùng được phải giữ trạng thái khóa và báo lỗi.
- Giữ config gốc khỏi client imports, serialized props, source maps và log công khai. Không dùng Base64 hoặc làm rối JavaScript thay mã hóa.

### 3. Button và popup

Button `list-card__link` giữ giao diện hiện tại, chỉ mang ID của link, không chứa URL private trong `href`, `data-*`, inline handler, nhãn URL hay thuộc tính accessibility. Link public có thể có URL trong bảng điều hướng client; button public điều hướng ngay.

Các vị trí khác trỏ cùng link private cũng phải đi qua cơ chế chung và không render URL rõ. Chỉ đổi sang button ở các vị trí này nếu cần cho cơ chế private; không đổi toàn bộ thiết kế website.

Popup hỗ trợ Enter, bàn phím, focus trap, nhãn ô nhập, báo lỗi dễ hiểu và trạng thái đang kiểm tra. Mã rỗng/sai không điều hướng. Hủy không cho qua; tại NTQ có lựa chọn về portfolio. Không chặn Inspect, chuột phải hoặc phím tắt DevTools.

Giữ chính sách mở cùng tab/tab mới của link khi điều hướng bằng JavaScript; xử lý việc popup blocker có thể chặn thao tác sau khi chờ bất đồng bộ. Không truyền mã hoặc URL đã giải mã qua query string để chuyển phiên.

### 4. Phiên trong tab

Sau xác thực, giải mã bảng URL private và lưu kết quả vào `sessionStorage`, cùng phiên bản cấu hình/mã hóa, để dùng lại sau reload. Không lưu mã gốc. Người đã mở khóa sẽ thấy URL trong session storage; điều này phù hợp phạm vi.

Không dùng một boolean thuần làm bằng chứng đủ để giải mã. Dữ liệu phiên lỗi hoặc khác phiên bản phải xóa và hỏi lại. Đổi mã phải build lại; bản mới không dùng phiên cũ. Không dùng localStorage/cookie lâu dài. Tuân theo vòng đời sessionStorage của trình duyệt; không hứa xóa phiên sau thao tác restore tab/session của trình duyệt.

### 5. Trang NTQ

Trang đích phải dùng cùng bộ kiểm tra, dữ liệu build và phiên với portfolio. Có thể điều chỉnh cách tạo artifact hoặc chuyển trang vào luồng Astro nếu cần, nhưng giữ URL và chức năng flashcards.

Chỉ khởi động logic flashcards và tải cards.json sau khi có phiên hợp lệ. Giữ trạng thái khóa khi JavaScript tắt hoặc khởi tạo thất bại. Không coi đây là bảo vệ khỏi việc tải trực tiếp file public/cards.json.

## Thứ tự thực hiện

1. Đọc hướng dẫn repository, kiểm tra luồng resolver/render và xác định cách chia sẻ artifact với NTQ.
2. Thêm cấu hình private, kiểu dữ liệu và bộ mã hóa trong bước build; xác minh không serialize URL rõ.
3. Làm runtime giải mã, popup, phiên tab và điều hướng bằng button.
4. Tích hợp gate vào NTQ và các vị trí khác hiển thị link private.
5. Chạy build, kiểm thử hành vi, quét artifact rò rỉ và ghi hướng dẫn đổi mã/build lại.

## Tiêu chí nghiệm thu

- [ ] NTQ bật private; các mục public vẫn hoạt động.
- [ ] Tất cả `list-card__link` là button và dùng được bằng chuột, Enter, Space.
- [ ] Mã mặc định `xxxx` mở được đúng đích; mã rỗng/sai, hủy hoặc ciphertext lỗi không mở đích.
- [ ] URL private không xuất hiện dạng rõ trong HTML/client JS/DOM hiển thị của portfolio, source map, metadata hoặc danh sách link công khai. Quét từng URL thực tế; ghi riêng ngoại lệ đường dẫn NTQ đã public và tài nguyên static liên quan.
- [ ] Không có mã gốc hoặc khóa trong dist. Khi quét chuỗi `xxxx`, phân biệt trùng ngẫu nhiên với việc lộ mã thực tế.
- [ ] URL của link ngoài private trong fixture kiểm thử được mã hóa và chỉ mở sau xác thực; không tự đặt thêm link production thành private để thử.
- [ ] Mở trực tiếp NTQ chưa có phiên tự hiện popup, không lóe nội dung, chưa khởi động flashcards/fetch dữ liệu.
- [ ] Nhập đúng rồi reload/chuyển trang cùng tab không hỏi lại. Đóng tab rồi mở tab mới thông thường phải nhập lại.
- [ ] Đổi mã/build lại làm phiên cũ hết hiệu lực; không lưu mã gốc trong storage.
- [ ] Giao diện desktop/mobile, focus và lỗi hoạt động; hành vi cùng tab/tab mới được kiểm tra.
- [ ] Kiểm thử crypto round-trip, sai mã và ciphertext bị sửa bằng test nhỏ phù hợp; tránh dựng framework test lớn.
- [ ] `npm run build` thành công; báo rõ kiểm tra nào chưa chạy và nguyên nhân.

## Bàn giao

Chỉ chỉnh code trong phạm vi trên, tài liệu hướng dẫn cấu hình và kiểm tra cần thiết. Không tự commit, push, deploy, thay hạ tầng AWS hoặc xóa object cloud. Báo lại các file thay đổi, kết quả kiểm thử và giới hạn thực tế. Không mô tả mã PIN xxxx là bảo vệ bí mật URL tuyệt đối.
