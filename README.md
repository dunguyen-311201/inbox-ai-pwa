# Inbox AI

PWA hộp thư hợp nhất **TikTok · Messenger · Zalo** cho shop online: tự **phân loại** tin nhắn và **gợi ý trả lời**
bằng Claude. Chạy trên điện thoại, cài như app, dùng được offline ở chế độ demo.

- **Hộp thư**: thư mục theo kênh, hàng "Đang chờ", lọc theo loại/gấp, tìm kiếm.
- **Lướt**: xử lý từng tin toàn màn hình, chạm gợi ý → gửi → tin kế (một tay).
- **Hội thoại**: thẻ phân loại AI (loại, ưu tiên, cảm xúc, độ tin cậy, lý do) + 3 gợi ý (thân thiện/lịch sự/ngắn gọn).
- **Nhịp shop**: dashboard tin gấp, theo kênh, theo loại câu hỏi.

## Chạy nhanh
```bash
npm ci
npm run dev            # PWA: http://localhost:5173 (chế độ demo, không cần key)
# AI thật qua server:
ANTHROPIC_API_KEY=sk-ant-... npm run dev:api   # API :8787, web tự proxy /api
```
Hoặc mở Cài đặt trong app → "Claude trực tiếp" → dán key (chỉ lưu trên máy bạn).

## Chatbot FAQ (demo Aura Clinic)
Tab **Chatbot**: bật tự trả lời, thử câu hỏi, sửa bộ FAQ mẫu của phòng khám da liễu (giá, địa chỉ,
giờ… để ô `[[...]]` cho phòng khám điền). Tin Messenger khớp FAQ được trả lời ngay kèm nút gợi ý
câu hỏi liên quan; câu hỏi lặp lại lấy từ cache Redis, không gọi lại AI; biến chứng, câu hỏi y khoa,
mặc cả giá được chuyển nhân viên. Xem [ADR-0015](docs/adr/0015-faq-chatbot-auto-reply.md).

## Kiểm thử
```bash
npm test           # unit + contract (Vitest, ~70 test)
npm run test:e2e   # Playwright mobile + desktop
npm run ci         # lint + typecheck + test + build
```

## Triển khai
Vercel: Import repo → thêm một key AI (`ANTHROPIC_API_KEY`, `GEMINI_API_KEY` hoặc `OPENAI_API_KEY`) → Deploy. Docker/Railway, Doppler, kết nối kênh thật:
xem [docs/05-deployment.md](docs/05-deployment.md).

## Tài liệu
| | |
|---|---|
| [01 Ý tưởng](docs/01-idea.md) | Vấn đề, persona, phạm vi, lộ trình |
| [02 Yêu cầu](docs/02-requirements.md) | FR / NFR có ID và trạng thái |
| [03 HLD](docs/03-hld.md) | C4 context/container, hexagonal, luồng |
| [04 LLD](docs/04-lld.md) | Domain model, ports, prompt, API |
| [05 Triển khai](docs/05-deployment.md) | Vercel, Docker Hub, Railway, Doppler, kênh |
| [06 Kiểm thử](docs/06-testing.md) | TDD, kim tự tháp test |
| [07 Quy trình AI agent](docs/07-vibe-coding-workflow.md) | Quy trình vibe coding chuẩn |
| [ADR](docs/adr/README.md) | 12 quyết định kiến trúc |

## Cấu trúc
```
packages/core       domain + use case (DDD, không phụ thuộc framework)
packages/adapters   Claude, luật dự phòng, kênh (Messenger/Zalo/TikTok), repository
apps/api            Hono API (Vercel function / Docker)
apps/web            React PWA (Vite)
e2e/                Playwright
.claude/            agents, commands, settings cho Claude Code
```
