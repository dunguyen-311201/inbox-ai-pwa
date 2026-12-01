# ADR-0009: Đăng nhập Clerk, thanh toán Stripe, ảnh Cloudinary, push Firebase FCM

- Trạng thái: Đề xuất (GĐ2–3) · Ngày: 2026-12-01

| Nhu cầu | Chọn | Lý do | Thay thế |
|---|---|---|---|
| Đăng nhập, nhiều nhân viên, tổ chức (shop) | **Clerk** (Organizations) | Người dùng quen; SDK React; JWT verify ở API | Firebase Auth |
| Thu phí SaaS | **Stripe** Billing + Checkout | Người dùng quen; webhook chuẩn | Thanh toán nội địa (PayOS/VNPay) cho khách VN — thêm sau |
| Ảnh đính kèm (khách gửi ảnh lỗi) | **Cloudinary** | Upload trực tiếp, resize, CDN | S3/R2 |
| Thông báo tin gấp | **Firebase Cloud Messaging** (Web Push) | Miễn phí, hỗ trợ PWA iOS 16.4+ | Web Push VAPID tự host |

Tích hợp theo ports: `AuthContext` (API guard), `BillingGateway`, `MediaStorage`, `Notifier` — core không biết nhà cung cấp.
