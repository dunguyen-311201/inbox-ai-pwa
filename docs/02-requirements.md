# 02 · Yêu cầu

## Yêu cầu chức năng (FR)
| ID | Yêu cầu | Ưu tiên | Trạng thái |
|---|---|---|---|
| FR-01 | Nhận tin nhắn từ Messenger (webhook Meta), Zalo OA (webhook), TikTok (relay chuẩn hoá) | Must | API ✓ (cần credentials thật) |
| FR-02 | Gom tin theo hội thoại (1 khách × 1 kênh); bỏ qua tin trùng id (idempotent) | Must | ✓ |
| FR-03 | Tự phân loại mỗi tin: loại, ưu tiên, cảm xúc, độ tin cậy, lý do | Must | ✓ |
| FR-04 | Fallback phân loại bằng luật từ khoá khi AI lỗi/không có key | Must | ✓ |
| FR-05 | Gợi ý 3 câu trả lời theo 3 giọng, dựa trên lịch sử + thông tin shop | Must | ✓ |
| FR-06 | Nhân viên chọn/sửa gợi ý và gửi trả lời về đúng kênh | Must | ✓ (gateway mock trong demo) |
| FR-07 | Hộp thư: lọc theo kênh, loại, gấp; tìm kiếm; sắp xếp gấp trước rồi mới nhất | Must | ✓ |
| FR-08 | Đếm chưa đọc; mở hội thoại thì đánh dấu đã đọc | Must | ✓ |
| FR-09 | Chế độ Lướt: xử lý tuần tự từng tin, tự soạn gợi ý, gửi & sang tin kế, lưu trữ | Should | ✓ |
| FR-10 | Dashboard: gấp, chưa đọc, đã trả lời, theo kênh, theo loại | Should | ✓ |
| FR-11 | Cài đặt: chế độ AI, model, API key (BYOK), địa chỉ API, thông tin cửa hàng | Must | ✓ |
| FR-12 | Lưu trữ hội thoại (ẩn khỏi hộp thư) | Should | ✓ |
| FR-13 | Đăng nhập, nhiều nhân viên, phân quyền | Could (GĐ2) | ADR-0009 |
| FR-14 | Thông báo đẩy khi có tin gấp | Could (GĐ2) | ADR-0009 |
| FR-15 | Gửi/nhận ảnh | Could (GĐ2) | ADR-0009 |
| FR-16 | Gói thuê bao, thanh toán | Won't (GĐ3) | ADR-0009 |

## Yêu cầu phi chức năng (NFR)
| ID | Hạng mục | Tiêu chí đo được |
|---|---|---|
| NFR-PERF-1 | Tải lần đầu | JS ban đầu ≤ 100 kB gzip (hiện ~80 kB); SDK Claude lazy-load |
| NFR-PERF-2 | Phân loại | p95 < 4 s với Claude (effort low); < 50 ms với luật |
| NFR-PERF-3 | Gợi ý | p95 < 8 s; UI hiển thị trạng thái "đang soạn" |
| NFR-AVL-1 | Chịu lỗi AI | API Claude lỗi/refusal → fallback, không mất tin, có toast báo |
| NFR-AVL-2 | Offline | App shell chạy offline (service worker); demo mode hoạt động không mạng |
| NFR-SEC-1 | Bí mật | Key chỉ ở env/secret manager (Vercel/Doppler); không commit, không log |
| NFR-SEC-2 | Lạm dụng | Rate limit endpoint AI theo IP (mặc định 30/phút) |
| NFR-SEC-3 | Webhook | Verify token Messenger; validate payload bằng zod; idempotent |
| NFR-SEC-4 | Prompt injection | Nội dung khách đặt trong thẻ `<message>`/`<conversation>`; output bị ép schema |
| NFR-PRIV-1 | Dữ liệu cá nhân | Không log nội dung tin; GĐ2: mã hoá at-rest, xoá sau N ngày (Nghị định 13/2023) |
| NFR-UX-1 | Mobile | Hoạt động từ 360 px; touch target ≥ 44 px; một tay ở chế độ Lướt |
| NFR-UX-2 | Ngôn ngữ | Giao diện tiếng Việt; AI xử lý tiếng Việt không dấu |
| NFR-A11Y | Truy cập | Nút thật (`button`), aria-label cho icon, tương phản ≥ 4.5:1 |
| NFR-MAINT-1 | Kiến trúc | Core không phụ thuộc framework; coverage domain ≥ 90% |
| NFR-MAINT-2 | Chất lượng | CI: lint, typecheck, unit, build, e2e mobile+desktop phải xanh trước merge |
| NFR-COST-1 | Chi phí | Model cấu hình được; mặc định effort low; fallback miễn phí |
| NFR-PORT | Triển khai | Chạy được trên Vercel (serverless) và container (Railway/Docker) |

## Ràng buộc nền tảng
- **Messenger**: Page + Meta App, quyền `pages_messaging` (App Review); chỉ trả lời trong cửa sổ 24 h (policy).
- **Zalo OA**: OA đã xác thực, app trên developers.zalo.me; tin "tư vấn" (CS) trong 48 h sau khi user nhắn.
- **TikTok**: không có API DM công khai; tin nhắn TikTok Shop chỉ cho đối tác được duyệt → relay chuẩn hoá.
