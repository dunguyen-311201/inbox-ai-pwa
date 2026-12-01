import { CHANNEL_LABELS, type Conversation, TONE_LABELS } from "@inbox/core";
import { useEffect, useState } from "react";
import { timeAgo } from "../format";
import { Avatar } from "./Badges";
import { AiCard } from "./ConversationView";
import { Icon } from "./Icons";

interface Props {
  queue: Conversation[];
  index: number;
  busy: string | null;
  onIndex: (i: number) => void;
  onClose: () => void;
  onOpen: (id: string) => void;
  onSuggest: (id: string) => void;
  onSend: (id: string, text: string) => void;
  onArchive: (id: string) => void;
}

/** TikTok-style one-message-per-screen triage: read → tap a suggestion → send → next. */
export function FocusView(p: Props) {
  const c = p.queue[Math.min(p.index, p.queue.length - 1)];
  const [picked, setPicked] = useState(0);
  const cid = c?.id;
  const needsSuggestions = c ? c.suggestions.length === 0 : false;

  useEffect(() => {
    setPicked(0);
    if (cid && needsSuggestions && p.busy !== "suggest") p.onSuggest(cid);
  }, [cid]);

  if (!c) {
    return (
      <section className="focus empty-focus" aria-label="Lướt xử lý">
        <h2>Hết tin cần xử lý</h2>
        <p>Bạn đã trả lời tất cả. Nghỉ tay chút nhé!</p>
        <button type="button" className="btn-primary" onClick={p.onClose}>
          Về hộp thư
        </button>
      </section>
    );
  }

  const last = c.latestCustomerMessage();
  const chosen = c.suggestions[picked] ?? c.suggestions[0];
  const next = () => p.onIndex(p.index + 1);

  return (
    <section className={`focus glow-${c.channel}`} aria-label="Lướt xử lý">
      <header className="focus-head">
        <button type="button" className="icon-btn ghosty" aria-label="Đóng" onClick={p.onClose}>
          <Icon.Close />
        </button>
        <div
          className="progress"
          role="progressbar"
          aria-label="Tiến độ"
          aria-valuemin={0}
          aria-valuemax={p.queue.length}
          aria-valuenow={p.index + 1}
        >
          {p.queue.slice(0, 12).map((q, i) => (
            <span key={q.id} className={i <= p.index ? "done" : ""} />
          ))}
        </div>
        <span className="focus-count">
          {p.index + 1}/{p.queue.length}
        </span>
      </header>

      <div className="focus-main">
        <div className="focus-content">
          <div className="focus-who">
            <Avatar name={c.customer.displayName} channel={c.channel} size="lg" />
            <div>
              <strong>{c.customer.displayName}</strong>
              <span>
                {CHANNEL_LABELS[c.channel]} · {timeAgo(c.lastMessageAt)}
              </span>
            </div>
          </div>
          <AiCard conversation={c} />
          <p className="focus-quote">“{last?.text}”</p>
        </div>
        <div className="rail">
          <button type="button" onClick={() => p.onOpen(c.id)} aria-label="Mở hội thoại">
            <span>
              <Icon.Inbox />
            </span>
            Mở
          </button>
          <button
            type="button"
            onClick={() => {
              p.onArchive(c.id);
            }}
            aria-label="Lưu trữ"
          >
            <span>
              <Icon.Archive />
            </span>
            Lưu trữ
          </button>
          <button
            type="button"
            onClick={next}
            aria-label="Tin sau"
            disabled={p.index >= p.queue.length - 1}
          >
            <span>
              <Icon.Next />
            </span>
            Tin sau
          </button>
        </div>
      </div>

      <div className="focus-sugg">
        <span className="section-label">
          {p.busy === "suggest" && c.suggestions.length === 0
            ? "Claude đang soạn…"
            : "Chọn một câu trả lời"}
        </span>
        {c.suggestions.map((s, i) => (
          <button
            type="button"
            key={s.tone + s.text}
            className={`suggestion ${i === picked ? "on" : ""}`}
            onClick={() => setPicked(i)}
          >
            <span className="tone">{TONE_LABELS[s.tone]}</span>
            {s.text}
          </button>
        ))}
        <button
          type="button"
          className="btn-primary big"
          disabled={!chosen || p.busy === "send"}
          onClick={() => chosen && p.onSend(c.id, chosen.text)}
        >
          Gửi qua {CHANNEL_LABELS[c.channel]} <Icon.Send />
        </button>
      </div>
    </section>
  );
}
