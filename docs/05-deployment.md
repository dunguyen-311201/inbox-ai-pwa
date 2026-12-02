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
1. Tạo Meta App (Business) → thêm sản phẩm Messenger → liên kết Facebook Page.
2. Webhook URL: `https://<domain>/api/webhooks/messenger`, verify token = `MESSENGER_VERIFY_TOKEN`,
   subscribe `messages`.
3. Tạo Page Access Token → `MESSENGER_PAGE_ACCESS_TOKEN`. Xin quyền `pages_messaging` qua App Review.
### Zalo OA
1. OA đã xác thực → developers.zalo.me tạo app, liên kết OA, cấp quyền gửi tin.
2. Webhook: `https://<domain>/api/webhooks/zalo`, bật sự kiện `user_send_text`.
3. Lấy OA access token (refresh định kỳ — GĐ2 thêm job refresh) → `ZALO_OA_ACCESS_TOKEN`.
### TikTok
Không có API DM công khai. Lựa chọn: (a) đăng ký TikTok Shop Partner (Customer Service API) khi đủ điều kiện,
(b) công cụ trung gian đã được TikTok cho phép đẩy tin về `/api/webhooks/tiktok` theo định dạng relay (ADR-0005).

> Lưu ý: ở GĐ1 inbox phía server lưu trong bộ nhớ function nên webhook chỉ để thử nghiệm; GĐ2 cần Postgres/Redis.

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
| `MESSENGER_VERIFY_TOKEN` / `MESSENGER_PAGE_ACCESS_TOKEN` | GĐ2 | – | Messenger |
| `ZALO_OA_ACCESS_TOKEN` | GĐ2 | – | Zalo OA |
| `PORT` | Không | 8787 | Server Node/Docker |
