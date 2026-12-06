import { describe, expect, it } from "vitest";
import { ScheduleFollowUp, SendFollowUp } from "../src/application/follow-up";
import type { ChannelGateway, FaqStore } from "../src/application/ports";
import type { Channel } from "../src/domain/channel";
import { Conversation } from "../src/domain/conversation";
import { FaqEntry, FaqKnowledgeBase } from "../src/domain/faq";
import { FOLLOW_UP_MARKER } from "../src/domain/follow-up";
import { FakeJobQueue, FixedClock, InMemoryRepo, SeqIds } from "./fakes";

const entry = (id: string, topic: FaqEntry["topic"], label: string) =>
  FaqEntry.create({
    id,
    topic,
    question: `Câu hỏi ${id}?`,
    variants: [],
    answer: `Trả lời ${id}`,
    quickLabel: label,
    followUps: [],
  });

const KB = FaqKnowledgeBase.create([
  entry("greeting", "booking", "Chào"),
  entry("price-list", "pricing", "Bảng giá"),
  entry("address", "location", "Địa chỉ"),
  entry("book-appointment", "booking", "Đặt lịch"),
  entry("free-skin-check", "booking", "Soi da miễn phí"),
  FaqEntry.create({
    id: "current-promotion",
    topic: "promotion",
    question: "Đang có ưu đãi gì?",
    variants: [],
    answer: "Dạ tháng này giảm [[%]] ạ.",
    quickLabel: "Ưu đãi",
    followUps: [],
  }),
]);

const faq: FaqStore = {
  load: async () => ({ version: "v1", kb: KB }),
  replace: async () => ({ version: "v2" }),
};

class Gateway implements ChannelGateway {
  sent: Parameters<ChannelGateway["send"]>[0][] = [];
  fail = false;
  async send(input: Parameters<ChannelGateway["send"]>[0]) {
    if (this.fail) throw new Error("(#10) outside allowed window");
    this.sent.push(input);
    return { externalMessageId: `mid-${this.sent.length}` };
  }
}

const T0 = new Date("2026-12-05T02:00:00Z");
const minutes = (n: number) => new Date(T0.getTime() + n * 60_000);

/** Customer asked, the bot answered `faqId` at T0+1min. */
async function setup(faqId: string, channel: Channel = "messenger") {
  const repo = new InMemoryRepo();
  const c = Conversation.open({
    id: "c1",
    channel,
    customer: { externalId: "psid-1", displayName: "Lan" },
    openedAt: T0,
  });
  c.receiveCustomerMessage({ id: "m1", text: "Bảng giá trị mụn sao ạ?", sentAt: T0 });
  c.reply({ id: "b1", text: "Trả lời", sentAt: minutes(1) }, { by: "bot", faqId });
  await repo.save(c);
  const queue = new FakeJobQueue();
  const clock = new FixedClock(minutes(1));
  const schedule = new ScheduleFollowUp(repo, faq, queue, clock, {
    enabled: true,
    delayMinutes: 180,
  });
  const gateway = new Gateway();
  const send = new SendFollowUp(repo, faq, gateway, clock, new SeqIds());
  return { repo, c, queue, clock, schedule, gateway, send };
}

