# 05 · Triển khai & vận hành

## Tổng quan
| Thành phần | GĐ1 (demo) | GĐ2 (pilot) |
|---|---|---|
| PWA | Vercel (static, CDN) | Vercel |
| API | Vercel Function (Hono, Build Output API) | NestJS container trên **Railway**, image trên **Docker Hub** |
| Secrets | Vercel env | **Doppler** → sync sang Vercel/Railway/GitHub Actions |
| DB / cache | Postgres (Neon qua Vercel Marketplace, tuỳ chọn) · Upstash Redis | Postgres (Railway/Neon) · Redis (Railway/Upstash) |
| Job nền | Vercel Cron 08:00 + cron ngoài | Scheduler trong container Railway (ADR-0016) |

## 1. Vercel (khuyến nghị cho demo)
1. vercel.com → **Add New → Project → Import** repo `inbox-ai-pwa`. Framework: *Other* (đã có `vercel.json`).
2. Environment Variables: một key AI để có AI thật: `ANTHROPIC_API_KEY`, `GEMINI_API_KEY` (có free tier)
   hoặc `OPENAI_API_KEY`. Có nhiều key thì chọn bằng `AI_PROVIDER` (ADR-0013). Tuỳ chọn `CLAUDE_MODEL`,
   `GEMINI_MODEL`, `OPENAI_MODEL`, `BUSINESS_CONTEXT`, `RATE_LIMIT_PER_MINUTE`, `CORS_ORIGINS`.
3. Deploy. Build chạy `node scripts/build-vercel.mjs` → `.vercel/output` gồm static PWA + function `/api`.
4. Mở app trên điện thoại → menu trình duyệt → **Thêm vào màn hình chính**.
   App tự nhận server có key và chuyển sang "Claude qua server".

Muốn deploy bằng GitHub Actions thay vì Git integration: thêm secrets `VERCEL_TOKEN`, `VERCEL_ORG_ID`,
`VERCEL_PROJECT_ID` (workflow `deploy.yml` tự bỏ qua khi thiếu).

## 2. Docker / Docker Hub / Railway
```bash
docker build -t inbox-ai-api .
docker run -p 8787:8787 -e ANTHROPIC_API_KEY=... inbox-ai-api
curl localhost:8787/api/health
```
- CI build image mỗi PR. Thêm secrets `DOCKERHUB_USERNAME`, `DOCKERHUB_TOKEN` → `deploy.yml` push
  `<user>/inbox-ai-api:latest` và `:<sha>` sau khi CI xanh trên `main`.
- Railway: New Project → Deploy from Docker image `<user>/inbox-ai-api:latest` (hoặc từ repo, dùng Dockerfile),
  đặt biến môi trường như trên, health check `/api/health`. Gán domain → dùng làm `apiBaseUrl` trong Cài đặt PWA
  và thêm domain PWA vào `CORS_ORIGINS`.

## 2b. Postgres, hàng đợi job và cron (ADR-0016)
- **Vercel**: Storage → Marketplace → **Neon** (Postgres) → Connect project. Neon đặt sẵn `DATABASE_URL` /
  `POSTGRES_URL`. Không cần chạy migration tay: bảng tự tạo ở request đầu tiên. Đặt `CRON_SECRET`
  (chuỗi ngẫu nhiên ≥ 16 ký tự): Vercel Cron gọi `/api/cron/tick` lúc 08:00 giờ VN mỗi ngày (báo cáo
  hôm qua). Gói Hobby chỉ chạy cron 1 lần/ngày, nên để tin hỏi thăm đi đúng giờ, tạo thêm một lịch
  ở cron-job.org (miễn phí) mỗi 10 phút: `GET https://<domain>/api/cron/tick`, header
  `Authorization: Bearer <CRON_SECRET>`.
- **Railway / Docker**: thêm Postgres plugin (đặt `DATABASE_URL`). Server tự chạy job mỗi
  `JOB_POLL_SECONDS` giây, không cần cron ngoài; chạy nhiều replica vẫn an toàn.
- Cục bộ: `docker run -d -p 5432:5432 -e POSTGRES_PASSWORD=aura postgres:17` rồi
  `DATABASE_URL=postgres://postgres:aura@localhost:5432/postgres npm run dev:api`.
- Xem: `GET /api/health` (`database`, số job theo trạng thái), `GET /api/reports/daily`,
  `GET /api/leads`, `POST /api/reports/daily {"day":"2026-12-05"}` (admin) để tạo lại báo cáo một ngày.
  Báo cáo mới nhất hiện trong tab Chatbot của app.
- Truy vấn tay (psql/Neon console): `select * from leads;`, `select type, status, attempts, result,
  last_error from jobs order by created_at desc;`.

