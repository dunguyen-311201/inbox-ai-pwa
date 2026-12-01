# 07 · Quy trình "vibe coding" chuẩn với AI agent

Mục tiêu: tốc độ của AI nhưng vẫn giữ kỷ luật kỹ thuật. Mỗi thay đổi đi qua 6 bước:

1. **Ý tưởng → Spec**: viết/cập nhật `docs/01-idea.md`, `docs/02-requirements.md` (thêm FR/NFR có ID).
2. **Thiết kế**: mockup UI (canvas Claude Design) → cập nhật HLD/LLD; quyết định quan trọng → ADR (`/adr`).
3. **Test trước**: `/tdd <mô tả>` — agent viết test đỏ, commit `test(...)`.
4. **Hiện thực**: code tối thiểu cho xanh; subagent `domain-modeler` cho core, `adapter-engineer` cho tích hợp.
5. **Review**: subagent `reviewer` kiểm ranh giới DDD, bảo mật, UX mobile; `npm run ci` + `npm run test:e2e`.
6. **Ship**: `/ship` mở PR theo template → CI (lint, typecheck, unit, build, e2e, docker) → merge → Deploy tự động.

## Bộ công cụ agent trong repo
| File | Vai trò |
|---|---|
| `CLAUDE.md`, `AGENTS.md` | Luật dự án cho mọi agent |
| `.claude/settings.json` | Quyền lệnh an toàn, chặn đọc `.env`, hook tự format sau khi sửa file |
| `.claude/agents/*.md` | Subagent: domain-modeler, adapter-engineer, reviewer |
| `.claude/commands/*.md` | Lệnh: `/tdd`, `/adr`, `/new-channel`, `/ship` |
| `.github/workflows/*` | CI/CD |

## Nguyên tắc
- Người duyệt mọi PR; agent không tự merge.
- Mọi bí mật qua env/Doppler; agent không được đọc `.env`.
- Nhỏ và thường xuyên: một PR = một mục tiêu.
