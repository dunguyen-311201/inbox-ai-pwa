# ADR-0011: Chiến lược kiểm thử — Vitest (TDD) + Playwright e2e

- Trạng thái: Chấp nhận · Ngày: 2026-12-01

## Quyết định
- Vitest projects (core, adapters, api, web) chạy trong một lệnh; jsdom + Testing Library cho UI.
- TDD: test đỏ commit trước, rồi code. Domain không mock framework; dùng fake ports.
- Playwright: 2 project (Pixel 7, Desktop Chrome), chạy trên bản build production (`vite preview`), trong CI.
- Thay cho Jest (chậm hơn với ESM/TS) và Cypress (nặng hơn, kém hỗ trợ đa trình duyệt mobile emulation).
## Hệ quả
Toàn bộ unit test < 3 s; e2e < 1 phút trên CI.