## 3. Doppler (quản lý bí mật)
```bash
doppler setup            # chọn project inbox-ai, config dev
doppler run -- npm run dev:api
```
Bật integration Doppler → Vercel / Railway / GitHub Actions để không phải nhập key nhiều nơi.

## 4. Kết nối kênh thật (GĐ2)
### Messenger
Không cần giấy phép kinh doanh, chỉ cần một Fanpage. Khi app Meta ở chế độ phát triển, chỉ người có vai trò
trong app (admin, developer, tester) nhắn và nhận trả lời được. Muốn mọi khách dùng được thì xin quyền
`pages_messaging` qua App Review.
1. **Redis** như bước 1 phần Zalo (Upstash qua Vercel Marketplace), để tin nhắn không mất.
2. developers.facebook.com → **My Apps → Create App** → use case nhắn tin với khách hàng qua Messenger
   (loại Business).
3. **App settings → Basic** → copy **App Secret** vào `MESSENGER_APP_SECRET`.
4. Messenger → **API Settings → Generate access tokens** → kết nối Fanpage → **Generate** → copy Page token vào
   `MESSENGER_PAGE_ACCESS_TOKEN`.
5. Tự đặt một chuỗi bí mật bất kỳ vào `MESSENGER_VERIFY_TOKEN`. Lưu 3 biến trên Vercel và **Redeploy**.
6. **Configure webhooks**: Callback URL `https://<domain>/api/webhooks/messenger`, Verify token = giá trị
   `MESSENGER_VERIFY_TOKEN` → **Verify and save**. Ở dòng Fanpage → **Add subscriptions** → tick `messages`.
7. Dùng tài khoản Facebook là admin của app, nhắn vào Fanpage → tin hiện trong app → trả lời gửi về Messenger.
   `/api/health` báo `channels.messenger = "connected"`.

Webhook kiểm tra `X-Hub-Signature-256` bằng App Secret, nên tin giả mạo bị từ chối. Messenger chỉ cho trả lời
trong 24 giờ sau tin cuối của khách.
### Zalo OA (ADR-0014)
Chỉ Zalo **Official Account** có API, tài khoản Zalo cá nhân thì không.
1. **Redis:** Vercel → Storage → Marketplace → **Upstash Redis** → Connect vào project
   (tự thêm `KV_REST_API_URL`, `KV_REST_API_TOKEN`). Không có Redis thì tin nhắn và token mất khi function khởi động lại.
2. **OA:** tạo tại oa.zalo.me. Gửi tin tư vấn cần OA đã xác thực hoặc có gói dịch vụ phù hợp.
3. **App:** developers.zalo.me → Tạo ứng dụng → lấy **App ID**, **Khóa bí mật** (App Secret).
   Mục **Official Account** → liên kết OA, đặt **Callback URL** = `https://<domain>/api/zalo/oauth/callback`.
4. **Xác thực domain:** trong mục xác thực domain của app, chọn thẻ meta, copy giá trị `content` vào
   `ZALO_SITE_VERIFICATION` trên Vercel, redeploy, rồi bấm Xác thực.
5. **Biến môi trường** (Vercel → Settings → Environment Variables): `ZALO_APP_ID`, `ZALO_APP_SECRET`,
   tuỳ chọn `ZALO_OA_ID`. Redeploy.
6. **Kết nối OA:** mở `https://<domain>/api/zalo/connect`, đăng nhập Zalo admin của OA, bấm cho phép.
   Thấy "Đã kết nối Zalo OA" là xong. `/api/health` sẽ báo `channels.zalo = "connected"`.
   (Cách khác: lấy access + refresh token ở API Explorer → `ZALO_OA_ACCESS_TOKEN`, `ZALO_OA_REFRESH_TOKEN`.)
7. **Webhook:** mục Webhook của app → URL `https://<domain>/api/webhooks/zalo`, bật sự kiện
   *Người dùng gửi tin nhắn* (text, ảnh, sticker, file…). Copy **OA Secret Key** ở trang này vào
   `ZALO_OA_SECRET_KEY`, redeploy. Từ đây sự kiện không có chữ ký đúng sẽ bị từ chối.
8. Nhắn thử vào OA bằng Zalo → tin hiện trong app (chế độ "server", tự làm mới mỗi 15 giây) → trả lời gửi qua OA.

Token tự refresh trước khi hết hạn và lưu vào Redis. Refresh token sống khoảng 3 tháng; nếu bỏ không dùng lâu
hơn thế thì mở lại `/api/zalo/connect`. Zalo chỉ cho OA trả lời tin tư vấn trong một khoảng thời gian sau tin
cuối của khách; ngoài khoảng đó API trả lỗi và app hiện thông báo lỗi.
### TikTok
Không có API DM công khai. Lựa chọn: (a) đăng ký TikTok Shop Partner (Customer Service API) khi đủ điều kiện,
(b) công cụ trung gian đã được TikTok cho phép đẩy tin về `/api/webhooks/tiktok` theo định dạng relay (ADR-0005).

