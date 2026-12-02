import {
  type Conversation,
  HANDOFF_LABELS,
  type MessageAttachment,
  TONE_LABELS,
} from "@inbox/core";
import { useRef, useState } from "react";
import { timeAgo } from "../format";
import { Avatar, CategoryBadge, ChannelBadge, PriorityBadge, SentimentLabel } from "./Badges";
import { Icon } from "./Icons";
import { useChatFeed } from "./useChatFeed";

/** Emojis shops actually use when chatting with customers. */
const EMOJIS = [
  "😊",
  "🙏",
  "❤️",
  "🥰",
  "😍",
  "👍",
  "👋",
  "🤗",
  "😂",
  "😅",
  "😘",
  "🌸",
  "✨",
  "🎉",
  "🎁",
  "💖",
  "🔥",
  "💯",
  "✅",
  "📍",
  "📞",
  "⏰",
  "💬",
  "🌿",
];

const isLabel = (text: string) => /^\[[^\]]+\]$/.test(text.trim());

/** One photo / video / sticker. CDN links expire after a while: fall back to a link. */
function Media({ a }: { a: MessageAttachment }) {
  const [broken, setBroken] = useState(false);
  if (broken || a.type === "file") {
    return (
      <a className="media-link" href={a.url} target="_blank" rel="noopener noreferrer">
        {a.type === "file" ? "Mở tệp đính kèm" : "Mở tệp (xem trước không còn)"}
      </a>
    );
  }
  if (a.type === "video") {
    return (
      // biome-ignore lint/a11y/useMediaCaption: customer videos have no captions
      <video
        className="media"
        src={a.url}
        controls
        preload="metadata"
        onError={() => setBroken(true)}
      />
    );
  }
  if (a.type === "audio") {
    return (
      // biome-ignore lint/a11y/useMediaCaption: voice notes have no captions
      <audio
        className="media-audio"
        src={a.url}
        controls
        preload="none"
        onError={() => setBroken(true)}
      />
    );
  }
  const img = (
    <img
      className={a.type === "sticker" ? "sticker" : "media"}
      src={a.url}
      alt={a.type === "sticker" ? "Sticker" : "Ảnh khách gửi"}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setBroken(true)}
    />
  );
  return a.type === "sticker" ? (
    img
  ) : (
    <a href={a.url} target="_blank" rel="noopener noreferrer">
      {img}
    </a>
  );
}

interface Props {
  conversation: Conversation;
  busy: string | null;
  onBack: () => void;
  onSuggest: () => void;
  onSend: (text: string) => void;
  /** Present when photos can be sent on this conversation's channel. */
  onSendImage?: (file: File) => void;
}

export function AiCard({ conversation: c }: { conversation: Conversation }) {
  const cls = c.classification;
  if (!cls) return null;
  return (
    <div className={`ai-card ${cls.isUrgent() ? "urgent" : ""}`}>
      <div className="ai-card-row">
        {cls.isUrgent() && <span className="tag hot">GẤP</span>}
        <CategoryBadge category={cls.category} />
        <PriorityBadge priority={cls.priority} />
        <SentimentLabel sentiment={cls.sentiment} />
        <span className="conf">{Math.round(cls.confidence * 100)}%</span>
      </div>
      <div className="ai-card-meta">
        {cls.source === "ai" ? (
          <>
            <Icon.Sparkle size={12} /> Claude
          </>
        ) : (
          "Luật từ khoá"
        )}
        {cls.reason ? ` · ${cls.reason}` : ""}
      </div>
    </div>
  );
}

