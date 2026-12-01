# ADR-0010: Chính sách đa ngôn ngữ (polyglot)

- Trạng thái: Chấp nhận · Ngày: 2026-12-01

## Bối cảnh
Với AI agent, viết code bằng nhiều ngôn ngữ rẻ hơn trước, nhưng chi phí vận hành (build, CI, bảo mật, người
bảo trì) vẫn tăng theo số ngôn ngữ.
## Quyết định
- Mặc định **TypeScript** cho toàn bộ sản phẩm (chia sẻ domain giữa web và API).
- Chỉ thêm ngôn ngữ khi có lợi thế rõ, sau một hợp đồng rõ ràng (OpenAPI hoặc event schema), service độc lập:
  - **Python**: service eval/ML — đo độ chính xác phân loại trên tập tin nhắn thật, thử model/prompt, (tuỳ chọn)
    fine-tune classifier nhỏ chạy rẻ cho spam. Ứng viên đầu tiên.
  - **Go/Rust**: gateway webhook throughput cao nếu > vài nghìn tin/giây (chưa cần).
  - Java/PHP/C/C++: không có lợi thế cho bài toán này → không dùng.
- Mỗi service mới cần: Dockerfile, job CI riêng, test hợp đồng, ADR riêng.
## Hệ quả
Giữ hệ thống đơn giản, vẫn mở đường cho Python ở nơi nó mạnh nhất.
