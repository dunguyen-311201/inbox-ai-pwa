# 05 · Triển khai & vận hành

## Tổng quan
| Thành phần | GĐ1 (demo) | GĐ2 (pilot) |
|---|---|---|
| PWA | Vercel (static, CDN) | Vercel |
| API | Vercel Function (Hono, Build Output API) | NestJS container trên **Railway**, image trên **Docker Hub** |
| Secrets | Vercel env | **Doppler** → sync sang Vercel/Railway/GitHub Actions |
| DB / cache | – (trình duyệt) | Postgres (Railway/Neon) · Redis (Railway/Upstash) |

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

**Bot không tự trả lời?** Mở tab **Chatbot → Tin vào gần đây**. Mỗi tin vào có một dòng ghi bot đã làm gì
(đã trả lời, đang tắt, gửi lỗi kèm lý do của Facebook…). Khách đã nhắn mà danh sách trống nghĩa là Facebook
chưa gửi tin về: kiểm tra Page đã **Add subscriptions** (`messages`, `messaging_postbacks`) và app Meta đang ở
chế độ phát triển (chỉ người có vai trò trong app mới nhắn được).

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
| `ADMIN_TOKEN` | Nên có | – | Bảo vệ `PUT /api/faq` và `/api/chatbot/settings` |
| `PORT` | Không | 8787 | Server Node/Docker |
