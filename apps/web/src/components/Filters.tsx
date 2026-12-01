import {
  CATEGORIES,
  CATEGORY_LABELS,
  CHANNEL_LABELS,
  CHANNELS,
  type InboxFilter,
  type InboxStats,
} from "@inbox/core";

interface Props {
  filter: InboxFilter;
  stats: InboxStats | null;
  onChange: (f: InboxFilter) => void;
}

export function Filters({ filter, stats, onChange }: Props) {
  return (
    <div className="filters">
      <input
        type="search"
        className="search"
        aria-label="Tìm kiếm"
        placeholder="Tìm theo tên hoặc nội dung…"
        value={filter.search ?? ""}
        onChange={(e) => onChange({ ...filter, search: e.target.value })}
      />
      <div className="chips" role="tablist" aria-label="Thư mục kênh">
        <button
          type="button"
          role="tab"
          aria-selected={!filter.channel}
          className={`chip ${!filter.channel ? "on" : ""}`}
          onClick={() => onChange({ ...filter, channel: undefined })}
        >
          Tất cả <small>{stats?.total ?? 0}</small>
        </button>
        {CHANNELS.map((ch) => (
          <button
            type="button"
            role="tab"
            key={ch}
            aria-selected={filter.channel === ch}
            className={`chip ch-${ch} ${filter.channel === ch ? "on" : ""}`}
            onClick={() => onChange({ ...filter, channel: filter.channel === ch ? undefined : ch })}
          >
            <span className="ch-dot" />
            {CHANNEL_LABELS[ch]} <small>{stats?.byChannel[ch] ?? 0}</small>
          </button>
        ))}
      </div>
      <fieldset className="chips small" aria-label="Phân loại">
        <button
          type="button"
          aria-pressed={Boolean(filter.urgentOnly)}
          className={`chip ${filter.urgentOnly ? "on hot" : ""}`}
          onClick={() => onChange({ ...filter, urgentOnly: !filter.urgentOnly })}
        >
          Gấp
        </button>
        {CATEGORIES.filter((c) => (stats?.byCategory[c] ?? 0) > 0).map((cat) => (
          <button
            type="button"
            key={cat}
            aria-pressed={filter.category === cat}
            className={`chip ${filter.category === cat ? "on" : ""}`}
            onClick={() =>
              onChange({ ...filter, category: filter.category === cat ? undefined : cat })
            }
          >
            {CATEGORY_LABELS[cat]} <small>{stats?.byCategory[cat]}</small>
          </button>
        ))}
      </fieldset>
    </div>
  );
}
