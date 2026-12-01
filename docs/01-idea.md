# 01 · Ý tưởng sản phẩm — Inbox AI

## Vấn đề
Shop online nhỏ tại Việt Nam bán đồng thời trên **TikTok Shop, Facebook Messenger và Zalo OA**.
Tin nhắn đến từ ba app khác nhau, giờ cao điểm (sau livestream) có hàng trăm tin. Hậu quả:
- Bỏ sót tin quan trọng (khiếu nại, khách đã chuyển khoản), trả lời chậm → mất đơn, bị đánh giá xấu.
- Nhân viên trả lời lặp lại cùng một nội dung (size, phí ship, tình trạng đơn).
- Chủ shop không biết khách đang hỏi gì nhiều nhất.

## Giải pháp
Một **PWA cài lên điện thoại** gom tin từ 3 kênh vào một hộp thư, rồi:
1. **Tự phân loại** từng tin (đặt hàng, hỏi sản phẩm, vận chuyển, thanh toán, khiếu nại, khen, chào hỏi, spam, khác)
   kèm mức ưu tiên, cảm xúc và độ tin cậy, bằng Claude (có bộ luật dự phòng chạy offline).
2. **Gợi ý 3 câu trả lời** (thân thiện / lịch sự / ngắn gọn) dựa trên lịch sử hội thoại và *thông tin cửa hàng*
   (chính sách ship, đổi trả…). Nhân viên chạm để chọn, sửa nếu cần, gửi.
3. **Chế độ Lướt** (cảm hứng TikTok): xử lý từng tin toàn màn hình bằng một tay — đọc → chạm gợi ý → gửi → tin kế.
4. **Nhịp shop**: dashboard số tin gấp, phân bổ theo kênh và loại câu hỏi.

## Người dùng (persona)
| Persona | Nhu cầu | Thành công khi |
|---|---|---|
| Chủ shop (Lan Anh, 28t) | Trả lời trên điện thoại khi đang livestream/đóng hàng | Không sót tin gấp; trả lời < 5 phút |
| Nhân viên CSKH | Trả lời nhanh, đúng chính sách | Ít gõ phím; câu trả lời nhất quán |
| Quản lý | Hiểu khách hỏi gì | Thấy xu hướng theo kênh/loại |

## Giá trị khác biệt
- Mobile-first, một tay, offline-first (PWA) — không cần mở 3 app.
- AI hiểu tiếng Việt không dấu, teen-code; **không bịa** giá/tồn kho (prompt có ràng buộc).
- Người luôn duyệt trước khi gửi (human-in-the-loop) → an toàn cho thương hiệu.

## Phạm vi MVP (demo)
- PWA 4 màn hình: Hộp thư, Lướt, Hội thoại, Nhịp shop + Cài đặt AI.
- 3 chế độ AI: Demo (luật + mẫu), Claude qua server, Claude trực tiếp (BYOK).
- API: classify, suggest, webhook Messenger/Zalo/TikTok-relay, inbox phía server.
- Dữ liệu mẫu 12 hội thoại; nút "Mô phỏng tin" để demo luồng realtime.

## Lộ trình
| Giai đoạn | Nội dung |
|---|---|
| 1 · Demo (hiện tại) | PWA + API serverless trên Vercel, dữ liệu trên trình duyệt |
| 2 · Pilot 1 shop | Kết nối Messenger + Zalo OA thật; NestJS + Postgres + Redis trên Railway; Clerk đăng nhập; FCM push |
| 3 · SaaS | Đa shop (multi-tenant), Stripe gói thuê bao, Cloudinary ảnh, phân quyền nhân viên, báo cáo |
| 4 · Thông minh hơn | Học từ câu trả lời đã sửa (few-shot theo shop), tự trả lời FAQ có kiểm soát, eval service Python |

## Rủi ro chính
- **Quyền API nền tảng**: Messenger cần App Review; Zalo OA cần xác thực; TikTok không có DM API công khai (ADR-0005).
- **Chi phí AI**: giới hạn tần suất, chọn model theo chi phí (Haiku/Sonnet/Opus), cache (ADR-0003).
- **Quyền riêng tư**: tin nhắn khách là dữ liệu cá nhân → mã hoá, thời hạn lưu, không log nội dung (NFR-SEC).
