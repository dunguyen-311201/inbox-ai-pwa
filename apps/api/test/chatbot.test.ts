import {
  InMemoryAutoReplySettingsStore,
  InMemoryFaqStore,
  InMemoryInboxVersion,
  KeywordFaqMatcher,
  MockChannelGateway,
  RuleBasedClassifier,
  TemplateReplySuggester,
} from "@inbox/adapters";
import type { FaqEntryProps } from "@inbox/core";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app";

const FAQ: FaqEntryProps[] = [
  {
    id: "opening-hours",
    topic: "location",
    question: "Phòng khám mở cửa mấy giờ?",
    variants: ["mấy giờ mở cửa", "giờ làm việc"],
    answer: "Dạ phòng khám mở cửa 9:00–20:00 ạ.",
    quickLabel: "Giờ mở cửa",
    followUps: ["address"],
  },
  {
    id: "address",
    topic: "location",
    question: "Phòng khám ở đâu?",
    variants: ["địa chỉ", "ở đâu"],
    answer: "Dạ phòng khám ở 1 Đường A ạ.",
    quickLabel: "Địa chỉ",
    followUps: [],
  },
];

function setup(
  opts: {
    enabled?: boolean;
    adminToken?: string;
    pageSetup?: { setIceBreakers: (q: { question: string; payload: string }[]) => Promise<void> };
  } = {},
) {
  const gateway = new MockChannelGateway();
  const settings = new InMemoryAutoReplySettingsStore({
    enabled: opts.enabled ?? true,
    threshold: 0.7,
    handoffMessage: "Dạ chuyên viên sẽ phản hồi ngay ạ.",
  });
  const app = createApp({
    classifier: new RuleBasedClassifier(),
    suggester: new TemplateReplySuggester(),
    gateway,
    aiEnabled: false,
    model: "rule-based",
    rateLimitPerMinute: 1000,
    ...(opts.adminToken ? { adminToken: opts.adminToken } : {}),
    ...(opts.pageSetup ? { messenger: { pageSetup: opts.pageSetup } } : {}),
    chatbot: {
      faq: new InMemoryFaqStore(FAQ),
      matcher: new KeywordFaqMatcher(),
      settings,
    },
  });
  return { app, gateway, settings };
}

const json = (body: unknown, headers: Record<string, string> = {}) => ({
  method: "POST",
  headers: { "content-type": "application/json", ...headers },
  body: JSON.stringify(body),
});
const put = (body: unknown, headers: Record<string, string> = {}) => ({
  ...json(body, headers),
  method: "PUT",
});

const messengerEvent = (text: string, mid = "m1", extra: Record<string, unknown> = {}) => ({
  object: "page",
  entry: [
    {
      messaging: [
        { sender: { id: "PSID1" }, timestamp: Date.now(), message: { mid, text, ...extra } },
      ],
    },
  ],
});

describe("Chatbot auto-reply through the Messenger webhook", () => {
  it("answers FAQ questions and offers related questions as quick replies", async () => {
    const { app, gateway } = setup();
    const res = await app.request(
      "/api/webhooks/messenger",
      json(messengerEvent("mấy giờ mở cửa ạ")),
    );
    expect(res.status).toBe(200);
    expect(gateway.sent[0]).toMatchObject({
      channel: "messenger",
      recipientExternalId: "PSID1",
      text: "Dạ phòng khám mở cửa 9:00–20:00 ạ.",
      quickReplies: [{ title: "Địa chỉ", payload: "FAQ:address" }],
    });
    const list = await (await app.request("/api/conversations")).json();
    expect(list.conversations[0].messages.at(-1)).toMatchObject({ sentBy: "bot" });
  });

  it("answers a tapped starter question (postback)", async () => {
    const { app, gateway } = setup();
    await app.request(
      "/api/webhooks/messenger",
      json({
        object: "page",
        entry: [
          {
            messaging: [
              {
                sender: { id: "PSID2" },
                timestamp: Date.now(),
                postback: { mid: "pb1", title: "Phòng khám ở đâu?", payload: "FAQ:address" },
              },
            ],
          },
        ],
      }),
    );
    expect(gateway.sent[0]).toMatchObject({ recipientExternalId: "PSID2" });
    expect(gateway.sent[0]?.text).toContain("1 Đường A");
  });

  it("answers a tapped quick reply", async () => {
    const { app, gateway } = setup();
    await app.request(
      "/api/webhooks/messenger",
      json(messengerEvent("Địa chỉ", "m2", { quick_reply: { payload: "FAQ:address" } })),
    );
    expect(gateway.sent[0]?.text).toContain("1 Đường A");
  });

  it("hands complaints to a human and flags the conversation", async () => {
    const { app, gateway } = setup();
    await app.request(
      "/api/webhooks/messenger",
      json(messengerEvent("làm xong bị sưng đỏ rát quá")),
    );
    expect(gateway.sent.map((s) => s.text)).toEqual(["Dạ chuyên viên sẽ phản hồi ngay ạ."]);
    const list = await (await app.request("/api/conversations")).json();
    expect(list.conversations[0].handoff.reason).toBe("complication");
  });

  it("does not send anything while auto-reply is off", async () => {
    const { app, gateway } = setup({ enabled: false });
    await app.request("/api/webhooks/messenger", json(messengerEvent("mấy giờ mở cửa ạ")));
    expect(gateway.sent).toHaveLength(0);
  });
});

