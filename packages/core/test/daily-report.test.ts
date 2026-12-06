import { describe, expect, it } from "vitest";
import { GenerateDailyReport, ScheduleDailyReport } from "../src/application/daily-report";
import type { ReportStore } from "../src/application/ports";
import { Conversation } from "../src/domain/conversation";
import { FOLLOW_UP_MARKER } from "../src/domain/follow-up";
import { toLead } from "../src/domain/lead";
import {
  computeDailyStats,
  type DailyReport,
  previousReportDay,
  reportRange,
} from "../src/domain/report";
import { FakeJobQueue, FixedClock } from "./fakes";

/** Vietnam time (UTC+7) on 2026-12-05. */
const vn = (hh: number, mm = 0) => new Date(Date.UTC(2026, 11, 5, hh - 7, mm));

function sampleConversations() {
  // Lan: asks prices, bot answers, follow-up later, she replies → a converted follow-up.
  const lan = Conversation.open({
    id: "c-lan",
    channel: "messenger",
    customer: { externalId: "u-lan", displayName: "Lan" },
    openedAt: vn(9),
  });
  lan.receiveCustomerMessage({ id: "l1", text: "Bảng giá trị mụn?", sentAt: vn(9) });
  lan.reply({ id: "l2", text: "Giá…", sentAt: vn(9, 1) }, { by: "bot", faqId: "price-list" });
  lan.reply(
    { id: "l3", text: "Hỏi thăm", sentAt: vn(12, 1) },
    { by: "bot", faqId: FOLLOW_UP_MARKER },
  );
  lan.receiveCustomerMessage({ id: "l4", text: "Cho mình đặt lịch", sentAt: vn(12, 30) });
  lan.reply(
    { id: "l5", text: "Đặt lịch…", sentAt: vn(12, 31) },
    { by: "bot", faqId: "book-appointment" },
  );

  // Minh: complication → handover, staff answers 12 minutes later.
  const minh = Conversation.open({
    id: "c-minh",
    channel: "zalo",
    customer: { externalId: "u-minh", displayName: "Minh" },
    openedAt: vn(10),
  });
  minh.receiveCustomerMessage({ id: "m1", text: "Da bị sưng sau laser", sentAt: vn(10) });
  minh.requestHuman("complication", vn(10));
  minh.reply({ id: "m2", text: "Dạ chuyên viên…", sentAt: vn(10) }, { by: "bot" });
  minh.reply({ id: "m3", text: "Bác sĩ đây ạ", sentAt: vn(10, 12) });

  // Hoa: wrote yesterday, asks prices again today, still waiting for staff (negotiation).
  const hoa = Conversation.open({
    id: "c-hoa",
    channel: "messenger",
    customer: { externalId: "u-hoa", displayName: "Hoa" },
    openedAt: vn(-5),
  });
  hoa.receiveCustomerMessage({ id: "h1", text: "Giá triệt lông?", sentAt: vn(-5) });
  hoa.reply({ id: "h2", text: "Giá…", sentAt: vn(-5, 1) }, { by: "bot", faqId: "price-list" });
  hoa.receiveCustomerMessage({ id: "h3", text: "Bớt cho mình 30% nhé", sentAt: vn(20) });
  hoa.requestHuman("negotiation", vn(20));
  // A follow-up that got no answer.
  const quiet = Conversation.open({
    id: "c-quiet",
    channel: "messenger",
    customer: { externalId: "u-q", displayName: "Quiet" },
    openedAt: vn(8),
  });
  quiet.receiveCustomerMessage({ id: "q1", text: "Có trị nám không?", sentAt: vn(8) });
  quiet.reply({ id: "q2", text: "Có ạ", sentAt: vn(8, 1) }, { by: "bot", faqId: "melasma" });
  quiet.reply(
    { id: "q3", text: "Hỏi thăm", sentAt: vn(11, 1) },
    { by: "bot", faqId: FOLLOW_UP_MARKER },
  );
  return [lan, minh, hoa, quiet];
}

