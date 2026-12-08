# IG Tagged

Ứng dụng Next.js, TypeScript, shadcn/ui và Playwright để thu thập Reel trong tab thứ ba **Được gắn thẻ** (Tagged) của tài khoản Instagram bạn nhập. Ô tài khoản điền sẵn `@arencia_global`.

## Chạy trên máy

Cần Node.js từ 22 trở lên, pnpm và Google Chrome trên máy có giao diện đồ họa.

```bash
pnpm install
pnpm dev
```

1. Mở [http://127.0.0.1:3000](http://127.0.0.1:3000). Ứng dụng kiểm tra phiên Chrome đã lưu và hiện **Đã đăng nhập** màu xanh hoặc **Chưa đăng nhập** màu đỏ. Khi cần, chọn **Đăng nhập Instagram** và hoàn tất xác thực trong Chrome.
2. Nhập tài khoản Instagram cần theo dõi, rồi nhập số Reel tối đa hoặc để trống để thu thập tất cả Reel tìm được trong tab Được gắn thẻ, rồi chọn **Bắt đầu thu thập**. Bạn có thể dùng lại phiên đã lưu sau khi khởi động lại ứng dụng. Nếu phiên hết hạn, chọn **Đăng nhập Instagram** để xác thực lại.
3. Xem dữ liệu trong bảng, tìm theo tài khoản, caption hoặc link. Mở **Bộ lọc kết quả** để lọc số liệu và ngày đăng. **Tải Excel** và **Tải CSV** xuất các bản ghi đang khớp từ khóa và bộ lọc.

Để chạy bản production, dùng `pnpm build` rồi `pnpm start`.

## Dữ liệu

- Tab chính giữ trang **Được gắn thẻ**. Công cụ dùng tab phụ để đọc chi tiết từng Reel và số followers trên hồ sơ người đăng. Nếu trang chi tiết thiếu lượt xem, tab phụ tra tab Reels của người đăng khác tài khoản nguồn và đối chiếu theo mã Reel. Ô lượt xem để trống khi Instagram không hiển thị số hoặc khi không tìm thấy Reel trong phần lưới đã quét.
- Dấu **—** trong bảng tương ứng với ô trống trong Excel. Ví dụ, lượt chia sẻ thường chỉ hiện trong Insights của người đăng. Các số hiển thị dưới dạng rút gọn như `8.3K` được quy đổi gần đúng sang `8300`. Ngày giờ hiển thị theo UTC+7.
- File Excel có cột link bài và link hồ sơ, các ô số có thể sắp xếp và lọc. Bạn có thể tải kết quả đã thu thập trong lúc chạy hoặc sau khi dừng.
- Ứng dụng cập nhật số Reel tìm thấy và đưa các bản ghi đã đọc vào bảng sau mỗi nhóm. Bạn có thể dừng giữa chừng để tải phần kết quả đã xử lý.
- **Bắt đầu từ** hỗ trợ thứ tự Reel và vị trí trong Tagged. Thứ tự Reel chỉ đếm Reel, còn vị trí Tagged đếm cả ảnh. Chọn **Tiếp tục** để thêm kết quả sau Reel cuối của phiên hiện tại và giữ dữ liệu đã có. Số Reel tối đa áp dụng cho phần thu thập mới.
- Khi bắt đầu ở vị trí xa, ứng dụng chỉ kiểm tra các ô mới hoặc vừa đổi trong lưới đã tải và báo số thứ tự đã quét. Chi tiết bài, followers và lượt xem được đọc từ điểm bắt đầu đã chọn.
- Nếu Instagram dừng tải trước điểm bắt đầu, mục **Tiến độ** báo số Reel và số ô Tagged đã quét trong lượt đó.
- Tab **Điểm quét đã lưu** giữ link và thứ tự của Reel sâu nhất đã thấy theo từng tài khoản, kể cả khi dừng trước khi đọc chi tiết. Giữ tab Tagged của công cụ mở để lần sau bắt đầu theo **Thứ tự Reel** hoặc **Vị trí trong Tagged** và dùng lại lưới đã tải. Ví dụ, nếu Chrome đã tải tới Reel #3.000 và bạn chọn bắt đầu từ #4.500, công cụ cuộn tiếp từ lưới hiện tại. Chọn **Đầu danh sách** hoặc **Theo khoảng ngày** để tải lưới mới. Sau khi đóng tab hay khởi động lại ứng dụng, link còn trên máy và lưới sẽ tải lại từ đầu.
- Chọn **Bắt đầu từ → Theo khoảng ngày** để thu thập mọi Reel có ngày đăng phù hợp trong tab Tagged. Hai đầu mút đều được tính theo UTC+7. Ứng dụng kiểm tra hết lưới Instagram tải được vì thứ tự các Reel có thể khác thứ tự ngày đăng. Các Reel chưa xác định được ngày đăng được đếm riêng và bỏ qua.
- Nếu lượt quét theo ngày bị gián đoạn, giữ cửa sổ Tagged mở. Khi Instagram báo **Failed to Load**, bấm **Retry** trong Instagram. Nếu bị giới hạn truy cập, chờ rồi thử lại. Giữ nguyên tài khoản và khoảng ngày, sau đó chọn **Tiếp tục quét theo ngày** để dùng lại lưới đã tải và giữ kết quả trước đó trong cùng phiên ứng dụng.
- Bấm số ở cột **Vị trí trong Tagged** trong bảng hoặc Excel để mở lại lưới Tagged. Công cụ tải các hàng cần thiết, tìm theo mã Reel và đánh dấu Reel bằng viền tím. Số lưu là thứ tự của ô trong lưới lúc quét, tính cả ảnh. Liên kết Excel cần ứng dụng chạy trên cùng địa chỉ và cổng lúc xuất file.
- Ứng dụng chạy trên localhost. Phiên đăng nhập được lưu trong hồ sơ Chrome riêng `.instagram-session/` trên máy. Kết quả nằm trong bộ nhớ ứng dụng cho đến khi chạy phiên mới hoặc khởi động lại máy chủ. Tải Excel để lưu kết quả lâu dài.

## Kiểm tra

```bash
pnpm lint
pnpm test
pnpm build
```

Kiểm thử Playwright dùng dữ liệu mô phỏng và cần Google Chrome. Không cần tài khoản Instagram để chạy bài kiểm thử.

## Bản desktop Windows

**ReelBeacon** là bản desktop Windows x64 của công cụ. Mở bộ cài trong `release/v0.0.1/`, cài đặt, rồi mở ReelBeacon từ Start menu hoặc shortcut. Bộ cài kèm Chromium và runtime của ứng dụng. Phiên Instagram lưu trong thư mục dữ liệu ReelBeacon của người dùng Windows.

Để tạo lại bộ cài từ mã nguồn, chạy `pnpm install` và `pnpm release:win`. Quá trình build tải runtime Windows, tạo bản Next.js dành cho desktop, loại source map của ứng dụng và làm rối các bundle JavaScript trước khi tạo bộ cài NSIS. Bản phát hành hiện chưa ký mã số. Khi phát hành qua GitHub, tải file .exe lên phần Assets của Release tương ứng.
