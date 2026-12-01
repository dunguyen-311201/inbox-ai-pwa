import { type Conversation, TONE_LABELS } from "@inbox/core";
import { useEffect, useRef, useState } from "react";
import { timeAgo } from "../format";
import { CategoryBadge, ChannelBadge, PriorityBadge, SentimentLabel } from "./Badges";

interface Props {
  conversation: Conversation;
  busy: string | null;
  onBack: () => void;
  onSuggest: () => void;
  onSend: (text: string) => void;
}

export function ConversationView({ conversation: c, busy, onBack, onSuggest, onSend }: Props) {
  const [draft, setDraft] = useState("");
  const endRef = useRef<HTMLDivElement>(null);
  const cls = c.classification;

  // biome-ignore lint/correctness/useExhaustiveDependencies: scroll when message count changes
  useEffect(() => {
    endRef.current?.scrollIntoView?.({ block: "end" });
  }, [c.messages.length]);

  const send = () => {
    if (!draft.trim()) return;
    onSend(draft.trim());
    setDraft("");
  };

  return (
    <section className="detail" aria-label={`Hội thoại với ${c.customer.displayName}`}>
      <header className="detail-head">
        <button type="button" className="icon-btn back" onClick={onBack} aria-label="Quay lại">
          ←
        </button>
        <div>
          <h2>{c.customer.displayName}</h2>
          <ChannelBadge channel={c.channel} />
        </div>
      </header>

      {cls && (
        <div className={`ai-card ${cls.isUrgent() ? "urgent" : ""}`}>
          <div className="ai-card-row">
            <CategoryBadge category={cls.category} />
            <PriorityBadge priority={cls.priority} />
            <SentimentLabel sentiment={cls.sentiment} />
          </div>
          <div className="ai-card-meta">
            {cls.source === "ai" ? "✨ Claude" : "⚙️ Luật"} · độ tin cậy{" "}
            {Math.round(cls.confidence * 100)}%{cls.reason ? ` · ${cls.reason}` : ""}
          </div>
        </div>
      )}

      <div className="messages">
        {c.messages.map((m) => (
          <div key={m.id} className={`bubble ${m.direction}`}>
            <p>{m.text}</p>
            <time>{timeAgo(m.sentAt)}</time>
          </div>
        ))}
        <div ref={endRef} />
      </div>

      <div className="composer-area">
        {c.suggestions.length > 0 ? (
          <div className="suggestions" aria-label="Gợi ý trả lời">
            {c.suggestions.map((s) => (
              <button
                type="button"
                key={s.tone + s.text}
                className="suggestion"
                onClick={() => setDraft(s.text)}
              >
                <span className="tone">{TONE_LABELS[s.tone]}</span>
                {s.text}
              </button>
            ))}
          </div>
        ) : null}
        <button
          type="button"
          className="suggest-btn"
          onClick={onSuggest}
          disabled={busy === "suggest" || c.status === "archived"}
        >
          {busy === "suggest"
            ? "Claude đang soạn…"
            : c.suggestions.length
              ? "↻ Gợi ý khác"
              : "✨ Gợi ý trả lời"}
        </button>
        <div className="composer">
          <textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Chọn gợi ý hoặc tự nhập câu trả lời…"
            rows={2}
            maxLength={1000}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) send();
            }}
          />
          <button
            type="button"
            className="send"
            onClick={send}
            disabled={!draft.trim() || busy === "send"}
          >
            Gửi
          </button>
        </div>
      </div>
    </section>
  );
}
