# CLAUDE.md — Inbox AI

Hướng dẫn cho AI coding agent (Claude Code và các agent khác) khi làm việc trong repo này.
Tài liệu dự án viết tiếng Việt; code, tên biến, commit message viết tiếng Anh.

## Sản phẩm
PWA hộp thư hợp nhất TikTok / Messenger / Zalo cho shop online: tự phân loại tin nhắn
và gợi ý 3 câu trả lời bằng Claude. Đọc `docs/01-idea.md` trước khi đổi hành vi sản phẩm.

## Kiến trúc (DDD + hexagonal) — xem `docs/03-hld.md`, `docs/04-lld.md`
- `packages/core` — domain + application. **Không import framework, SDK, I/O.**
  - Aggregate root: `Conversation` (mọi thay đổi trạng thái qua method; giữ invariant).
  - Value objects: `Classification`, `ReplySuggestion`. Ports: `application/ports.ts`.
  - Use case = một class `execute()`; query (`ListInbox`, `GetInboxStats`) không đổi state.
- `packages/adapters` — hiện thực ports: Claude (`/claude` entry, lazy trong browser),
  rule-based classifier, template suggester, fallback decorators, channel mappers
  (anti-corruption layer cho webhook Messenger/Zalo/TikTok), repositories.
  Postgres (repository, job queue, báo cáo SQL) ở entry riêng `/postgres`, chỉ dùng ở server (ADR-0016).
- `apps/api` — Hono HTTP adapter + composition root (`src/config.ts`).
- `apps/web` — React PWA (Vite). Composition root: `src/services/container.ts`.

Quy tắc phụ thuộc: `apps/* → adapters → core`. Core không bao giờ phụ thuộc ngược.

## Quy trình bắt buộc (TDD)
1. Viết/cập nhật test trước (`packages/*/test`, `apps/*/test`, `e2e/`). Commit `test(...)` (red).
2. Code tối thiểu để pass. Commit `feat(...)`/`fix(...)` (green).
3. Refactor khi xanh. Mọi thay đổi kiến trúc → thêm ADR mới trong `docs/adr/` (copy `0000-template.md`).

## Lệnh
- `npm run dev` (web, http://localhost:5173) · `npm run dev:api` (API, :8787, proxy `/api`)
- `npm test` · `npx vitest run --project core` · `npm run test:e2e` · `npm run lint` · `npm run typecheck`
- `npm run ci` = lint + typecheck + test + build (chạy trước khi mở PR)
- Chỉ chạy lại test đã fail khi đang sửa; chạy full khi xong.

## Claude API
- SDK `@anthropic-ai/sdk`, `messages.parse` + `zodOutputFormat` (structured outputs). Model mặc định
  `claude-opus-5-5`, effort `low` (cấu hình `CLAUDE_MODEL`). Không gửi `temperature`, `budget_tokens`, prefill.
- Gemini/OpenAI (ADR-0013): `packages/adapters/src/llm`, gọi `fetch` thuần, chọn bằng `AI_PROVIDER` trong `apps/api/src/config.ts`.
- Luôn bọc adapter AI bằng `FallbackClassifier` / `FallbackSuggester` để app không chết khi API lỗi/refusal.
- Không bao giờ log hoặc commit API key. Key chỉ nằm ở env (`ANTHROPIC_API_KEY`) hoặc Doppler/Vercel.
- Prompt nằm ở `packages/adapters/src/claude/prompts.ts`; đổi prompt phải cập nhật test adapter.

## Quy ước
- TypeScript strict, `noUncheckedIndexedAccess`. Biome cho lint/format (`npm run format`).
- Không thêm dependency nặng vào bundle web; SDK Anthropic phải lazy-load.
- Text UI tiếng Việt, có dấu. Touch target ≥ 44px. Dark-first theo `docs/adr/0012-ui-design-language.md`.
- Conventional commits. Nhánh `feat/*`, `fix/*`; PR theo `.github/pull_request_template.md`.
