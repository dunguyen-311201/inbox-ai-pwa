# ADR-0001: Ghi lại quyết định kiến trúc bằng ADR

- Trạng thái: Chấp nhận · Ngày: 2026-12-01

## Bối cảnh
Dự án phát triển nhanh với AI agent; lý do của các lựa chọn dễ bị mất.
## Quyết định
Mỗi quyết định ảnh hưởng cấu trúc, công nghệ, chi phí hoặc bảo mật được ghi thành một ADR ngắn trong `docs/adr/`,
đánh số tăng dần, không sửa nội dung ADR đã chấp nhận (chỉ thay thế bằng ADR mới). Lệnh agent: `/adr`.
## Hệ quả
Agent và người mới đọc ADR trước khi đề xuất thay đổi lớn.
