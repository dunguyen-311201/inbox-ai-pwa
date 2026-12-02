# ADR-0014: Tích hợp Zalo OA thật và lưu inbox server trên Upstash Redis

- Trạng thái: Chấp nhận
- Ngày: 2026-12-02

## Bối cảnh
App mới chạy dữ liệu mẫu. Chủ dự án muốn nhận và trả lời tin Zalo OA thật trên bản deploy Vercel.
Zalo OA API v3 cần: webhook có chữ ký, access token OA sống khoảng 25 giờ, refresh token dùng một lần
(sống khoảng 3 tháng) và xoay vòng sau mỗi lần refresh. Vercel Function không giữ bộ nhớ giữa các lần gọi,
nên hội thoại nhận từ webhook và token mới sau refresh đều cần chỗ lưu bền. Tài khoản Zalo cá nhân không có API.

## Các phương án
1. **Postgres** (ADR-0008 GĐ2). Đúng cho dài hạn, nhưng cần schema, migration và driver chạy được trong function.
2. **Upstash Redis qua REST.** Có trên Vercel Marketplace, free tier, gọi bằng `fetch` (không cần SDK,
   không giữ kết nối TCP). Đã nằm trong stack ưa thích (Redis) và ADR-0008.
3. Chỉ dán access token vào env. Hết hạn sau khoảng 25 giờ, phải dán lại bằng tay.

## Quyết định
- Chọn phương án 2 cho GĐ1.5. `UpstashRestRedis` hiện thực port nhỏ `RedisLike`, đọc
  `UPSTASH_REDIS_REST_URL/TOKEN` hoặc `KV_REST_API_URL/TOKEN` (tên do Vercel Marketplace đặt).
  - `RedisConversationRepository`: snapshot aggregate trong hash `inbox:conversations`,
    chỉ mục `inbox:by-customer:<channel>:<externalId>`.
  - `RedisZaloTokenStore` (`zalo:oa:tokens`) và `RedisOAuthStateStore` (`zalo:oauth:<state>`, TTL 10 phút, `GETDEL`).
- Zalo trong `packages/adapters/src/channels/zalo.ts`:
  - `verifyZaloSignature`: header `X-ZEvent-Signature: mac=sha256(appId + rawBody + timestamp + OA secret key)`,
    so sánh hằng thời gian, dùng Web Crypto. Có `ZALO_OA_SECRET_KEY` thì từ chối sự kiện không ký (401).
  - `ZaloTokenManager`: OAuth v4 (`oauth.zaloapp.com/v4/oa/access_token`, header `secret_key`), refresh trước
    hạn 5 phút, single-flight. Nếu instance khác vừa xoay token thì dùng token mới trong store.
    Token trong env (`ZALO_OA_ACCESS_TOKEN`/`ZALO_OA_REFRESH_TOKEN`) chỉ là giá trị khởi đầu.
  - `ZaloOAuth`: `/api/zalo/connect` → trang cấp quyền OA (PKCE S256, state dùng một lần) →
    `/api/zalo/oauth/callback` lưu token. Có `ZALO_OA_ID` thì chỉ nhận đúng OA đó; không có thì chỉ nhận
    lần kết nối đầu tiên, để người lạ không ghi đè token.
  - `ZaloGateway` gặp lỗi `-216` (token không hợp lệ) thì refresh và gửi lại một lần.
  - `ZaloProfileClient` lấy tên và ảnh đại diện khi khách nhắn lần đầu.
- PWA ở chế độ server: `ServerInbox` kéo `/api/conversations` mỗi 15 giây vào cache local,
  gửi trả lời qua `/api/conversations/:id/reply`. Dữ liệu mẫu vẫn gửi bằng gateway giả.
- Xác thực domain Zalo: biến build `ZALO_SITE_VERIFICATION` chèn thẻ meta vào `index.html`.

## Hệ quả
- Có Zalo thật mà không cần DB quan hệ. Không có Redis thì inbox server mất khi function khởi động lại,
  và refresh token xoay vòng không được lưu. Vì vậy production cần Redis.
- Classify chạy đồng bộ trong webhook. Khi tải lớn thì chuyển sang hàng đợi (BullMQ, ADR-0008).
- Lưu cả hội thoại thành một hash: đủ cho một shop. Khi có nhiều shop hoặc thống kê, chuyển sang Postgres
  bằng một adapter mới của `ConversationRepository`.
- Chưa có đăng nhập: ai biết domain đều đọc được `/api/conversations`. Cần auth (Clerk, ADR-0009) trước khi
  dùng thật lâu dài.
