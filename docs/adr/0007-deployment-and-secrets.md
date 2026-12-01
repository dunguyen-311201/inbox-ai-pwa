# ADR-0007: Triển khai Vercel + Railway + Docker Hub, bí mật qua Doppler

- Trạng thái: Chấp nhận · Ngày: 2026-12-01

## Quyết định
- PWA + API GĐ1: **Vercel** qua Build Output API (`scripts/build-vercel.mjs`) — một project phục vụ static + `/api`.
- API GĐ2: image Docker multi-stage (`Dockerfile`) → **Docker Hub** → **Railway**.
- CI GitHub Actions: lint, typecheck, unit, build, e2e Playwright, docker build. Deploy chạy sau CI xanh trên `main`,
  tự bỏ qua khi chưa có secrets.
- Bí mật: nguồn sự thật là **Doppler**, đồng bộ sang Vercel/Railway/GitHub. Repo chỉ có `.env.example`.
## Phương án khác đã cân nhắc
Firebase Hosting + Functions (tốt cho push FCM nhưng cold start, vendor lock); Fly.io (tốt nhưng người dùng chưa quen).
## Hệ quả
Hai nền tảng (Vercel, Railway) nhưng đúng thế mạnh: CDN/serverless vs container lâu dài.
