import {
  InMemoryAutoReplySettingsStore,
  InMemoryFaqStore,
  InMemoryJobQueue,
  KeywordFaqMatcher,
  MockChannelGateway,
  RuleBasedClassifier,
  TemplateReplySuggester,
} from "@inbox/adapters";
import type { FaqEntryProps } from "@inbox/core";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { depsFromEnv } from "../src/config";

const FAQ: FaqEntryProps[] = [
  {
    id: "price-list",
    topic: "pricing",
    question: "Bảng giá dịch vụ?",
    variants: ["bảng giá", "giá bao nhiêu"],
    answer: "Dạ bảng giá trị mụn từ 500.000đ/buổi ạ.",
    quickLabel: "Bảng giá",
    followUps: [],
  },
  {
    id: "book-appointment",
    topic: "booking",
    question: "Đặt lịch thế nào?",
    variants: ["đặt lịch"],
    answer: "Dạ bạn để lại SĐT, Aura gọi lại xác nhận ạ.",
    quickLabel: "Đặt lịch",
    followUps: [],
  },
];

function setup(opts: { cronSecret?: string; adminToken?: string } = {}) {
  const clock = {
    current: new Date(),
    now() {
      return this.current;
    },
  };
  const gateway = new MockChannelGateway();
  const queue = new InMemoryJobQueue();
  const app = createApp({
    classifier: new RuleBasedClassifier(),
    suggester: new TemplateReplySuggester(),
    gateway,
    aiEnabled: false,
    model: "rule-based",
    rateLimitPerMinute: 1000,
    clock,
    ...(opts.cronSecret ? { cronSecret: opts.cronSecret } : {}),
    ...(opts.adminToken ? { adminToken: opts.adminToken } : {}),
    chatbot: {
      faq: new InMemoryFaqStore(FAQ),
      matcher: new KeywordFaqMatcher(),
      settings: new InMemoryAutoReplySettingsStore({
        enabled: true,
        threshold: 0.7,
        handoffMessage: "Dạ chuyên viên sẽ phản hồi ngay ạ.",
      }),
    },
    automation: { queue, followUp: { enabled: true, delayMinutes: 120 } },
  });
  const later = (minutes: number) => {
    clock.current = new Date(clock.current.getTime() + minutes * 60_000);
  };
  return { app, gateway, queue, clock, later };
}

const messenger = (text: string, mid: string, at: Date) => ({
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({
    object: "page",
    entry: [
      { messaging: [{ sender: { id: "PSID1" }, timestamp: at.getTime(), message: { mid, text } }] },
    ],
  }),
});

describe("Follow-up queue + cron", () => {
  it("nudges a customer who asked prices and went quiet, once", async () => {
    const { app, gateway, later, clock } = setup();
    await app.request(
      "/api/webhooks/messenger",
      messenger("bảng giá bao nhiêu", "m1", clock.now()),
    );
    expect(gateway.sent).toHaveLength(1); // the FAQ answer

    // Too early: nothing is due yet.
    let res = await app.request("/api/cron/tick");
    expect((await res.json()).jobs.done).toBe(1); // only yesterday's report
    expect(gateway.sent).toHaveLength(1);

    later(121);
    res = await app.request("/api/cron/tick");
    const body = await res.json();
    expect(body.jobs.results).toEqual([
      expect.objectContaining({ type: "follow_up", outcome: "sent" }),
    ]);
    expect(gateway.sent).toHaveLength(2);
    expect(gateway.sent[1]?.quickReplies?.map((q) => q.payload)).toEqual(["FAQ:book-appointment"]);

    later(500);
    await app.request("/api/cron/tick");
    expect(gateway.sent).toHaveLength(2);
  });

  it("does not nudge a customer who kept talking", async () => {
    const { app, gateway, later, clock } = setup();
    await app.request(
      "/api/webhooks/messenger",
      messenger("bảng giá bao nhiêu", "m1", clock.now()),
    );
    later(5);
    await app.request("/api/webhooks/messenger", messenger("ok cảm ơn shop", "m2", clock.now()));
    later(200);
    const body = await (await app.request("/api/cron/tick")).json();
    expect(body.jobs.results).toContainEqual(
      expect.objectContaining({ type: "follow_up", outcome: "skipped:conversation_moved_on" }),
    );
    expect(gateway.sent).toHaveLength(1);
  });

  it("protects the cron endpoint with CRON_SECRET (Vercel sends it as a Bearer token)", async () => {
    const { app } = setup({ cronSecret: "s3cret" });
    expect((await app.request("/api/cron/tick")).status).toBe(401);
    const ok = await app.request("/api/cron/tick", {
      headers: { authorization: "Bearer s3cret" },
    });
    expect(ok.status).toBe(200);
  });
});

