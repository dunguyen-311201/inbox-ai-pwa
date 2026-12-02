# ADR-0015: Chatbot FAQ tự trả lời, cache câu trả lời trên Redis, chuyển nhân viên

- Trạng thái: Chấp nhận
- Ngày: 2026-12-02

## Bối cảnh
Demo cho phòng khám da liễu / thẩm mỹ "Aura Clinic" (Luồng 2 trong tài liệu thiết kế Marketing
Automation): khách nhắn Messenger cần được trả lời ngay 24/7, nhưng AI chỉ được trả lời từ nội dung
phòng khám đã duyệt, không chẩn đoán, không hứa kết quả, và phải chuyển người thật khi có biến chứng,
phàn nàn, câu hỏi y khoa/thuốc, mặc cả giá hoặc khách hỏi lại cùng một ý. Gọi LLM cho mỗi tin nhắn
tốn tiền và chậm, mà phần lớn câu hỏi lặp lại (giờ mở cửa, địa chỉ, giá).

## Các phương án
1. LLM sinh câu trả lời tự do (RAG): linh hoạt nhưng có thể bịa giá, nói sai chuyên môn.
2. Chỉ so khớp từ khóa: rẻ, an toàn, nhưng hụt các cách hỏi khác.
3. **FAQ đã duyệt + so khớp lai (từ khóa → LLM chỉ chọn id) + cache Redis**: câu gửi khách luôn
   là câu phòng khám viết sẵn; LLM chỉ làm bộ định tuyến.

## Quyết định
Chọn phương án 3.
- Core: value object `FaqEntry` / `FaqKnowledgeBase` (id duy nhất, follow-up tồn tại, nhãn nút
  ≤ 20 ký tự theo giới hạn Messenger), `Conversation.requestHuman()` + tin nhắn `sentBy: "bot"`,
  use case `AutoReplyToCustomer`. Ports mới: `FaqStore`, `FaqMatcher`, `SafetyPolicy`,
  `AutoReplySettingsStore`; `ChannelGateway.send` nhận `quickReplies` tuỳ chọn.
- Thứ tự quyết định: tắt → bỏ qua; đang chờ nhân viên → im lặng; quá cửa sổ trả lời của kênh
  (Messenger 24 h) → bỏ qua; `ClinicSafetyPolicy` thấy rủi ro → chuyển nhân viên (gửi tin giữ chỗ
  một lần); nút gợi ý `FAQ:<id>` → trả lời thẳng; còn lại → matcher.
- Matcher: `CachedFaqMatcher(HybridFaqMatcher(KeywordFaqMatcher, LlmFaqMatcher))`. Khóa cache
  `faq:match:<phiên bản FAQ>:<câu hỏi đã chuẩn hóa>` (bỏ dấu, hoa thường, dấu câu), TTL 7 ngày,
  "không khớp" 1 giờ. Mỗi lần sửa FAQ, phiên bản tăng nên cache cũ tự vô hiệu, không cần xóa hàng loạt.
- Không tự gửi khi độ tin cậy < ngưỡng hoặc câu trả lời còn ô `[[...]]`: câu FAQ được gắn làm
  gợi ý cho nhân viên. Khách hỏi lại đúng FAQ bot vừa trả lời → chuyển nhân viên.
- Sau mỗi câu trả lời, bot gợi ý câu hỏi liên quan: quick replies trên Messenger, danh sách text
  trên kênh không có nút.
- Tự trả lời mặc định TẮT (`AUTO_REPLY_ENABLED`), bật/tắt và sửa FAQ trong app (Chatbot) hoặc
  `PUT /api/faq`, `PUT /api/chatbot/settings`, bảo vệ bằng `ADMIN_TOKEN` khi có đặt.
- FAQ mẫu Aura Clinic nằm ở `packages/adapters/src/faq/aura-clinic-faq.ts`; thông tin thật của
  phòng khám để dạng ô trống.

- Phân loại tin bằng AI cũng được cache (`CachedClassifier`, khóa `cls:<provider-model>:<câu đã chuẩn hóa>`, TTL 7 ngày); chỉ cache kết quả của AI, không cache kết quả dự phòng theo luật.

- Khi chưa chắc (khớp thấp hoặc không khớp), bot hỏi lại một lần "Bạn muốn hỏi về…" với 2–3 câu gần nhất làm nút (`clarify`, mặc định bật, `AUTO_REPLY_CLARIFY=false` để tắt); khách vẫn chưa rõ → chuyển nhân viên (`unclear`).
- FAQ có thể có nút link (`link`), vd "Xem bản đồ" → Google Maps: Messenger gửi button template, kênh khác ghi link trong tin.
- Trước mỗi tin bot, Messenger nhận `mark_seen` + `typing_on` rồi chờ 0,6–2 giây (`ChannelGateway.send({ typing: true })`); lỗi sender action không chặn tin trả lời. Tin nhân viên gửi không có độ trễ này.
- Tin chỉ có ảnh/video/tệp (nhãn `[Hình ảnh]`…) → chuyển nhân viên (`attachment`) kèm tin "đã nhận được hình ảnh", không hỏi lại; `[Sticker]` → bỏ qua. URL ảnh/video/sticker từ webhook được lưu ở `Message.attachments` (chỉ https) để hộp thư hiện trực tiếp; link CDN của Meta/Zalo có thể hết hạn, khi đó app hiện link thay cho xem trước. Nhân viên gửi ảnh (Messenger): app nén ảnh ≤1600 px rồi `POST /api/conversations/:id/image` (≤4 MB), server upload thẳng lên Send API (multipart `filedata`, không cần nơi lưu file) rồi hỏi Graph lấy URL ảnh để hiện trong hộp thư. Zalo/TikTok chưa hỗ trợ (`ChannelGateway.sendImage` tùy chọn). Khách chào lại (`greeting`) không tính là hỏi lại cùng ý.
- Câu hỏi gợi ý sẵn (ice breakers, tối đa 4): `FaqKnowledgeBase.starters()` xếp câu bot đã trả lời nhiều nhất trước, rồi menu của `greeting`, rồi phần còn lại. Admin bấm "Đưa lên Messenger" (`POST /api/chatbot/starters/publish` → Messenger Profile API). Khách bấm → postback `FAQ:<id>`, xử lý như quick reply.

## Hệ quả
- Câu hỏi lặp lại tốn 1 lệnh Redis thay vì 1 lần gọi LLM; câu khớp từ khóa chắc chắn không gọi LLM.
- Câu gửi khách luôn kiểm soát được; rủi ro y khoa đi qua người.
- Phát hiện rủi ro bằng luật từ khóa có thể sót cách viết lạ; LLM matcher được dặn trả "none" cho
  câu y khoa, và ngưỡng tin cậy là lớp chặn thứ hai.
- Provider Claude chưa có `LlmFaqMatcher` (chưa có `StructuredLlm` cho Claude): khi dùng Claude,
  matcher chỉ dùng từ khóa + cache.
- Webhook xử lý đồng bộ (Vercel không chạy nền sau khi trả response); đủ nhanh với từ khóa/cache.

## Khi nào xem lại
Khi FAQ > ~200 câu (cân nhắc embeddings / vector search), khi cần hàng đợi (Upstash QStash) để trả
lời ngoài request webhook, hoặc khi chuyển backend sang NestJS + Postgres (ADR-0006, ADR-0008).