describe("ScheduleFollowUp", () => {
  it("queues one follow-up a few hours after the bot answered a price/service question", async () => {
    const { schedule, queue } = await setup("price-list");
    const r = await schedule.execute({ conversationId: "c1", faqId: "price-list" });
    expect(r).toEqual({ scheduled: true, runAt: minutes(181) });
    expect(queue.jobs).toHaveLength(1);
    expect(queue.jobs[0]).toMatchObject({
      type: "follow_up",
      payload: { conversationId: "c1", afterMessageId: "b1" },
      runAt: minutes(181),
      dedupeKey: "follow_up:c1:b1",
    });
    // A webhook delivered twice must not queue a second follow-up.
    expect(await schedule.execute({ conversationId: "c1", faqId: "price-list" })).toEqual({
      scheduled: false,
      reason: "duplicate",
    });
  });

  it("does not follow up on small talk or practical questions (greeting, address)", async () => {
    const a = await setup("greeting");
    expect(await a.schedule.execute({ conversationId: "c1", faqId: "greeting" })).toEqual({
      scheduled: false,
      reason: "not_a_lead_signal",
    });
    const b = await setup("address");
    expect((await b.schedule.execute({ conversationId: "c1", faqId: "address" })).scheduled).toBe(
      false,
    );
  });

  it("is off when disabled", async () => {
    const { repo, queue, clock } = await setup("price-list");
    const off = new ScheduleFollowUp(repo, faq, queue, clock, { enabled: false, delayMinutes: 1 });
    expect(await off.execute({ conversationId: "c1", faqId: "price-list" })).toEqual({
      scheduled: false,
      reason: "disabled",
    });
  });

  it("never plans a message after the channel's reply window closes (Messenger 24 h)", async () => {
    const { repo, queue, clock } = await setup("price-list");
    const late = new ScheduleFollowUp(repo, faq, queue, clock, {
      enabled: true,
      delayMinutes: 25 * 60,
    });
    expect(await late.execute({ conversationId: "c1", faqId: "price-list" })).toEqual({
      scheduled: false,
      reason: "outside_window",
    });
  });
});

describe("SendFollowUp (job handler)", () => {
  const job = { id: "j1", type: "follow_up" as const, runAt: minutes(181), attempts: 1 };
  const payload = { conversationId: "c1", afterMessageId: "b1" };

  it("nudges a quiet customer once, with booking buttons the bot can answer", async () => {
    const { send, gateway, repo, clock } = await setup("price-list");
    clock.current = minutes(181);
    expect(await send.handle({ ...job, payload })).toBe("sent");
    expect(gateway.sent).toHaveLength(1);
    expect(gateway.sent[0]?.quickReplies?.map((q) => q.payload)).toEqual([
      "FAQ:book-appointment",
      "FAQ:free-skin-check",
    ]);
    const conv = await repo.findById("c1");
    expect(conv?.messages.at(-1)).toMatchObject({ sentBy: "bot", faqId: FOLLOW_UP_MARKER });
  });

  it("lists the options as text on channels without buttons", async () => {
    const { send, gateway, clock } = await setup("price-list", "zalo");
    clock.current = minutes(181);
    await send.handle({ ...job, payload });
    expect(gateway.sent[0]?.quickReplies).toBeUndefined();
    expect(gateway.sent[0]?.text).toContain("• Câu hỏi book-appointment?");
  });

  it("stays quiet when the customer (or staff) wrote after the bot", async () => {
    const { send, gateway, repo, c, clock } = await setup("price-list");
    c.receiveCustomerMessage({ id: "m2", text: "Cảm ơn shop", sentAt: minutes(30) });
    await repo.save(c);
    clock.current = minutes(181);
    expect(await send.handle({ ...job, payload })).toBe("skipped:conversation_moved_on");
    expect(gateway.sent).toHaveLength(0);
  });

  it("stays quiet while a person handles the conversation", async () => {
    const { send, gateway, repo, c, clock } = await setup("price-list");
    c.requestHuman("negotiation", minutes(2));
    await repo.save(c);
    clock.current = minutes(181);
    expect(await send.handle({ ...job, payload })).toBe("skipped:human_handling");
    expect(gateway.sent).toHaveLength(0);
  });

  it("skips when the reply window has closed (e.g. the worker was down)", async () => {
    const { send, gateway, clock } = await setup("price-list");
    clock.current = minutes(25 * 60);
    expect(await send.handle({ ...job, payload })).toBe("skipped:outside_window");
    expect(gateway.sent).toHaveLength(0);
  });

  it("skips a conversation that no longer exists", async () => {
    const { send } = await setup("price-list");
    expect(
      await send.handle({ ...job, payload: { conversationId: "nope", afterMessageId: "x" } }),
    ).toBe("skipped:not_found");
  });

  it("throws on channel errors so the queue retries", async () => {
    const { send, gateway, clock } = await setup("price-list");
    clock.current = minutes(181);
    gateway.fail = true;
    await expect(send.handle({ ...job, payload })).rejects.toThrow(/window/);
  });
});