/** What sampleConversations() must produce for 2026-12-05 (shared with the SQL adapter test). */
const EXPECTED_STATS = {
  newConversations: 3,
  inboundMessages: 5,
  botReplies: 6,
  staffReplies: 1,
  handoffs: 2,
  handoffsByReason: { complication: 1, negotiation: 1 },
  avgHandoffResponseMinutes: 12,
  followUpsSent: 2,
  followUpReplies: 1,
  topFaqs: [
    { faqId: "book-appointment", count: 1 },
    { faqId: "melasma", count: 1 },
    { faqId: "price-list", count: 1 },
  ],
};

describe("report day (clinic time, UTC+7)", () => {
  it("covers one local calendar day", () => {
    expect(reportRange("2026-12-05")).toEqual({
      day: "2026-12-05",
      from: new Date("2026-12-04T17:00:00Z"),
      to: new Date("2026-12-05T17:00:00Z"),
    });
    expect(() => reportRange("05/12/2026")).toThrow();
  });

  it("yesterday is computed in local time", () => {
    expect(previousReportDay(new Date("2026-12-05T16:59:00Z"))).toBe("2026-12-04");
    expect(previousReportDay(new Date("2026-12-05T17:00:00Z"))).toBe("2026-12-05");
  });
});

describe("computeDailyStats", () => {
  it("summarises one day of bot and staff work", () => {
    expect(computeDailyStats(sampleConversations(), reportRange("2026-12-05"))).toEqual(
      EXPECTED_STATS,
    );
  });

  it("returns zeros and no average on a quiet day", () => {
    expect(computeDailyStats(sampleConversations(), reportRange("2026-12-01"))).toMatchObject({
      newConversations: 0,
      handoffs: 0,
      avgHandoffResponseMinutes: null,
      topFaqs: [],
    });
  });
});

describe("toLead", () => {
  it("turns a conversation into a marketing lead", () => {
    const [lan, minh, hoa, quiet] = sampleConversations();
    expect(lan && toLead(lan)).toEqual({
      conversationId: "c-lan",
      channel: "messenger",
      customerName: "Lan",
      firstContactAt: vn(9).toISOString(),
      lastMessageAt: vn(12, 31).toISOString(),
      interests: ["book-appointment", "price-list"],
      stage: "engaged",
    });
    expect(minh && toLead(minh).stage).toBe("engaged");
    expect(hoa && toLead(hoa).stage).toBe("needs_staff");
    expect(quiet && toLead(quiet).stage).toBe("new");
  });
});

class MemoryReports implements ReportStore {
  saved: DailyReport[] = [];
  async save(r: DailyReport) {
    this.saved = [r, ...this.saved.filter((x) => x.day !== r.day)];
  }
  async list(limit: number) {
    return this.saved.slice(0, limit);
  }
}

describe("daily report jobs", () => {
  it("cron enqueues yesterday's report once", async () => {
    const queue = new FakeJobQueue();
    const clock = new FixedClock(new Date("2026-12-06T01:00:00Z")); // 08:00 in Vietnam
    const schedule = new ScheduleDailyReport(queue, clock);
    expect(await schedule.execute()).toEqual({ day: "2026-12-05", enqueued: true });
    expect(await schedule.execute()).toEqual({ day: "2026-12-05", enqueued: false });
    expect(queue.jobs[0]).toMatchObject({
      type: "daily_report",
      payload: { day: "2026-12-05" },
      dedupeKey: "daily_report:2026-12-05",
    });
  });

  it("generates and stores the report (regenerating replaces it)", async () => {
    const store = new MemoryReports();
    const clock = new FixedClock(new Date("2026-12-06T01:00:00Z"));
    const gen = new GenerateDailyReport(
      { dailyStats: async (range) => computeDailyStats(sampleConversations(), range) },
      store,
      clock,
    );
    const job = {
      id: "j",
      type: "daily_report" as const,
      payload: { day: "2026-12-05" },
      runAt: clock.now(),
      attempts: 1,
    };
    expect(await gen.handle(job)).toBe("generated:2026-12-05");
    await gen.execute({ day: "2026-12-05" });
    expect(store.saved).toHaveLength(1);
    expect(store.saved[0]).toEqual({
      day: "2026-12-05",
      generatedAt: "2026-12-06T01:00:00.000Z",
      ...EXPECTED_STATS,
    });
  });
});
