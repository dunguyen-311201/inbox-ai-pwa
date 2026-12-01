# ADR-0004: PWA bằng React + Vite thay vì Next.js

- Trạng thái: Chấp nhận · Ngày: 2026-12-01

## Bối cảnh
Người dùng quen Next.js. Ứng dụng là công cụ nội bộ sau đăng nhập, dùng chủ yếu trên điện thoại, cần offline
và cài đặt như app. Không cần SEO hay SSR.
## Các phương án
| | Next.js (App Router) | **Vite + React SPA** |
|---|---|---|
| SEO/SSR | Mạnh (không cần ở đây) | Không |
| PWA/offline | Cần plugin, SW phức tạp với RSC | Đơn giản, static + SW |
| Chạy logic AI phía client (demo/BYOK) | Được | Được |
| Deploy | Vercel tối ưu | Bất kỳ CDN, Vercel |
| Độ phức tạp | Cao hơn (server/client boundary) | Thấp |
## Quyết định
Vite + React SPA cho app. Next.js để dành cho **landing page/marketing + trang đăng ký SaaS** ở GĐ3 (nơi SEO quan trọng).
Clerk có SDK React nên không bị ràng buộc bởi lựa chọn này.
## Hệ quả
Bundle ban đầu ~80 kB gzip; SDK Claude lazy-load. Nếu sau này cần SSR cho app, core/adapters vẫn dùng lại nguyên vẹn.
