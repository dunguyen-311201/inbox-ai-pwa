# 04 · Thiết kế chi tiết (LLD)

## Cấu trúc mã
```
packages/core/src
  domain/        channel.ts · classification.ts · reply-suggestion.ts · message.ts · conversation.ts · events.ts · errors.ts
  application/   ports.ts · receive-incoming-message.ts · generate-reply-suggestions.ts · send-reply.ts
                 list-inbox.ts · get-inbox-stats.ts · archive-conversation.ts
packages/adapters/src
  classifiers/rule-based-classifier.ts   suggesters/template-reply-suggester.ts   fallback.ts
  claude/ (entry riêng "@inbox/adapters/claude")  client.ts · models.ts · prompts.ts · schemas.ts
          claude-classifier.ts · claude-reply-suggester.ts
  channels/ messenger.ts · zalo.ts · tiktok.ts · gateways.ts
  persistence/ in-memory-repository.ts · key-value-repository.ts
  seed.ts · ids.ts · text.ts
apps/api/src   app.ts (routes) · config.ts (composition root) · rate-limit.ts · server.ts · vercel.ts
apps/web/src   App.tsx · useInbox.ts · services/{container,settings,http-adapters}.ts · components/*
```

## Mô hình domain (ngôn ngữ chung)
| Thuật ngữ | Identifier | Loại | Ghi chú |
|---|---|---|---|
| Kênh | `Channel` | Enum VO | `tiktok` · `messenger` · `zalo` |
| Hội thoại | `Conversation` | **Aggregate root** | 1 khách × 1 kênh |
| Khách | `Customer` | VO | `externalId` (PSID/Zalo user id/TikTok uid) |
| Tin nhắn | `Message` | Entity trong aggregate | `inbound` / `outbound` |
| Phân loại | `Classification` | VO bất biến | category, priority, sentiment, confidence∈[0,1], source, reason |
| Gợi ý trả lời | `ReplySuggestion` | VO | text 1..1000 ký tự, tone |
| Gấp | `Classification.isUrgent()` | Business rule | priority high, hoặc khiếu nại tiêu cực; spam không bao giờ gấp |

```mermaid
classDiagram
  class Conversation {
    +id
    +channel: Channel
    +customer: Customer
    +status: open|replied|archived
    +unreadCount
    +messages: Message[]
    +classification: Classification?
    +suggestions: ReplySuggestion[]
    +receiveCustomerMessage(id,text,sentAt)
    +classify(c)
    +attachSuggestions(s[])
    +reply(id,text,sentAt)
    +markRead()
    +archive()
    +pullEvents(): DomainEvent[]
    +toSnapshot() / fromSnapshot()
  }
  class Classification { +category +priority +sentiment +confidence +source +reason +isUrgent() }
  class ReplySuggestion { +text +tone }
  Conversation "1" *-- "many" Message
  Conversation o-- Classification
  Conversation o-- "0..3" ReplySuggestion
```

### Invariant & quy tắc
- Tin rỗng bị từ chối; tin trùng `id` bị bỏ qua (webhook giao lặp).
- Tin mới của khách: `unread++`, trạng thái về `open`, xoá gợi ý cũ (không còn đúng ngữ cảnh).
- `reply` cấm khi `archived`; sau khi trả lời: `replied`, `unread=0`, xoá gợi ý.
- Domain events: `MessageReceived`, `ConversationClassified`, `ReplySent`, `ConversationArchived`
  (GĐ2: phát lên Redis stream để worker/push notification tiêu thụ).

## Ports
| Port | Hiện thực | Ghi chú |
|---|---|---|
| `ConversationRepository` | InMemory, KeyValue(localStorage) · GĐ2: Postgres (Prisma/Drizzle) | Lưu snapshot |
| `MessageClassifier` | Claude, RuleBased, Http, Fallback | |
| `ReplySuggester` | Claude, Template, Http, Fallback | |
| `ChannelGateway` | Messenger, Zalo, Mock, Composite | TikTok: relay |
| `Clock`, `IdGenerator` | System, Random | Test dùng fake |

## Thiết kế AI (Claude)
- API: `client.messages.parse({ model, system, messages, output_config: { effort: "low", format: zodOutputFormat(Schema) } })`.
- **Phân loại** — schema `{category, priority, sentiment, confidence, reason}`; system prompt mô tả taxonomy
  tiếng Việt, quy tắc ưu tiên; nội dung khách trong `<message>`, ngữ cảnh trước trong `<previous_messages>`.
- **Gợi ý** — schema `{suggestions: [{text, tone}]}`; system prompt cấm bịa giá/tồn kho/mã vận đơn/chính sách
  ngoài `<business_context>`, cấm xin OTP/mật khẩu, ≤ 400 ký tự, đúng 3 giọng.
- `stop_reason === "refusal"` hoặc schema sai → ném lỗi → Fallback xử lý.
- Lịch sử gửi lên tối đa 12 tin gần nhất (cắt chi phí).
- Model: mặc định `claude-opus-5-5`; có thể chọn `claude-sonnet-5-5` / `claude-haiku-5-5` (ADR-0003).

## API HTTP (apps/api, prefix `/api`)
| Method & path | Body / Query | Trả về |
|---|---|---|
| `GET /health` | – | `{ok, ai, model}` |
| `POST /classify` | `{text, channel, history?}` | `ClassificationProps` |
| `POST /suggest` | `{channel, customer, history[1..50], classification|null, businessContext?}` | `{suggestions[]}` |
| `GET /webhooks/messenger` | `hub.mode, hub.verify_token, hub.challenge` | challenge / 403 |
| `POST /webhooks/messenger` | Meta payload | `{received:n}` |
| `POST /webhooks/zalo` | Zalo OA event | `{received:n}` |
| `POST /webhooks/tiktok` | Relay `TikTokRelayPayload` | `{received:n}` |
| `GET /conversations` | – | `{conversations[]}` |
| `POST /conversations/:id/suggestions` | – | `{suggestions[]}` |
| `POST /conversations/:id/reply` | `{text}` | conversation |

Lỗi: 400 `invalid_body` (zod issues), 404 not found, 429 `rate_limited`, 500 `internal_error`.

## Web (PWA)
- `container.ts` chọn adapter theo `Settings.mode`; SDK Claude chỉ `import()` khi chọn "Claude trực tiếp".
- `useInbox` là application service phía UI: gọi use case, refresh danh sách/thống kê, quản lý hàng đợi Lướt.
- Service worker: cache app shell, cache-first cho asset, **không cache `/api`**.
- Lần đầu mở: gọi `/api/health`; nếu server có key → tự chuyển sang chế độ "Claude qua server".

## Bảo mật
- Rate limit cửa sổ cố định theo `x-forwarded-for` (GĐ2: Redis `INCR` + TTL để chạy nhiều instance).
- CORS whitelist `CORS_ORIGINS`. Messenger verify token. GĐ2: kiểm chữ ký `X-Hub-Signature-256`, Zalo `mac`.
- BYOK chỉ lưu localStorage máy người dùng, cảnh báo không dùng trên máy chung.