describe("Daily report + leads API", () => {
  it("cron builds yesterday's report; admins can rebuild any day", async () => {
    const { app, clock } = setup({ adminToken: "adm" });
    await app.request(
      "/api/webhooks/messenger",
      messenger("bảng giá bao nhiêu", "m1", clock.now()),
    );
    const day = new Date(clock.now().getTime() + 7 * 3_600_000).toISOString().slice(0, 10);

    // With ADMIN_TOKEN set, the cron endpoint needs it too (or CRON_SECRET).
    expect((await app.request("/api/cron/tick")).status).toBe(401);
    await app.request("/api/cron/tick", { headers: { "x-admin-token": "adm" } });
    let list = await (await app.request("/api/reports/daily")).json();
    expect(list.reports).toHaveLength(1);

    expect(
      (await app.request("/api/reports/daily", { method: "POST", body: JSON.stringify({ day }) }))
        .status,
    ).toBe(401);
    const res = await app.request("/api/reports/daily", {
      method: "POST",
      headers: { "content-type": "application/json", "x-admin-token": "adm" },
      body: JSON.stringify({ day }),
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      day,
      inboundMessages: 1,
      botReplies: 1,
      topFaqs: [{ faqId: "price-list", count: 1 }],
    });
    list = await (await app.request("/api/reports/daily")).json();
    expect(list.reports[0].day).toBe(day);

    const bad = await app.request("/api/reports/daily", {
      method: "POST",
      headers: { "content-type": "application/json", "x-admin-token": "adm" },
      body: JSON.stringify({ day: "hôm qua" }),
    });
    expect(bad.status).toBe(400);
  });

  it("lists leads with what they asked about", async () => {
    const { app, clock } = setup();
    await app.request(
      "/api/webhooks/messenger",
      messenger("bảng giá bao nhiêu", "m1", clock.now()),
    );
    const body = await (await app.request("/api/leads")).json();
    expect(body.leads).toEqual([
      expect.objectContaining({ channel: "messenger", interests: ["price-list"], stage: "new" }),
    ]);
  });

  it("health reports where data and jobs live", async () => {
    const { app } = setup();
    const health = await (await app.request("/api/health")).json();
    expect(health.database).toBe("none");
    expect(health.jobs).toEqual({ pending: 0, running: 0, done: 0, dead: 0 });
  });
});

describe("depsFromEnv automation", () => {
  it("uses Postgres for conversations, queue and reports when DATABASE_URL is set", () => {
    const d = depsFromEnv({ DATABASE_URL: "postgres://u:p@localhost:5432/aura" });
    expect(d.database).toBe("postgres");
    expect(d.inbox).toBe("postgres");
    expect(d.automation?.queue.constructor.name).toBe("PostgresJobQueue");
  });

  it("accepts the Neon / Vercel Postgres variable name", () => {
    expect(depsFromEnv({ POSTGRES_URL: "postgres://x" }).database).toBe("postgres");
  });

  it("configures follow-ups and the cron secret from env", () => {
    const d = depsFromEnv({
      FOLLOW_UP_ENABLED: "false",
      FOLLOW_UP_DELAY_MINUTES: "90",
      CRON_SECRET: "c",
    });
    expect(d.automation?.followUp).toEqual({ enabled: false, delayMinutes: 90 });
    expect(d.cronSecret).toBe("c");
    expect(d.database).toBe("none");
  });
});
