# 06 · Chiến lược kiểm thử (TDD)

```
         ▲  E2E Playwright (mobile Pixel 7 + desktop Chrome) — 5 kịch bản người dùng
        ▲▲  Contract/HTTP (Hono app.request) — 8 test
      ▲▲▲▲  Adapter (fixtures webhook thật, fake Claude client) — ~30 test
   ▲▲▲▲▲▲▲  Domain + use case (thuần, nhanh, < 1 s) — ~30 test
```
- **Red → Green → Refactor**: lịch sử git thể hiện commit `test(...)` (đỏ) trước `feat(...)` (xanh).
- Domain test không dùng mock framework: fake in-memory trong `packages/core/test/fakes.ts`.
- Claude adapter test bằng fake `ClaudeParseClient` — kiểm prompt chứa lịch sử/ngữ cảnh, xử lý refusal.
- Không gọi mạng thật trong unit test. (Tuỳ chọn GĐ2: eval set phân loại chạy định kỳ với key thật — ADR-0010.)
- E2E chặn `/api/health` để chạy demo mode ổn định.

Lệnh: `npm test` · `npm run test:e2e` · `npx vitest run --project core` · `npm run test:coverage`.