describe("Webhook latency", () => {
  it("stores the message and auto-replies before the (slow) AI classification runs", async () => {
    const gateway = new MockChannelGateway();
    const inboxVersion = new InMemoryInboxVersion();
    const initial = await inboxVersion.get();
    const seen: { sent: number; versionChanged: boolean }[] = [];
    const rules = new RuleBasedClassifier();
    const app = createApp({
      classifier: {
        classify: async (input) => {
          seen.push({
            sent: gateway.sent.length,
            versionChanged: (await inboxVersion.get()) !== initial,
          });
          return rules.classify(input);
        },
      },
      suggester: new TemplateReplySuggester(),
      gateway,
      aiEnabled: true,
      model: "test",
      inboxVersion,
      chatbot: {
        faq: new InMemoryFaqStore(FAQ),
        matcher: new KeywordFaqMatcher(),
        settings: new InMemoryAutoReplySettingsStore({
          enabled: true,
          threshold: 0.7,
          handoffMessage: "",
        }),
      },
    });
    await app.request("/api/webhooks/messenger", json(messengerEvent("mấy giờ mở cửa ạ")));
    expect(seen).toEqual([{ sent: 1, versionChanged: true }]);
    const list = await (await app.request("/api/conversations")).json();
    expect(list.conversations[0].classification).not.toBeNull();
  });
});

describe("FAQ admin API", () => {
  it("lists the FAQ with its version", async () => {
    const { app } = setup();
    const body = await (await app.request("/api/faq")).json();
    expect(body.entries.map((e: { id: string }) => e.id)).toEqual(["opening-hours", "address"]);
    expect(body.version).toBeTruthy();
  });

  it("replaces the FAQ (new version) and rejects invalid entries", async () => {
    const { app } = setup({ adminToken: "s3cret" });
    const auth = { "x-admin-token": "s3cret" };
    expect((await app.request("/api/faq", put({ entries: FAQ }))).status).toBe(401);
    const before = (await (await app.request("/api/faq")).json()).version;
    const ok = await app.request("/api/faq", put({ entries: FAQ.slice(1) }, auth));
    expect(ok.status).toBe(200);
    expect((await ok.json()).version).not.toBe(before);
    const bad = await app.request(
      "/api/faq",
      put({ entries: [{ ...FAQ[0], followUps: ["missing"] }] }, auth),
    );
    expect(bad.status).toBe(400);
  });

  it("tries a question against the FAQ without sending anything", async () => {
    const { app } = setup();
    const r = await (
      await app.request("/api/faq/match", json({ text: "phòng khám ở đâu" }))
    ).json();
    expect(r.match).toMatchObject({ entryId: "address", question: "Phòng khám ở đâu?" });
    const h = await (
      await app.request("/api/faq/match", json({ text: "đang mang thai làm được không" }))
    ).json();
    expect(h.handoff).toEqual({ handoff: true, reason: "medical" });
  });

  it("reads and updates the auto-reply settings", async () => {
    const { app, settings } = setup({ enabled: false, adminToken: "s3cret" });
    expect((await (await app.request("/api/chatbot/settings")).json()).enabled).toBe(false);
    const res = await app.request(
      "/api/chatbot/settings",
      put(
        { enabled: true, threshold: 0.8, handoffMessage: "Chờ chút ạ" },
        { "x-admin-token": "s3cret" },
      ),
    );
    expect(res.status).toBe(200);
    expect((await settings.get()).threshold).toBe(0.8);
    expect(
      (
        await app.request(
          "/api/chatbot/settings",
          put({ enabled: true, threshold: 3 }, { "x-admin-token": "s3cret" }),
        )
      ).status,
    ).toBe(400);
  });

  it("reports how much the bot handled on its own", async () => {
    const { app } = setup();
    await app.request("/api/webhooks/messenger", json(messengerEvent("mấy giờ mở cửa ạ")));
    const stats = await (await app.request("/api/chatbot/stats")).json();
    expect(stats).toMatchObject({ conversations: 1, botReplies: 1, handoffs: 0 });
  });
});

