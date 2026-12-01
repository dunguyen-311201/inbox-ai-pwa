import {
  CATEGORY_LABELS,
  type Category,
  CHANNEL_LABELS,
  type Channel,
  type Priority,
  type Sentiment,
} from "@inbox/core";

export function ChannelBadge({ channel }: { channel: Channel }) {
  return (
    <span className={`ch-badge ch-${channel}`}>
      <span className="ch-dot" />
      {CHANNEL_LABELS[channel]}
    </span>
  );
}

export function CategoryBadge({ category }: { category: Category }) {
  return <span className={`tag cat-${category}`}>{CATEGORY_LABELS[category]}</span>;
}

const PRIORITY_LABELS: Record<Priority, string> = {
  high: "Ưu tiên cao",
  medium: "Trung bình",
  low: "Thấp",
};
const SENTIMENT_LABELS: Record<Sentiment, string> = {
  positive: "Tích cực",
  neutral: "Trung tính",
  negative: "Tiêu cực",
};

export function PriorityBadge({ priority }: { priority: Priority }) {
  return <span className={`tag pri-${priority}`}>{PRIORITY_LABELS[priority]}</span>;
}

export function SentimentLabel({ sentiment }: { sentiment: Sentiment }) {
  return <span className={`tag sent-${sentiment}`}>{SENTIMENT_LABELS[sentiment]}</span>;
}

export function Avatar({
  name,
  channel,
  size = "md",
}: {
  name: string;
  channel: Channel;
  size?: "md" | "lg";
}) {
  const words = name
    .replace(/[^\p{L}\p{N} ]/gu, "")
    .trim()
    .split(/\s+/);
  const initial = (words.at(-1)?.[0] ?? "?").toUpperCase();
  return (
    <span className={`avatar av-${channel} av-${size}`} aria-hidden>
      {initial}
      <span className="av-dot" />
    </span>
  );
}
