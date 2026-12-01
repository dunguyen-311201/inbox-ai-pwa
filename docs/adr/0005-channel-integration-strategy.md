# ADR-0005: Chiến lược tích hợp kênh Messenger, Zalo, TikTok

- Trạng thái: Chấp nhận · Ngày: 2026-12-01

## Bối cảnh
- Messenger: Messenger Platform chính thức (webhook + Send API), cần App Review `pages_messaging`, cửa sổ 24 h.
- Zalo: Zalo OA API v3 (webhook + tin tư vấn), cần OA xác thực, access token hết hạn định kỳ.
- TikTok: **không có API DM công khai**; TikTok Shop Customer Service API chỉ dành cho đối tác được duyệt.
  Scraping/giả lập trình duyệt vi phạm điều khoản → loại.
## Quyết định
- Mỗi kênh = một mapper thuần (webhook → `IncomingMessage`) + một gateway (`ChannelGateway`).
- Messenger, Zalo: tích hợp API chính thức. TikTok: định dạng **relay chuẩn hoá** `/api/webhooks/tiktok`
  để nhận từ integration đối tác hợp lệ khi có.
- Demo dùng dữ liệu mẫu + `MockChannelGateway`, không cần credentials.
## Hệ quả
+ Thêm kênh mới (Instagram, Shopee) theo cùng khuôn (`/new-channel`). − TikTok phụ thuộc chương trình đối tác.
