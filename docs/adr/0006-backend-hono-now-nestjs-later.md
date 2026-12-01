# ADR-0006: Backend — Hono trên Vercel cho GĐ1, NestJS trên Railway cho GĐ2

- Trạng thái: Chấp nhận · Ngày: 2026-12-01

## Bối cảnh
Người dùng quen NestJS. GĐ1 chỉ cần 2 endpoint AI không trạng thái để giữ key ở server; GĐ2 cần webhook bền vững,
hàng đợi, job định kỳ (refresh token Zalo), WebSocket/SSE cho realtime.
## Các phương án
| | **Hono (GĐ1)** | **NestJS (GĐ2)** |
|---|---|---|
| Cold start serverless | Rất nhanh, bundle nhỏ | Chậm hơn |
| DI, module, guard, queue (BullMQ), cron, WebSocket | Tự làm | Có sẵn, quen thuộc |
| Hợp với | Vercel Functions | Container lâu dài (Railway) |
## Quyết định
GĐ1 dùng Hono (đã có test hợp đồng HTTP). Khi bắt đầu kết nối kênh thật, tạo `apps/api-nest` dùng **cùng**
`@inbox/core` + `@inbox/adapters` (use case thành provider), chạy trên Railway từ image Docker Hub, giữ nguyên
hợp đồng HTTP (test hợp đồng chạy với cả hai).
## Hệ quả
Không viết lại domain; chi phí chuyển đổi chỉ ở lớp HTTP/DI.