export function ConversationView({
  conversation: c,
  busy,
  onBack,
  onSuggest,
  onSend,
  onSendImage,
}: Props) {
  const [draft, setDraft] = useState("");
  const [showEmoji, setShowEmoji] = useState(false);
  const boxRef = useRef<HTMLTextAreaElement>(null);
  const feed = useChatFeed(c.id, c.messages);

  // Insert at the caret (or replace the selection), then put the caret after the emoji.
  const insertEmoji = (emoji: string) => {
    const box = boxRef.current;
    const start = box?.selectionStart ?? draft.length;
    const end = box?.selectionEnd ?? draft.length;
    const next = draft.slice(0, start) + emoji + draft.slice(end);
    setDraft(next.slice(0, 1000));
    setShowEmoji(false);
    requestAnimationFrame(() => {
      box?.focus();
      box?.setSelectionRange(start + emoji.length, start + emoji.length);
    });
  };

  const send = () => {
    if (!draft.trim()) return;
    onSend(draft.trim());
    setDraft("");
  };

  return (
    <section className="detail" aria-label={`Hội thoại với ${c.customer.displayName}`}>
      <header className="detail-head">
        <button type="button" className="icon-btn back" onClick={onBack} aria-label="Quay lại">
          <Icon.Back />
        </button>
        <Avatar name={c.customer.displayName} channel={c.channel} />
        <div className="detail-title">
          <h2>{c.customer.displayName}</h2>
          <ChannelBadge channel={c.channel} />
        </div>
      </header>

      <AiCard conversation={c} />
      {c.handoff && (
        <p className="handoff-banner" role="status">
          Bot đã chuyển cho nhân viên: {HANDOFF_LABELS[c.handoff.reason]}. Trả lời khách để tiếp
          nhận hội thoại.
        </p>
      )}

      <div className="messages-wrap">
        <div className="messages" ref={feed.listRef} onScroll={feed.onScroll}>
          {feed.visible.map((m) => (
            <div
              key={m.id}
              className={`bubble ${m.direction} ${m.sentBy === "bot" ? "bot" : ""} ${feed.isFresh(m.id) ? "fresh" : ""}`}
            >
              {m.sentBy === "bot" && <span className="by-bot">Bot tự trả lời</span>}
              {m.attachments?.map((a) => (
                <Media key={a.url} a={a} />
              ))}
              {!(m.attachments?.length && isLabel(m.text)) && <p>{m.text}</p>}
              <time>{timeAgo(m.sentAt)}</time>
            </div>
          ))}
          {feed.typing && (
            <div className="typing" role="status" aria-label="Bot đang soạn tin">
              <span className="dot" />
              <span className="dot" />
              <span className="dot" />
            </div>
          )}
        </div>
        {feed.unseen > 0 && (
          <button
            type="button"
            className="new-pill"
            onClick={feed.jumpToLatest}
            aria-label={`${feed.unseen} tin mới, cuộn xuống`}
          >
            ↓ {feed.unseen} tin mới
          </button>
        )}
      </div>

      <div className="composer-area">
        <div className="sugg-head">
          <span className="ai-label">
            <Icon.Sparkle size={14} /> Claude gợi ý
          </span>
          <button
            type="button"
            className="suggest-btn"
            onClick={onSuggest}
            disabled={busy === "suggest" || c.status === "archived"}
          >
            {busy === "suggest"
              ? "Đang soạn…"
              : c.suggestions.length
                ? "Viết lại"
                : "Gợi ý trả lời"}
          </button>
        </div>
        {c.suggestions.length > 0 && (
          <section className="suggestions" aria-label="Gợi ý trả lời">
            {c.suggestions.map((s) => (
              <button
                type="button"
                key={s.tone + s.text}
                className={`suggestion ${draft === s.text ? "on" : ""}`}
                onClick={() => setDraft(s.text)}
              >
                <span className="tone">{TONE_LABELS[s.tone]}</span>
                {s.text}
              </button>
            ))}
          </section>
        )}
        {showEmoji && (
          <fieldset className="emoji-grid" aria-label="Emoji">
            {EMOJIS.map((e) => (
              <button type="button" key={e} aria-label={e} onClick={() => insertEmoji(e)}>
                {e}
              </button>
            ))}
          </fieldset>
        )}
        <div className="composer">
          <button
            type="button"
            className={`emoji-btn ${showEmoji ? "on" : ""}`}
            aria-label="Chèn emoji"
            aria-expanded={showEmoji}
            onClick={() => setShowEmoji((v) => !v)}
          >
            <Icon.Smile />
          </button>
          {onSendImage && (
            <label className={`emoji-btn photo-btn ${busy === "send" ? "busy" : ""}`}>
              <Icon.Image />
              <input
                type="file"
                accept="image/*"
                aria-label="Gửi ảnh"
                disabled={busy === "send" || c.status === "archived"}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  if (f) onSendImage(f);
                }}
              />
            </label>
          )}
          <textarea
            ref={boxRef}
            aria-label="Câu trả lời"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Chọn gợi ý hoặc tự nhập…"
            rows={1}
            maxLength={1000}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) send();
            }}
          />
          <button
            type="button"
            className="send"
            aria-label="Gửi"
            onClick={send}
            disabled={!draft.trim() || busy === "send"}
          >
            <Icon.Send />
          </button>
        </div>
      </div>
    </section>
  );
}
