import { computeDailyStats, reportRange, toLead } from "@inbox/core";
import { describe, expect, it } from "vitest";
import {
  ConversationLeadQuery,
  ConversationReportQuery,
  InMemoryConversationRepository,
  InMemoryJobQueue,
  InMemoryReportStore,
} from "../src";
import { sampleConversations } from "./report-fixture";

describe("in-memory queue and reports (no database configured)", () => {
  it("queue dedupes, claims due jobs once and retries", async () => {
    const q = new InMemoryJobQueue();
    const now = new Date("2026-12-05T02:00:00Z");
    expect(await q.enqueue({ type: "follow_up", payload: {}, runAt: now, dedupeKey: "a" })).toBe(
      true,
    );
    expect(await q.enqueue({ type: "follow_up", payload: {}, runAt: now, dedupeKey: "a" })).toBe(
      false,
    );
    const [job] = await q.claimDue(now, 5);
    expect(job?.attempts).toBe(1);
    expect(await q.claimDue(now, 5)).toEqual([]);
    await q.fail(job?.id ?? "", "x", new Date(now.getTime() + 1000));
    expect(await q.claimDue(new Date(now.getTime() + 1000), 5)).toHaveLength(1);
    expect(await q.counts()).toEqual({ pending: 0, running: 1, done: 0, dead: 0 });
  });

  it("report and lead queries read the conversation repository", async () => {
    const repo = new InMemoryConversationRepository();
    const all = sampleConversations();
    for (const c of all) await repo.save(c);
    const range = reportRange("2026-12-05");
    expect(await new ConversationReportQuery(repo).dailyStats(range)).toEqual(
      computeDailyStats(all, range),
    );
    const leads = await new ConversationLeadQuery(repo).list(2);
    expect(leads).toHaveLength(2);
    expect(leads[0]).toEqual(toLead(all[2] as (typeof all)[number]));
  });

  it("report store keeps one report per day, newest first", async () => {
    const store = new InMemoryReportStore();
    const base = { ...computeDailyStats([], reportRange("2026-12-05")), generatedAt: "x" };
    await store.save({ ...base, day: "2026-12-05" });
    await store.save({ ...base, day: "2026-12-04" });
    await store.save({ ...base, day: "2026-12-05", inboundMessages: 9 });
    expect((await store.list(5)).map((r) => [r.day, r.inboundMessages])).toEqual([
      ["2026-12-05", 9],
      ["2026-12-04", 0],
    ]);
  });
});
