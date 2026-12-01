# ADR-0002: DDD + kiến trúc Hexagonal trong monorepo npm workspaces

- Trạng thái: Chấp nhận · Ngày: 2026-12-01

## Bối cảnh
Cùng một logic (phân loại, gợi ý, gửi trả lời) phải chạy trong trình duyệt (demo/offline), trên serverless
(Vercel) và sau này trong NestJS/worker. Kênh và nhà cung cấp AI sẽ thay đổi.
## Các phương án
1. Logic nằm trong framework (Next.js API routes / Nest services) — nhanh lúc đầu, khó tái dùng ở client.
2. **Core thuần TypeScript + ports/adapters**, các app chỉ là composition root.
3. Microservices ngay từ đầu — quá nặng cho MVP.
## Quyết định
Phương án 2. `packages/core` (domain + use case, không phụ thuộc gì), `packages/adapters`, `apps/api`, `apps/web`.
Aggregate `Conversation` giữ invariant; webhook đi qua mapper anti-corruption.
## Hệ quả
+ Đổi framework (Hono → NestJS, Vite → Next) không đụng domain. + Test domain nhanh, không mock.
− Thêm một lớp trừu tượng; cần kỷ luật phụ thuộc (reviewer agent kiểm).
