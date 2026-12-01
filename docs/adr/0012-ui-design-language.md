# ADR-0012: Ngôn ngữ thiết kế UI — tối, nhanh, một tay

- Trạng thái: Chấp nhận · Ngày: 2026-12-01

## Bối cảnh
Người dùng muốn giao diện sáng tạo, không khuôn mẫu, học từ app hiện đại (Telegram, TikTok, X, Grindr).
Mockup: canvas "Inbox AI – UI mockup" (Claude Design).
## Quyết định
- **Dark-first**, nền #0B0B10; **lime #C6FF3D** chỉ dành cho hành động AI/chính; **hồng #FF4D6D** cho gấp;
  mỗi kênh một màu nhận diện riêng (không dùng logo/brand của nền tảng). Font **Be Vietnam Pro**.
- Mẫu tương tác: thư mục kênh (Telegram), hàng "Đang chờ" dạng story/lưới (Grindr), **chế độ Lướt** toàn màn hình
  với rail thao tác bên phải (TikTok), danh sách gọn chia bằng đường mảnh (X), tab bar 4 mục.
- Gợi ý AI là thẻ chạm được; người luôn bấm gửi (không auto-send).
## Hệ quả
Một theme tối duy nhất cho MVP (giảm việc); theme sáng có thể thêm bằng token CSS.
