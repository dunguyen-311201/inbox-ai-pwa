import {
  type Channel,
  Conversation,
  type ConversationRepository,
  type ConversationSnapshot,
} from "@inbox/core";
import type { SqlClient } from "./sql";

/**
 * Conversation aggregate in Postgres: loaded from a JSONB snapshot (the aggregate stays the
 * source of truth), with messages and handovers also written as rows for SQL reports.
 */
export class PostgresConversationRepository implements ConversationRepository {
  constructor(private readonly db: SqlClient) {}

  private async one(where: string, params: unknown[]) {
    const rows = await this.db.query<{ snapshot: ConversationSnapshot }>(
      `select snapshot from conversations where ${where} limit 1`,
      params,
    );
    return rows[0] ? Conversation.fromSnapshot(rows[0].snapshot) : null;
  }

  findById(id: string) {
    return this.one("id = $1", [id]);
  }

  findByChannelCustomer(channel: Channel, externalId: string) {
    return this.one("channel = $1 and customer_external_id = $2", [channel, externalId]);
  }

  async list() {
    const rows = await this.db.query<{ snapshot: ConversationSnapshot }>(
      "select snapshot from conversations order by last_message_at desc, id",
    );
    return rows.map((r) => Conversation.fromSnapshot(r.snapshot));
  }

  async save(c: Conversation) {
    const s = c.toSnapshot();
    await this.db.transaction(async (tx) => {
      await tx.query(
        `insert into conversations
           (id, channel, customer_external_id, customer_name, status, opened_at, last_message_at,
            handoff_reason, snapshot, updated_at)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, now())
         on conflict (id) do update set
           customer_name = excluded.customer_name,
           status = excluded.status,
           last_message_at = excluded.last_message_at,
           handoff_reason = excluded.handoff_reason,
           snapshot = excluded.snapshot,
           updated_at = now()`,
        [
          s.id,
          s.channel,
          s.customer.externalId,
          s.customer.displayName,
          s.status,
          s.openedAt,
          c.lastMessageAt.toISOString(),
          s.handoff?.reason ?? null,
          JSON.stringify(s),
        ],
      );
      // Messages never change once sent: insert the new ones only.
      await tx.query(
        `insert into messages (conversation_id, id, direction, sent_by, faq_id, text, sent_at)
         select $1, m.id, m.direction, m."sentBy", m."faqId", m.text, m."sentAt"
         from jsonb_to_recordset($2::jsonb)
           as m(id text, direction text, "sentBy" text, "faqId" text, text text, "sentAt" timestamptz)
         on conflict (conversation_id, id) do nothing`,
        [s.id, JSON.stringify(s.messages)],
      );
      await tx.query(
        `insert into handoffs (conversation_id, requested_at, reason, resolved_at)
         select $1, h.at, h.reason, h."resolvedAt"
         from jsonb_to_recordset($2::jsonb) as h(at timestamptz, reason text, "resolvedAt" timestamptz)
         on conflict (conversation_id, requested_at) do update set resolved_at = excluded.resolved_at`,
        [s.id, JSON.stringify(s.handoffHistory ?? [])],
      );
    });
  }
}
