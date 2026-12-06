# ADR-0016: Postgres cho hội thoại/lead/báo cáo, hàng đợi job trên Postgres + cron

- Trạng thái: Chấp nhận
- Ngày: 2026-12-06

## Bối cảnh
Demo chatbot Aura Clinic (ADR-0015) mới lưu hội thoại dạng snapshot JSON trên Redis: không truy vấn
được kiểu "hôm qua bao nhiêu khách hỏi giá, bao nhiêu ca phải chuyển nhân viên, nhân viên nhận ca sau
bao lâu". Marketing automation còn cần việc chạy **sau** webhook: nhắn hỏi thăm khách hỏi giá rồi im
lặng (trong cửa sổ 24 h của Messenger), và báo cáo mỗi sáng. Vercel không chạy nền sau khi trả
response, Vercel Cron gói Hobby chỉ chạy tối đa 1 lần/ngày.

ADR-0008 dự kiến Postgres + Redis/BullMQ. BullMQ cần một worker chạy liên tục và Redis TCP (Upstash
REST không dùng được), không hợp với Vercel serverless.

## Các phương án
1. **BullMQ trên Redis** + worker Railway: đúng stack quen, nhưng bắt buộc có server chạy liên tục và
   Redis TCP; job và dữ liệu nghiệp vụ nằm ở hai nơi (không transaction chung).
2. **Upstash QStash**: gọi lại HTTP theo lịch, hợp Vercel, nhưng thêm một dịch vụ trả phí/giới hạn
   và khó test cục bộ.
3. **Bảng `jobs` trong Postgres** (`FOR UPDATE SKIP LOCKED`) + một endpoint `/api/cron/tick` được
   gọi bởi Vercel Cron, scheduler trong server Docker/Railway, hoặc cron bên ngoài.

## Quyết định
Chọn phương án 3, kèm Postgres làm nơi lưu chính khi có `DATABASE_URL` (hoặc `POSTGRES_URL` của
Neon trên Vercel Marketplace).

- Core: `JobQueue`, `JobHandler`, `ReportQuery`, `ReportStore`, `LeadQuery` (ports); use case
  `RunDueJobs` (retry lũy thừa 1→2→4 phút, quá 3 lần → `dead`), `ScheduleFollowUp` / `SendFollowUp`,
  `ScheduleDailyReport` / `GenerateDailyReport`. `Conversation` giữ `handoffHistory` (lúc chuyển,
  lúc nhân viên trả lời) để đo thời gian phản hồi. `computeDailyStats` là bản tham chiếu; bản SQL
  phải cho cùng kết quả (test hợp đồng trên cùng dữ liệu).
- Adapter `@inbox/adapters/postgres` (entry riêng, web không bao giờ import `pg`):
  `conversations` (snapshot JSONB + cột để lọc), `messages` và `handoffs` (dòng để báo cáo SQL),
  `jobs`, `daily_reports`, view `leads`. Migration nhúng trong code, chạy lười lần đầu có truy vấn,
  khóa bằng `pg_advisory_xact_lock`. Aggregate vẫn nạp từ snapshot: bảng dòng chỉ là read model,
  ghi trong cùng transaction.
- Follow-up: chỉ sau câu bot trả lời thuộc nhóm có ý định mua (giá, dịch vụ, ưu đãi, đặt lịch),
  trễ `FOLLOW_UP_DELAY_MINUTES` (mặc định 180). Khi chạy, job kiểm tra lại: khách/nhân viên đã nhắn
  sau đó, đang chờ nhân viên, quá cửa sổ kênh, đã hỏi thăm trong 24 h → bỏ qua. Khóa chống trùng
  `follow_up:<hội thoại>:<tin bot>`.
- Báo cáo ngày theo giờ Việt Nam (UTC+7), khóa `daily_report:<ngày>`; cron mỗi lần chạy đều thử
  xếp báo cáo hôm qua nên chạy dày cũng không sao.
- Kích hoạt: Vercel Cron `0 1 * * *` (08:00 giờ VN) gọi `/api/cron/tick` với `Bearer CRON_SECRET`;
  server Node/Docker (Railway) tự tick mỗi `JOB_POLL_SECONDS` (mặc định 60). Nhiều replica an toàn
  nhờ `SKIP LOCKED`; job bị giữ quá 5 phút (worker chết) được nhận lại.
- Không có Postgres: hàng đợi và báo cáo chạy trong bộ nhớ (dev cục bộ / một server).

## Hệ quả
- Một nơi lưu (Postgres) cho dữ liệu và job; enqueue có thể chung transaction với nghiệp vụ sau này.
- Báo cáo là SQL thuần (`count … filter`, `jsonb_object_agg`, view `leads`), dễ nối Metabase/BI.
- Trên Vercel Hobby, follow-up chỉ gửi khi có tick: cần cron ngoài (cron-job.org, Railway cron…)
  gọi `/api/cron/tick` mỗi 5–15 phút, hoặc chạy API trên Railway. Messenger chỉ cho nhắn trong 24 h
  nên follow-up đến trễ sẽ tự bỏ qua, không vi phạm chính sách.
- Polling Postgres ổn tới vài nghìn job/phút; hơn nữa thì chuyển BullMQ/Redis hoặc LISTEN/NOTIFY.
- Test adapter chạy trên PGlite (Postgres WASM, không cần Docker); đặt `TEST_DATABASE_URL` để chạy
  cùng bộ test trên Postgres thật.

## Khi nào xem lại
Khi chuyển backend sang NestJS (ADR-0006) có worker riêng, khi số job lớn, hoặc khi cần lịch nhắn
theo hành trình khách (Luồng 3 trên Zalo) phức tạp hơn một lần hỏi thăm.
