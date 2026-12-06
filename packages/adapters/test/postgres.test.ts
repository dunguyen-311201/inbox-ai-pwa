import {
  type Conversation,
  computeDailyStats,
  type DailyReport,
  reportRange,
  toLead,
} from "@inbox/core";
import { beforeEach, describe, expect, it } from "vitest";
import {
  migrate,
  PostgresConversationRepository,
  PostgresJobQueue,
  PostgresLeadQuery,
  PostgresReportQuery,
  PostgresReportStore,
} from "../src/postgres";
import type { SqlClient } from "../src/postgres/sql";
import { testDatabase } from "./pglite";
import { sampleConversations, vn } from "./report-fixture";

let db: SqlClient;

beforeEach(async () => {
  db = await testDatabase();
  await migrate(db);
});

describe("migrate", () => {
  it("creates the schema once and can run again", async () => {
    await migrate(db);
    const tables = await db.query<{ table_name: string }>(
      "select table_name from information_schema.tables where table_schema = current_schema() order by 1",
    );
    expect(tables.map((t) => t.table_name)).toEqual(
      expect.arrayContaining([
        "conversations",
        "daily_reports",
        "handoffs",
        "jobs",
        "leads",
        "messages",
        "schema_migrations",
      ]),
    );
  });
});

describe("PostgresConversationRepository", () => {
  it("round-trips the aggregate and finds it by channel customer", async () => {
    const repo = new PostgresConversationRepository(db);
    const [lan] = sampleConversations();
    if (!lan) throw new Error("fixture");
    await repo.save(lan);
    expect((await repo.findById("c-lan"))?.toSnapshot()).toEqual(lan.toSnapshot());
    expect((await repo.findByChannelCustomer("messenger", "u-lan"))?.id).toBe("c-lan");
    expect(await repo.findByChannelCustomer("zalo", "u-lan")).toBeNull();
    expect(await repo.findById("missing")).toBeNull();
  });

  it("stores messages and handovers as rows for SQL reporting, idempotently", async () => {
    const repo = new PostgresConversationRepository(db);
    const all = sampleConversations();
    for (const c of all) await repo.save(c);
    for (const c of all) await repo.save(c); // saving again must not duplicate rows
    const [{ n }] = (await db.query<{ n: number }>("select count(*)::int n from messages")) as [
      { n: number },
    ];
    expect(n).toBe(all.reduce((s, c) => s + c.messages.length, 0));
    const handoffs = await db.query<{ conversation_id: string; resolved_at: Date | null }>(
      "select conversation_id, resolved_at from handoffs order by conversation_id",
    );
    expect(handoffs).toEqual([
      { conversation_id: "c-hoa", resolved_at: null },
      { conversation_id: "c-minh", resolved_at: vn(10, 12) },
    ]);
  });

  it("updates status, handover and new messages on later saves", async () => {
    const repo = new PostgresConversationRepository(db);
    const hoa = sampleConversations()[2] as Conversation;
    await repo.save(hoa);
    hoa.reply({ id: "h4", text: "Dạ mình gửi bạn ưu đãi ạ", sentAt: vn(20, 20) });
    await repo.save(hoa);
    const again = await repo.findById("c-hoa");
    expect(again?.handoff).toBeNull();
    expect(again?.messages.at(-1)?.id).toBe("h4");
    const rows = await db.query<{ resolved_at: Date }>("select resolved_at from handoffs");
    expect(rows).toEqual([{ resolved_at: vn(20, 20) }]);
  });

  it("lists the most recently active conversations first", async () => {
    const repo = new PostgresConversationRepository(db);
    for (const c of sampleConversations()) await repo.save(c);
    expect((await repo.list()).map((c) => c.id)).toEqual(["c-hoa", "c-lan", "c-quiet", "c-minh"]);
  });
});

