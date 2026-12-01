# ADR-0003: Claude với structured outputs, model cấu hình được và fallback xác định

- Trạng thái: Chấp nhận · Ngày: 2026-12-01

## Bối cảnh
Cần phân loại ổn định (enum cố định) và gợi ý tiếng Việt tự nhiên; API có thể lỗi, bị giới hạn hoặc từ chối.
## Các phương án
- Prompt tự do + parse JSON thủ công — dễ vỡ.
- Tool use bắt buộc — model mới không hỗ trợ `tool_choice` ép buộc.
- **`messages.parse` + `output_config.format` (zod)** — schema được đảm bảo, type-safe.
## Quyết định
- Dùng `@anthropic-ai/sdk` `messages.parse` + `zodOutputFormat`. Mặc định `claude-opus-5-5`, `effort: "low"`
  (đủ cho phân loại/soạn ngắn, giảm độ trễ). Cho phép đổi sang `claude-sonnet-5-5` hoặc `claude-haiku-5-5`
  bằng `CLAUDE_MODEL` / Cài đặt khi cần tiết kiệm chi phí — đo chất lượng trên eval set trước khi đổi.
- Mọi adapter AI bọc bằng `FallbackClassifier/FallbackSuggester` → luật từ khoá / mẫu câu.
- `stop_reason: "refusal"` hoặc output sai schema = lỗi → fallback.
- Nội dung khách đặt trong thẻ XML; prompt cấm bịa thông tin ngoài `business_context`.
## Hệ quả
+ App luôn trả lời được. + Dễ đổi model. − Fallback kém tinh tế hơn AI (hiển thị nguồn "Luật" để minh bạch).
## Khi nào xem lại
Khi có eval set thật (ADR-0010) hoặc chi phí > ngân sách/tháng; cân nhắc prompt caching cho system prompt dài.
