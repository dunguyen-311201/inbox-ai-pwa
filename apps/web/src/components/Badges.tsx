import {
  CATEGORY_LABELS,
  type Category,
  CHANNEL_LABELS,
  type Channel,
  type Priority,
  type Sentiment,
} from "@inbox/core";

export function ChannelBadge({ channel }: { channel: Channel }) {
  return <span className={`badge ch-${channel}`}>{CHANNEL_LABELS[channel]}</span>;
}

export function CategoryBadge({ category }: { category: Category }) {
  return <span className={`badge cat cat-${category}`}>{CATEGORY_LABELS[category]}</span>;
}

const PRIORITY_LABELS: Record<Priority, string> = {
  high: "Ưu tiên cao",
  medium: "Trung bình",
  low: "Thấp",
};
const SENTIMENT_LABELS: Record<Sentiment, string> = {
  positive: "😊 Tích cực",
  neutral: "😐 Trung tính",
  negative: "😠 Tiêu cực",
};

export function PriorityBadge({ priority }: { priority: Priority }) {
  return <span className={`badge pri-${priority}`}>{PRIORITY_LABELS[priority]}</span>;
}

export function SentimentLabel({ sentiment }: { sentiment: Sentiment }) {
  return <span className="muted">{SENTIMENT_LABELS[sentiment]}</span>;
}