describe("PostgresJobQueue", () => {
  const now = new Date("2026-12-05T02:00:00Z");
  const later = (min: number) => new Date(now.getTime() + min * 60_000);

  it("enqueues once per dedupe key", async () => {
    const q = new PostgresJobQueue(db);
    const job = {
      type: "follow_up" as const,
      payload: { conversationId: "c1" },
      runAt: now,
      dedupeKey: "k",
    };
    expect(await q.enqueue(job)).toBe(true);
    expect(await q.enqueue(job)).toBe(false);
  });

  it("claims due jobs once, oldest first", async () => {
    const q = new PostgresJobQueue(db);
    await q.enqueue({ type: "follow_up", payload: { n: "2" }, runAt: later(-1), dedupeKey: "b" });
    await q.enqueue({ type: "follow_up", payload: { n: "1" }, runAt: later(-5), dedupeKey: "a" });
    await q.enqueue({ type: "follow_up", payload: { n: "3" }, runAt: later(10), dedupeKey: "c" });
    const claimed = await q.claimDue(now, 10);
    expect(claimed.map((j) => [j.payload.n, j.attempts])).toEqual([
      ["1", 1],
      ["2", 1],
    ]);
    expect(await q.claimDue(now, 10)).toEqual([]);
  });

  it("hands a job back when a worker died mid-run (lock expired)", async () => {
    const q = new PostgresJobQueue(db, { lockSeconds: 300 });
    await q.enqueue({ type: "daily_report", payload: {}, runAt: now, dedupeKey: "r" });
    await q.claimDue(now, 1);
    expect(await q.claimDue(later(4), 1)).toEqual([]);
    expect((await q.claimDue(later(6), 1))[0]?.attempts).toBe(2);
  });

  it("completes, retries later, or gives up", async () => {
    const q = new PostgresJobQueue(db);
    for (const k of ["ok", "retry", "dead"]) {
      await q.enqueue({ type: "follow_up", payload: { k }, runAt: now, dedupeKey: k });
    }
    const [ok, retry, dead] = await q.claimDue(now, 10);
    await q.complete(ok?.id ?? "", "sent");
    await q.fail(retry?.id ?? "", "timeout", later(2));
    await q.fail(dead?.id ?? "", "boom", null);
    const rows = await db.query<{
      dedupe_key: string;
      status: string;
      result: string | null;
      last_error: string | null;
    }>("select dedupe_key, status, result, last_error from jobs order by dedupe_key");
    expect(rows).toEqual([
      { dedupe_key: "dead", status: "dead", result: null, last_error: "boom" },
      { dedupe_key: "ok", status: "done", result: "sent", last_error: null },
      { dedupe_key: "retry", status: "pending", result: null, last_error: "timeout" },
    ]);
    expect(await q.claimDue(later(1), 10)).toEqual([]);
    expect((await q.claimDue(later(2), 10)).map((j) => j.payload.k)).toEqual(["retry"]);
    expect(await q.counts()).toEqual({ pending: 0, running: 1, done: 1, dead: 1 });
  });
});

describe("PostgresReportQuery (SQL aggregates)", () => {
  it("agrees with the core reference implementation", async () => {
    const repo = new PostgresConversationRepository(db);
    const all = sampleConversations();
    for (const c of all) await repo.save(c);
    const query = new PostgresReportQuery(db);
    for (const day of ["2026-12-04", "2026-12-05", "2026-12-06"]) {
      const range = reportRange(day);
      expect(await query.dailyStats(range)).toEqual(computeDailyStats(all, range));
    }
  });
});

describe("PostgresReportStore", () => {
  it("replaces a day's report and lists newest first", async () => {
    const store = new PostgresReportStore(db);
    const base = computeDailyStats([], reportRange("2026-12-05"));
    const r = (day: string, inbound: number): DailyReport => ({
      ...base,
      day,
      generatedAt: "2026-12-06T01:00:00.000Z",
      inboundMessages: inbound,
    });
    await store.save(r("2026-12-04", 1));
    await store.save(r("2026-12-05", 2));
    await store.save(r("2026-12-05", 3));
    expect(await store.list(10)).toEqual([r("2026-12-05", 3), r("2026-12-04", 1)]);
    expect(await store.list(1)).toHaveLength(1);
  });
});

describe("PostgresLeadQuery (SQL view)", () => {
  it("matches the core lead model, most recent first", async () => {
    const repo = new PostgresConversationRepository(db);
    const all = sampleConversations();
    for (const c of all) await repo.save(c);
    const expected = all.map(toLead).sort((a, b) => b.lastMessageAt.localeCompare(a.lastMessageAt));
    expect(await new PostgresLeadQuery(db).list(50)).toEqual(expected);
  });
});
