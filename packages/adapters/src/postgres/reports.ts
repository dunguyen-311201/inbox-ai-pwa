import {
  type Channel,
  type DailyReport,
  type DailyStats,
  FOLLOW_UP_MARKER,
  type Lead,
  type LeadQuery,
  type LeadStage,
  type ReportQuery,
  type ReportRange,
  type ReportStore,
  TOP_FAQ_LIMIT,
} from "@inbox/core";
import type { SqlClient } from "./sql";

interface StatsRow {
  new_conversations: number;
  inbound_messages: number;
  bot_replies: number;
  staff_replies: number;
  handoffs: number;
  handoffs_by_reason: Record<string, number>;
  avg_handoff_response_minutes: number | null;
  follow_ups_sent: number;
  follow_up_replies: number;
  top_faqs: { faqId: string; count: number }[];
}

/** Daily numbers as SQL aggregates over the `messages` / `handoffs` rows. */
export class PostgresReportQuery implements ReportQuery {
  constructor(private readonly db: SqlClient) {}

  async dailyStats(range: ReportRange): Promise<DailyStats> {
    const rows = await this.db.query<StatsRow>(
      `with
         msgs as (
           select * from messages where sent_at >= $1::timestamptz and sent_at < $2::timestamptz
         ),
         h as (
           select * from handoffs
           where requested_at >= $1::timestamptz and requested_at < $2::timestamptz
         ),
         faqs as (
           select faq_id, count(*)::int as n from msgs
           where sent_by = 'bot' and faq_id is not null and left(faq_id, 2) <> '__'
           group by faq_id
           order by n desc, faq_id collate "C"
           limit $4
         )
       select
         (select count(*)::int from conversations
           where opened_at >= $1::timestamptz and opened_at < $2::timestamptz) as new_conversations,
         (select count(*)::int from msgs where direction = 'inbound') as inbound_messages,
         (select count(*)::int from msgs where sent_by = 'bot') as bot_replies,
         (select count(*)::int from msgs
           where direction = 'outbound' and sent_by is null) as staff_replies,
         (select count(*)::int from h) as handoffs,
         (select coalesce(jsonb_object_agg(reason, n), '{}'::jsonb)
           from (select reason, count(*)::int as n from h group by reason) r) as handoffs_by_reason,
         (select round((avg(extract(epoch from resolved_at - requested_at)) / 60)::numeric, 1)::float8
           from h where resolved_at is not null) as avg_handoff_response_minutes,
         (select count(*)::int from msgs where sent_by = 'bot' and faq_id = $3) as follow_ups_sent,
         (select count(*)::int from msgs f
           where f.sent_by = 'bot' and f.faq_id = $3 and exists (
             select 1 from messages m
             where m.conversation_id = f.conversation_id
               and m.direction = 'inbound' and m.sent_at > f.sent_at
           )) as follow_up_replies,
         (select coalesce(
             jsonb_agg(jsonb_build_object('faqId', faq_id, 'count', n)
                       order by n desc, faq_id collate "C"),
             '[]'::jsonb)
           from faqs) as top_faqs`,
      [range.from.toISOString(), range.to.toISOString(), FOLLOW_UP_MARKER, TOP_FAQ_LIMIT],
    );
    const r = rows[0];
    if (!r) throw new Error("report query returned no row");
    return {
      newConversations: r.new_conversations,
      inboundMessages: r.inbound_messages,
      botReplies: r.bot_replies,
      staffReplies: r.staff_replies,
      handoffs: r.handoffs,
      handoffsByReason: r.handoffs_by_reason,
      avgHandoffResponseMinutes: r.avg_handoff_response_minutes,
      followUpsSent: r.follow_ups_sent,
      followUpReplies: r.follow_up_replies,
      topFaqs: r.top_faqs,
    };
  }
}

export class PostgresReportStore implements ReportStore {
  constructor(private readonly db: SqlClient) {}

  async save(report: DailyReport) {
    const { day, generatedAt, ...data } = report;
    await this.db.query(
      `insert into daily_reports (day, data, generated_at) values ($1::date, $2::jsonb, $3)
       on conflict (day) do update set data = excluded.data, generated_at = excluded.generated_at`,
      [day, JSON.stringify(data), generatedAt],
    );
  }

  async list(limit: number): Promise<DailyReport[]> {
    const rows = await this.db.query<{ day: string; data: DailyStats; generated_at: Date }>(
      `select to_char(day, 'YYYY-MM-DD') as day, data, generated_at
       from daily_reports order by day desc limit $1`,
      [limit],
    );
    return rows.map((r) => ({
      day: r.day,
      generatedAt: new Date(r.generated_at).toISOString(),
      ...r.data,
    }));
  }
}

interface LeadRow {
  conversation_id: string;
  channel: Channel;
  customer_name: string;
  first_contact_at: Date;
  last_message_at: Date;
  interests: string[];
  stage: LeadStage;
}

/** Leads from the `leads` SQL view (one per conversation). */
export class PostgresLeadQuery implements LeadQuery {
  constructor(private readonly db: SqlClient) {}

  async list(limit: number): Promise<Lead[]> {
    const rows = await this.db.query<LeadRow>(
      "select * from leads order by last_message_at desc, conversation_id limit $1",
      [limit],
    );
    return rows.map((r) => ({
      conversationId: r.conversation_id,
      channel: r.channel,
      customerName: r.customer_name,
      firstContactAt: new Date(r.first_contact_at).toISOString(),
      lastMessageAt: new Date(r.last_message_at).toISOString(),
      interests: r.interests,
      stage: r.stage,
    }));
  }
}
