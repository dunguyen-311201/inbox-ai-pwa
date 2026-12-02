import type { Conversation } from "@inbox/core";
import { timeAgo } from "../format";
import { Avatar, CategoryBadge } from "./Badges";
import { Icon } from "./Icons";

interface Props {
  conversations: Conversation[];
  selectedId?: string | undefined;
  onOpen: (id: string) => void;
}

/** Stories-style row of conversations waiting for an answer. */
export function WaitingRow({ conversations, onOpen, onFocus }: Props & { onFocus: () => void }) {
  const waiting = conversations.filter(
    (c) => c.status === "open" && c.classification?.category !== "spam",
  );
  if (waiting.length === 0) return null;
  return (
    <section className="waiting" aria-label="Đang chờ trả lời">
      <div className="waiting-head">
        <span className="section-label">Đang chờ · {waiting.length}</span>
        <button type="button" className="link" onClick={onFocus}>
          Lướt xử lý →
        </button>
      </div>
      <div className="waiting-row">
        {waiting.slice(0, 12).map((c) => (
          <button
            type="button"
            key={c.id}
            className={`story ring-${c.channel}`}
            onClick={() => onOpen(c.id)}
          >
            <span className="story-ring">
              <Avatar name={c.customer.displayName} channel={c.channel} size="lg" />
              {c.classification?.isUrgent() && <span className="hot">GẤP</span>}
            </span>
            <span className="story-name">{c.customer.displayName.split(" ").at(-1)}</span>
          </button>
        ))}
      </div>
    </section>
  );
}

export function ConversationList({ conversations, selectedId, onOpen }: Props) {
  if (conversations.length === 0) {
    return <p className="empty">Không có hội thoại nào khớp bộ lọc.</p>;
  }
  return (
    <ul className="conv-list">
      {conversations.map((c) => {
        const last = c.messages.at(-1);
        return (
          <li key={c.id}>
            <button
              type="button"
              className={`conv ${selectedId === c.id ? "active" : ""} ${c.unreadCount ? "unread" : ""}`}
              onClick={() => onOpen(c.id)}
            >
              <Avatar name={c.customer.displayName} channel={c.channel} />
              <span className="conv-body">
                <span className="conv-top">
                  <span className="name">{c.customer.displayName}</span>
                  <time>{timeAgo(c.lastMessageAt)}</time>
                </span>
                <span className="preview">
                  {last?.direction === "outbound"
                    ? last.sentBy === "bot"
                      ? "Bot: "
                      : "Bạn: "
                    : ""}
                  {last?.text}
                </span>
                <span className="conv-tags">
                  {c.classification?.isUrgent() && <span className="tag hot">GẤP</span>}
                  {c.classification && <CategoryBadge category={c.classification.category} />}
                  {c.handoff && <span className="tag hot">Cần nhân viên</span>}
                  {c.status === "replied" && <span className="tag ok">Đã trả lời</span>}
                  {c.suggestions.length > 0 && (
                    <span className="ai-ready">
                      <Icon.Sparkle size={12} /> {c.suggestions.length} gợi ý
                    </span>
                  )}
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
