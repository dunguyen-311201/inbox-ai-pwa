# ADR-0013: Hỗ trợ nhiều nhà cung cấp AI (Claude, Gemini, OpenAI)

- Trạng thái: Chấp nhận
- Ngày: 2026-12-01

## Bối cảnh
Chủ dự án muốn thử app miễn phí hoặc rẻ trước khi nạp credit Claude, và hỏi về Gemini, Copilot, OpenAI.
Kiến trúc hexagonal (ADR-0002) đã tách AI sau hai port `MessageClassifier` và `ReplySuggester`,
nên đổi nhà cung cấp chỉ là thêm adapter và sửa composition root.

## Các phương án
1. **Chỉ Claude** (ADR-0003). Chất lượng tốt nhất, nhưng phải nạp credit mới thử được.
2. **Thêm Gemini.** Gemini API có free tier cho model Flash/Flash-Lite, key lấy ở aistudio.google.com.
   Có structured output bằng JSON Schema.
3. **Thêm OpenAI.** Trả phí, không có free tier. API Chat Completions có `json_schema` strict.
   Cùng định dạng đó, GitHub Models (`https://models.github.ai/inference`) cho dùng thử bằng GitHub token.
4. **GitHub Copilot.** Copilot là sản phẩm cho lập trình viên, không có API công khai để app gọi.
   Lựa chọn gần nhất là GitHub Models, đi qua adapter OpenAI.
5. Dùng SDK của từng hãng hoặc thư viện gộp (Vercel AI SDK, LangChain). Thêm phụ thuộc và kích thước bundle
   cho đúng hai lời gọi HTTP.

## Quyết định
- Thêm port nội bộ `StructuredLlm.generateJson({ system, user, schema })` trong `packages/adapters/src/llm`.
  Hai hiện thực dùng `fetch` thuần, không SDK:
  - `GeminiJsonClient`: `generateContent`, `responseMimeType: application/json` + `responseJsonSchema`.
  - `OpenAiJsonClient`: `chat/completions`, `response_format: json_schema` (strict). `OPENAI_BASE_URL`
    cho phép trỏ sang GitHub Models hoặc endpoint tương thích khác.
- `LlmMessageClassifier` / `LlmReplySuggester` dùng chung prompt và schema zod với adapter Claude.
  Kết quả luôn được zod kiểm tra lại. Lỗi, refusal hoặc sai schema đều rơi về rule-based qua `Fallback*`.
- Adapter Claude giữ nguyên SDK chính thức (ADR-0003), vì có `messages.parse` và `effort`.
- Chọn nhà cung cấp ở composition root (`apps/api/src/config.ts`):
  - Có `AI_PROVIDER` (`claude` | `gemini` | `openai`) thì dùng đúng provider đó. Nếu thiếu key của nó,
    app chạy rule-based, không âm thầm đổi hãng.
  - Không có `AI_PROVIDER` thì lấy provider đầu tiên có key, theo thứ tự Claude → Gemini → OpenAI.
- `/api/health` trả thêm `provider`.
- Chế độ BYOK trên trình duyệt vẫn chỉ hỗ trợ Claude.

## Hệ quả
- Có thể thử miễn phí bằng `GEMINI_API_KEY`. Đổi hãng chỉ cần sửa biến môi trường, không đổi code.
- Chất lượng phân loại và gợi ý khác nhau giữa các model. Cần một bộ eval nhỏ trước khi chọn model
  cho production.
- Tên model và field API của Gemini/OpenAI thay đổi nhanh. Model mặc định chỉ là giá trị khởi đầu,
  ghi đè được bằng `GEMINI_MODEL` / `OPENAI_MODEL`.
- Free tier của Gemini có thể dùng dữ liệu để cải thiện sản phẩm. Không dùng free tier với dữ liệu khách thật.

## Khi nào xem lại
Khi Gemini chuyển hẳn sang Interactions API, khi cần streaming, hoặc khi đã có eval so sánh để chốt một hãng.
