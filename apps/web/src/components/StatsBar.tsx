import type { InboxStats } from "@inbox/core";

export function StatsBar({ stats }: { stats: InboxStats | null }) {
  const items = [
    { label: "Chưa đọc", value: stats?.unread ?? 0, tone: "unread" },
    { label: "Cần xử lý gấp", value: stats?.urgent ?? 0, tone: "urgent" },
    { label: "Đã trả lời", value: stats?.replied ?? 0, tone: "replied" },
    { label: "Hội thoại", value: stats?.total ?? 0, tone: "total" },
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
