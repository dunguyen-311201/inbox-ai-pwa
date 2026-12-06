import type { Conversation } from "./conversation";
import { DomainError } from "./errors";
import { FOLLOW_UP_MARKER, isBotMarker } from "./follow-up";

/** Reports follow the clinic's calendar day (Vietnam, UTC+7, no daylight saving). */
export const REPORT_UTC_OFFSET_MINUTES = 7 * 60;

export interface ReportRange {
  /** Local calendar day, YYYY-MM-DD. */
  day: string;
  /** Inclusive start, UTC. */
  from: Date;
  /** Exclusive end, UTC. */
  to: Date;
}

export function reportRange(day: string, offsetMinutes = REPORT_UTC_OFFSET_MINUTES): ReportRange {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  const midnightUtc = m ? Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : Number.NaN;
  if (!m || Number.isNaN(midnightUtc) || new Date(midnightUtc).toISOString().slice(0, 10) !== day) {
    throw new DomainError(`Invalid report day: ${day}`);
  }
  const from = new Date(midnightUtc - offsetMinutes * 60_000);
  return { day, from, to: new Date(from.getTime() + 86_400_000) };
}

/** The local day before `now`. */
export function previousReportDay(now: Date, offsetMinutes = REPORT_UTC_OFFSET_MINUTES): string {
  return new Date(now.getTime() + offsetMinutes * 60_000 - 86_400_000).toISOString().slice(0, 10);
}

export interface DailyStats {
  newConversations: number;
  inboundMessages: number;
  /** Everything the bot sent: answers, ask-backs, holding messages, follow-ups. */
  botReplies: number;
  staffReplies: number;
  handoffs: number;
  handoffsByReason: Record<string, number>;
  /** Average minutes from handover to a person's first reply (answered handovers only). */
  avgHandoffResponseMinutes: number | null;
  followUpsSent: number;
  /** Follow-ups the customer answered (at any time since). */
  followUpReplies: number;
  /** Most answered FAQs (top 5, then by id). */
  topFaqs: { faqId: string; count: number }[];
}

export interface DailyReport extends DailyStats {
  day: string;
  generatedAt: string;
}

export const TOP_FAQ_LIMIT = 5;

/** Reference implementation of the daily numbers (the SQL adapter must agree with it). */
export function computeDailyStats(
  conversations: readonly Conversation[],
  range: ReportRange,
): DailyStats {
  const inRange = (d: Date) =>
    d.getTime() >= range.from.getTime() && d.getTime() < range.to.getTime();
  const stats: DailyStats = {
    newConversations: 0,
    inboundMessages: 0,
    botReplies: 0,
    staffReplies: 0,
    handoffs: 0,
    handoffsByReason: {},
    avgHandoffResponseMinutes: null,
    followUpsSent: 0,
    followUpReplies: 0,
    topFaqs: [],
  };
  const faqCounts = new Map<string, number>();
  const responseMinutes: number[] = [];

  for (const c of conversations) {
    if (inRange(c.openedAt)) stats.newConversations += 1;
    c.messages.forEach((m, i) => {
      if (!inRange(m.sentAt)) return;
      if (m.direction === "inbound") {
        stats.inboundMessages += 1;
        return;
      }
      if (m.sentBy !== "bot") {
        stats.staffReplies += 1;
        return;
      }
      stats.botReplies += 1;
      if (m.faqId === FOLLOW_UP_MARKER) {
        stats.followUpsSent += 1;
        const answered = c.messages
          .slice(i + 1)
          .some((x) => x.direction === "inbound" && x.sentAt.getTime() > m.sentAt.getTime());
        if (answered) stats.followUpReplies += 1;
      } else if (m.faqId && !isBotMarker(m.faqId)) {
        faqCounts.set(m.faqId, (faqCounts.get(m.faqId) ?? 0) + 1);
      }
    });
    for (const h of c.handoffHistory) {
      if (!inRange(new Date(h.at))) continue;
      stats.handoffs += 1;
      stats.handoffsByReason[h.reason] = (stats.handoffsByReason[h.reason] ?? 0) + 1;
      if (h.resolvedAt) {
        responseMinutes.push((Date.parse(h.resolvedAt) - Date.parse(h.at)) / 60_000);
      }
    }
  }
  if (responseMinutes.length) {
    const avg = responseMinutes.reduce((a, b) => a + b, 0) / responseMinutes.length;
    stats.avgHandoffResponseMinutes = Math.round(avg * 10) / 10;
  }
  stats.topFaqs = [...faqCounts]
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
    .slice(0, TOP_FAQ_LIMIT)
    .map(([faqId, count]) => ({ faqId, count }));
  return stats;
}