describe("Starter questions (Messenger ice breakers)", () => {
  it("lists the questions customers can tap before typing", async () => {
    const { app } = setup();
    const body = await (await app.request("/api/chatbot/starters")).json();
    expect(body).toEqual({
      messenger: false,
      starters: [
        { id: "opening-hours", question: "Phòng khám mở cửa mấy giờ?", needsOwnerInput: false },
        { id: "address", question: "Phòng khám ở đâu?", needsOwnerInput: false },
      ],
    });
  });

  it("puts the most asked questions first", async () => {
    const { app } = setup();
    await app.request("/api/webhooks/messenger", json(messengerEvent("địa chỉ ở đâu", "a1")));
    const body = await (await app.request("/api/chatbot/starters")).json();
    expect(body.starters[0].id).toBe("address");
  });

  it("publishes them to the Messenger page (admin only)", async () => {
    const published: { question: string; payload: string }[][] = [];
    const { app } = setup({
      adminToken: "secret",
      pageSetup: { setIceBreakers: async (q) => void published.push(q) },
    });
    expect((await app.request("/api/chatbot/starters/publish", json({}))).status).toBe(401);
    const res = await app.request(
      "/api/chatbot/starters/publish",
      json({}, { "x-admin-token": "secret" }),
    );
    expect(res.status).toBe(200);
    expect(published[0]).toEqual([
      { question: "Phòng khám mở cửa mấy giờ?", payload: "FAQ:opening-hours" },
      { question: "Phòng khám ở đâu?", payload: "FAQ:address" },
    ]);
  });

  it("explains when Messenger is not connected", async () => {
    const { app } = setup();
    const res = await app.request("/api/chatbot/starters/publish", json({}));
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe("messenger_not_connected");
  });
});

describe("Auto-reply log (why the bot did or did not answer)", () => {
  it("records each incoming message with the bot's decision, newest first", async () => {
    const { app } = setup();
    await app.request("/api/webhooks/messenger", json(messengerEvent("mấy giờ mở cửa ạ", "m1")));
    const stats = (await (await app.request("/api/chatbot/stats")).json()) as {
      recent: { channel: string; customer: string; action: string; reason?: string; at: string }[];
    };
    expect(stats.recent[0]).toMatchObject({
      channel: "messenger",
      customer: "Khách Messenger SID1",
      action: "replied",
    });
    expect(stats.recent[0]?.at).toBeTruthy();
  });

  it("records the reason when auto-reply is off", async () => {
    const { app } = setup({ enabled: false });
    await app.request("/api/webhooks/messenger", json(messengerEvent("mấy giờ mở cửa ạ")));
    const stats = (await (await app.request("/api/chatbot/stats")).json()) as {
      recent: { action: string; reason?: string }[];
    };
    expect(stats.recent[0]).toMatchObject({ action: "skipped", reason: "disabled" });
  });

  it("records the channel's error when sending the reply fails", async () => {
    const { app, gateway } = setup();
    gateway.send = async () => {
      throw new Error("Messenger send failed: (#551) This person isn't available right now.");
    };
    await app.request("/api/webhooks/messenger", json(messengerEvent("mấy giờ mở cửa ạ")));
    const stats = (await (await app.request("/api/chatbot/stats")).json()) as {
      recent: { action: string; reason?: string; error?: string }[];
    };
    expect(stats.recent[0]).toMatchObject({ action: "skipped", reason: "send_failed" });
    expect(stats.recent[0]?.error).toContain("isn't available");
  });
});
