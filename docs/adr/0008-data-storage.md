# ADR-0008: Lưu trữ — trình duyệt (GĐ1) → Postgres + Redis (GĐ2)

- Trạng thái: Chấp nhận · Ngày: 2026-12-01 · Phần hàng đợi BullMQ thay bởi ADR-0016 (job trên Postgres)

## Bối cảnh
Demo cần chạy không cần DB. Sản phẩm thật cần lưu hội thoại đa thiết bị, hàng đợi xử lý webhook, chống trùng,
rate limit phân tán.
## Quyết định
- GĐ1: `KeyValueConversationRepository` trên localStorage (snapshot aggregate).
- GĐ2: **Postgres** (Railway hoặc Neon) cho hội thoại/tin nhắn/shop; **Redis** (Railway hoặc Upstash) cho
  BullMQ (classify/suggest bất đồng bộ), khoá idempotency `msg:<channel>:<id>`, rate limit, pub/sub realtime.
- Firebase Firestore đã cân nhắc: realtime tốt nhưng truy vấn thống kê và giao dịch kém hơn, khó tự host → không chọn
  làm DB chính (vẫn dùng FCM cho push, ADR-0009).
## Hệ quả
Repository mới chỉ là một adapter của port `ConversationRepository`.