> Lưu ý: không có Redis thì inbox phía server lưu trong bộ nhớ function, chỉ để thử nghiệm.

## 5. Biến môi trường
| Biến | Bắt buộc | Mặc định | Mô tả |
|---|---|---|---|
| `AI_PROVIDER` | Không | provider đầu tiên có key | `claude`, `gemini` hoặc `openai` |
| `ANTHROPIC_API_KEY` | Một trong ba key | – | Khoá Claude API |
| `CLAUDE_MODEL` | Không | `claude-opus-5-5` | Model Claude |
| `GEMINI_API_KEY` | Một trong ba key | – | Khoá Gemini (aistudio.google.com), có free tier |
| `GEMINI_MODEL` | Không | `gemini-3.1-flash-lite` | Model Gemini |
| `OPENAI_API_KEY` | Một trong ba key | – | Khoá OpenAI, hoặc GitHub token khi dùng GitHub Models |
| `OPENAI_MODEL` | Không | `gpt-5-mini` | Model OpenAI |
| `OPENAI_BASE_URL` | Không | `https://api.openai.com/v1` | Endpoint tương thích OpenAI, ví dụ `https://models.github.ai/inference` |
| `BUSINESS_CONTEXT` | Không | – | Chính sách shop cho prompt gợi ý |
| `RATE_LIMIT_PER_MINUTE` | Không | 30 | Giới hạn gọi AI / IP / phút |
| `CORS_ORIGINS` | Không | (mọi origin) | Danh sách origin, cách nhau dấu phẩy |
| `MESSENGER_VERIFY_TOKEN` / `MESSENGER_PAGE_ACCESS_TOKEN` | Messenger | – | Chuỗi xác minh webhook tự đặt / Page token |
| `MESSENGER_APP_SECRET` | Messenger (nên có) | – | App Secret để kiểm tra chữ ký webhook |
| `KV_REST_API_URL` / `KV_REST_API_TOKEN` | Khi nối kênh thật | – | Upstash Redis (hoặc `UPSTASH_REDIS_REST_URL` / `_TOKEN`) |
| `ZALO_APP_ID` / `ZALO_APP_SECRET` | Zalo | – | App trên developers.zalo.me |
| `ZALO_OA_SECRET_KEY` | Zalo (nên có) | – | Khoá ký webhook (trang Webhook của app) |
| `ZALO_OA_ID` | Không | – | Chỉ cho phép kết nối đúng OA này |
| `ZALO_OA_ACCESS_TOKEN` / `ZALO_OA_REFRESH_TOKEN` | Không | – | Token khởi đầu (thay cho `/api/zalo/connect`) |
| `ZALO_REDIRECT_URI` | Không | `https://<host>/api/zalo/oauth/callback` | Ghi đè callback OAuth |
| `ZALO_SITE_VERIFICATION` | Không | – | Giá trị thẻ meta xác thực domain Zalo (lúc build) |
| `AUTO_REPLY_ENABLED` | Không | `false` | Bật chatbot FAQ tự trả lời (đổi được trong app, tab Chatbot) |
| `AUTO_REPLY_THRESHOLD` | Không | 0.75 | Độ tin cậy tối thiểu để bot tự gửi |
| `AUTO_REPLY_HANDOFF_MESSAGE` | Không | câu mặc định | Tin gửi khách khi chuyển nhân viên (rỗng = không gửi) |
| `FAQ_CACHE_TTL_SECONDS` | Không | 604800 | Thời gian cache câu hỏi → FAQ trên Redis |
| `ADMIN_TOKEN` | Nên có | – | Bảo vệ `PUT /api/faq` và `/api/chatbot/settings` (và `/api/cron/tick` khi không có `CRON_SECRET`) |
| `DATABASE_URL` / `POSTGRES_URL` | Nên có | – | Postgres: hội thoại, lead, báo cáo, hàng đợi job (ADR-0016) |
| `CRON_SECRET` | Khi có cron | – | Vercel Cron gửi `Authorization: Bearer <CRON_SECRET>` tới `/api/cron/tick` |
| `FOLLOW_UP_ENABLED` | Không | `true` | Tin hỏi thăm khách hỏi giá/dịch vụ rồi im lặng |
| `FOLLOW_UP_DELAY_MINUTES` | Không | 180 | Chờ bao lâu sau câu trả lời của bot (phải < 24 h với Messenger) |
| `JOB_POLL_SECONDS` | Không | 60 | Server Node/Docker tự chạy job mỗi N giây (0 = tắt) |
| `PORT` | Không | 8787 | Server Node/Docker |
