# 03 · Thiết kế mức cao (HLD)

## Bối cảnh hệ thống (C4 – Context)
```mermaid
flowchart LR
  staff([Chủ shop / Nhân viên<br/>điện thoại]) -- PWA --> app[Inbox AI]
  cust([Khách hàng]) --> tt[TikTok] & fb[Messenger] & zl[Zalo OA]
  fb -- webhook --> app
  zl -- webhook --> app
  tt -- relay/partner --> app
  app -- Send API --> fb & zl
  app -- Messages API --> claude[(Claude API)]
```

## Container (C4 – Container)
```mermaid
flowchart TB
  subgraph Client["Điện thoại / trình duyệt"]
    pwa["PWA (React + Vite)<br/>Service Worker, localStorage"]
  end
  subgraph Vercel["Vercel (GĐ1)"]
    static["Static assets (CDN)"]
    fn["/api function (Hono)"]
  end
  subgraph Railway["Railway (GĐ2)"]
    nest["API NestJS (container từ Docker Hub)"]
    worker["Worker (BullMQ)"]
    pg[(Postgres)]
    redis[(Redis)]
  end
  pwa --> static
  pwa -- /api/classify, /api/suggest --> fn
  fn --> claude[(Claude API)]
  meta[Meta/Zalo webhooks] -.GĐ2.-> nest --> redis --> worker --> claude
  worker --> pg
```

## Kiến trúc phần mềm: Hexagonal + DDD
```mermaid
flowchart LR
  subgraph Driving["Driving adapters"]
    web[apps/web UI]
    http[apps/api Hono routes]
    wh[Webhook mappers]
  end
  subgraph Core["packages/core"]
    uc[Use cases<br/>Receive · Suggest · Send · List · Stats · Archive]
    dm[Domain<br/>Conversation · Classification · ReplySuggestion]
    ports{{Ports}}
  end
  subgraph Driven["Driven adapters (packages/adapters)"]
    cl[Claude classifier/suggester]
    rb[Rule-based / templates]
    fb[Fallback decorators]
    repo[Repositories]
    gw[Channel gateways]
  end
  web & http & wh --> uc --> dm
  uc --> ports
  ports -.-> fb --> cl & rb
  ports -.-> repo & gw
```

## Luồng chính
### Tin đến → phân loại
```mermaid
sequenceDiagram
  participant P as Nền tảng (Zalo)
  participant A as API /webhooks/zalo
  participant M as parseZaloWebhook (ACL)
  participant U as ReceiveIncomingMessage
  participant C as FallbackClassifier
  participant R as Repository
  P->>A: POST event user_send_text
  A->>M: payload
  M-->>A: IncomingMessage[]
  A->>U: execute(msg)
  U->>R: findByChannelCustomer
  U->>U: conversation.receiveCustomerMessage (idempotent)
  U->>C: classify(text, history)
  C-->>U: Classification (ai | rules)
  U->>R: save
  A-->>P: 200 {received:1}
```
### Gợi ý & gửi
PWA → `GenerateReplySuggestions` → `ReplySuggester` (Claude, fallback template) → 3 gợi ý gắn vào aggregate →
nhân viên chọn/sửa → `SendReply` → `ChannelGateway` (Messenger Send API / Zalo CS API) → aggregate `replied`.

## Chế độ triển khai
| Chế độ | Phân loại & gợi ý | Lưu trữ | Dùng khi |
|---|---|---|---|
| Demo | Luật + mẫu câu, trong trình duyệt | localStorage | Trình diễn, offline |
| Claude qua server | `/api/classify`, `/api/suggest` (key ở server) | localStorage | Demo có AI thật, GĐ1 |
| Claude trực tiếp | SDK trong trình duyệt, key của người dùng | localStorage | Thử nhanh cá nhân |
| Server inbox (GĐ2) | Worker + webhook | Postgres + Redis | Kết nối kênh thật |

## Thuộc tính chất lượng → quyết định
| Thuộc tính | Cơ chế | ADR |
|---|---|---|
| Thay đổi được | Hexagonal, core thuần | 0002 |
| Chịu lỗi AI | Fallback decorator, structured output | 0003 |
| Mobile/offline | PWA, SW, lazy SDK | 0004, 0012 |
| Bảo mật bí mật | Env/Doppler, server mode, rate limit | 0007 |
| Mở rộng | Hàng đợi Redis, NestJS trên Railway | 0006, 0008 |
