import {
  CATEGORIES,
  CATEGORY_LABELS,
  CHANNEL_LABELS,
  CHANNELS,
  type InboxStats,
} from "@inbox/core";

interface Props {
  stats: InboxStats | null;
  onFocus: () => void;
}

/** "Nhịp shop": bento dashboard. */
export function PulseView({ stats, onFocus }: Props) {
  const total = stats?.total ?? 0;
  return (
    <section className="pulse" aria-label="Nhịp shop">
      <header className="page-head">
        <span className="eyebrow">Hôm nay</span>
        <h1>Nhịp shop</h1>
      </header>
      <div className="bento">
        <div className="tile hero">
          <div>
            <span className="tile-label">Cần xử lý gấp</span>
            <strong className="tile-big">{stats?.urgent ?? 0}</strong>
            <span className="tile-sub">trên {total} hội thoại đang mở</span>
          </div>
          <button type="button" className="btn-dark" onClick={onFocus}>
            Lướt ngay
          </button>
        </div>
        <div className="tile">
          <span className="tile-label">Chưa đọc</span>
          <strong className="tile-num">{stats?.unread ?? 0}</strong>
        </div>
        <div className="tile">
          <span className="tile-label">Đã trả lời</span>
          <strong className="tile-num">{stats?.replied ?? 0}</strong>
        </div>
      </div>

      <h2 className="section-label">Theo kênh</h2>
      <div className="channel-bar" aria-hidden>
        {CHANNELS.map((c) => (
          <span key={c} className={`seg seg-${c}`} style={{ flexGrow: stats?.byChannel[c] ?? 0 }} />
        ))}
      </div>
      <div className="channel-legend">
        {CHANNELS.map((c) => (
          <span key={c} className={`ch-badge ch-${c}`}>
            <span className="ch-dot" />
            {CHANNEL_LABELS[c]} {stats?.byChannel[c] ?? 0}
          </span>
        ))}
      </div>

      <h2 className="section-label">Khách đang hỏi gì</h2>
      <div className="cat-grid">
        {CATEGORIES.filter((c) => (stats?.byCategory[c] ?? 0) > 0).map((c) => (
          <div key={c} className={`cat-tile cat-${c}`}>
            <strong>{stats?.byCategory[c]}</strong>
            <span>{CATEGORY_LABELS[c]}</span>
          </div>
        ))}
      </div>
    </section>
  );
}

/** Compact counters shown on the inbox header. */
export function StatsBar({ stats }: { stats: InboxStats | null }) {
  const items = [
    { label: "Chưa đọc", value: stats?.unread ?? 0, tone: "unread" },
    { label: "Cần xử lý gấp", value: stats?.urgent ?? 0, tone: "urgent" },
    { label: "Đã trả lời", value: stats?.replied ?? 0, tone: "replied" },
  ];
  return (
    <section className="stats" aria-label="Thống kê">
      {items.map((i) => (
        <div key={i.label} className={`stat stat-${i.tone}`}>
          <strong>{i.value}</strong>
          <span>{i.label}</span>
        </div>
      ))}
    </section>
  );
}
