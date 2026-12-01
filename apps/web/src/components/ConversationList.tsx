import type { Conversation } from "@inbox/core";
import { initials, timeAgo } from "../format";
import { CategoryBadge, ChannelBadge } from "./Badges";

interface Props {
  conversations: Conversation[];
  selectedId?: string | undefined;
  onOpen: (id: string) => void;
}

export function ConversationList({ conversations, selectedId, onOpen }: Props) {
  if (conversations.length === 0) {
    return <p className="empty">Không có hội thoại nào khớp bộ lọc.</p>;
  }
  return (
    <ul className="conv-list">
      {conversations.map((c) => {
        const last = c.messages.at(-1);
        const urgent = c.classification?.isUrgent();
        return (
          <li key={c.id}>
            <button
              type="button"
              className={`conv ${selectedId === c.id ? "active" : ""} ${c.unreadCount ? "unread" : ""}`}
              onClick={() => onOpen(c.id)}
            >
              <span className={`avatar av-${c.channel}`} aria-hidden>
                {initials(c.customer.displayName)}
              </span>
              <span className="conv-body">
                <span className="conv-top">
                  <span className="name">
                    {urgent && (
                      <span className="dot" title="Cần xử lý gấp">
                        🔥
                      </span>
                    )}
                    {c.customer.displayName}
                  </span>
                  <time>{timeAgo(c.lastMessageAt)}</time>
                </span>
                <span className="preview">
                  {last?.direction === "outbound" ? "Bạn: " : ""}
                  {last?.text}
                </span>
                <span className="conv-tags">
                  <ChannelBadge channel={c.channel} />
                  {c.classification && <CategoryBadge category={c.classification.category} />}
                  {c.status === "replied" && <span className="badge ok">✓ Đã trả lời</span>}
                  {c.unreadCount > 0 && <span className="count">{c.unreadCount}</span>}
                </span>
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
