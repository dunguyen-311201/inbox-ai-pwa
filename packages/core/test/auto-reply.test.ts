import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AutoReplyToCustomer, PHOTO_RECEIVED_MESSAGE } from "../src/application/auto-reply";
import type {
  AutoReplySettings,
  AutoReplySettingsStore,
  FaqMatch,
  FaqMatcher,
  FaqStore,
  SafetyPolicy,
} from "../src/application/ports";
import type { Channel } from "../src/domain/channel";
import { Conversation } from "../src/domain/conversation";
import { FaqEntry, FaqKnowledgeBase } from "../src/domain/faq";
import { FixedClock, InMemoryRepo, RecordingGateway, SeqIds } from "./fakes";

const ENTRIES = [
  FaqEntry.create({
    id: "hours",
    topic: "location",
    question: "Phòng khám mở cửa mấy giờ?",
    variants: [],
    answer: "Dạ phòng khám mở cửa 9:00–20:00 ạ.",
    quickLabel: "Giờ mở cửa",
    followUps: ["address", "price"],
  }),
  FaqEntry.create({
    id: "address",
    topic: "location",
    question: "Phòng khám ở đâu?",
    variants: [],
    answer: "Dạ phòng khám ở 1 Đường A ạ.",
    quickLabel: "Địa chỉ",
    followUps: [],
  }),
  FaqEntry.create({
    id: "price",
    topic: "pricing",
    question: "Giá trị mụn bao nhiêu?",
    variants: [],
    answer: "Dạ liệu trình trị mụn từ [[GIÁ]] ạ.",
    quickLabel: "Bảng giá",
    followUps: [],
  }),
];

ENTRIES.push(
  FaqEntry.create({
    id: "map",
    topic: "location",
    question: "Chỉ đường đến phòng khám",
    variants: [],
    answer: "Dạ Aura Clinic ở 1 Đường A, bạn bấm Xem bản đồ để chỉ đường ạ.",
    quickLabel: "Chỉ đường",
    followUps: ["hours"],
    link: { title: "Xem bản đồ", url: "https://maps.app.goo.gl/abc" },
  }),
);

class StaticFaqStore implements FaqStore {
  async load() {
    return { version: "v1", kb: FaqKnowledgeBase.create(ENTRIES) };
  }
  async replace() {
    return { version: "v2" };
  }
}

class StubMatcher implements FaqMatcher {
  calls: string[] = [];
  constructor(
    public result: FaqMatch | null,
    private readonly fail = false,
  ) {}
  async match(input: { text: string }) {
    this.calls.push(input.text);
    if (this.fail) throw new Error("matcher down");
    return this.result;
  }
}

const safety: SafetyPolicy = {
  assess: (text) =>
    /sưng|đau/.test(text) ? { handoff: true, reason: "medical" } : { handoff: false },
};

class MemorySettings implements AutoReplySettingsStore {
  constructor(public value: AutoReplySettings) {}
  async get() {
    return this.value;
  }
  async save(s: AutoReplySettings) {
    this.value = s;
  }
}

class QuickReplyGateway extends RecordingGateway {
  quick: ({ title: string; payload: string }[] | undefined)[] = [];
  buttons: ({ title: string; url: string }[] | undefined)[] = [];
  typing: (boolean | undefined)[] = [];
  fail = false;
  override async send(input: {
    channel: string;
    recipientExternalId: string;
    text: string;
    quickReplies?: { title: string; payload: string }[];
    buttons?: { title: string; url: string }[];
    typing?: boolean;
  }) {
    if (this.fail) throw new Error("Messenger send failed: outside window");
    this.typing.push(input.typing);
    this.quick.push(input.quickReplies);
    this.buttons.push(input.buttons);
    return super.send(input);
  }
}

let repo: InMemoryRepo;
let clock: FixedClock;
let gateway: QuickReplyGateway;
let settings: MemorySettings;

beforeEach(() => {
  repo = new InMemoryRepo();
  clock = new FixedClock(new Date("2026-12-01T09:00:00Z"));
  gateway = new QuickReplyGateway();
  settings = new MemorySettings({
    enabled: true,
    threshold: 0.7,
    handoffMessage: "Dạ chuyên viên sẽ phản hồi bạn sớm ạ.",
  });
});

async function seed(text: string, channel: Channel = "messenger", sentAt = clock.now()) {
  const c = Conversation.open({
    id: "conv-1",
    channel,
    customer: { externalId: "psid-1", displayName: "Lan" },
    openedAt: sentAt,
  });
  c.receiveCustomerMessage({ id: `mid-${c.messages.length + 1}`, text, sentAt });
  await repo.save(c);
  return c;
}

const make = (matcher: FaqMatcher) =>
  new AutoReplyToCustomer(
    repo,
    new StaticFaqStore(),
    matcher,
    safety,
    settings,
    gateway,
    clock,
    new SeqIds(),
  );

describe("AutoReplyToCustomer", () => {
  it("does nothing while auto-reply is turned off", async () => {
    settings.value = { ...settings.value, enabled: false };
    await seed("mấy giờ mở cửa");
    const out = await make(
      new StubMatcher({ entryId: "hours", confidence: 1, source: "x" }),
    ).execute({ conversationId: "conv-1" });
    expect(out).toEqual({ action: "skipped", reason: "disabled" });
    expect(gateway.sent).toHaveLength(0);
  });

  it("answers a confident FAQ match and offers follow-up questions as quick replies", async () => {
    await seed("mấy giờ mở cửa vậy shop");
    const out = await make(
      new StubMatcher({ entryId: "hours", confidence: 0.9, source: "keyword" }),
    ).execute({ conversationId: "conv-1" });

    expect(out).toMatchObject({ action: "replied", faqId: "hours", source: "keyword" });
    expect(gateway.sent[0]?.text).toContain("9:00–20:00");
    // The customer sees "typing…" before the bot's answer lands.
    expect(gateway.typing[0]).toBe(true);
    expect(gateway.quick[0]).toEqual([
      { title: "Địa chỉ", payload: "FAQ:address" },
      { title: "Bảng giá", payload: "FAQ:price" },
    ]);
    const saved = await repo.findById("conv-1");
    expect(saved?.messages.at(-1)).toMatchObject({ direction: "outbound", sentBy: "bot" });
  });

  it("answers a tapped quick reply directly, without running the matcher", async () => {
    await seed("Địa chỉ");
    const matcher = new StubMatcher(null);
    const out = await make(matcher).execute({
      conversationId: "conv-1",
      quickReplyPayload: "FAQ:address",
    });
    expect(out).toMatchObject({ action: "replied", faqId: "address", source: "quick_reply" });
    expect(matcher.calls).toHaveLength(0);
    expect(gateway.quick[0]).toBeUndefined();
  });

  it("leaves low-confidence matches to a human, pre-filling the FAQ answer as a suggestion", async () => {
    await seed("ở chỗ nào nhỉ");
    const out = await make(
      new StubMatcher({ entryId: "address", confidence: 0.5, source: "keyword" }),
    ).execute({ conversationId: "conv-1" });
    expect(out).toEqual({ action: "skipped", reason: "low_confidence", faqId: "address" });
    expect(gateway.sent).toHaveLength(0);
    const saved = await repo.findById("conv-1");
    expect(saved?.suggestions[0]?.text).toContain("1 Đường A");
  });

  it("never auto-sends an answer that still has placeholders", async () => {
    await seed("giá trị mụn bao nhiêu");
    const out = await make(
      new StubMatcher({ entryId: "price", confidence: 0.95, source: "keyword" }),
    ).execute({ conversationId: "conv-1" });
    expect(out).toEqual({ action: "skipped", reason: "needs_owner_input", faqId: "price" });
    expect(gateway.sent).toHaveLength(0);
  });

  it("hands medical questions to a human and sends the holding message only once", async () => {
    await seed("em bị sưng sau khi tiêm thì sao ạ");
    const uc = make(new StubMatcher({ entryId: "hours", confidence: 1, source: "keyword" }));
    expect(await uc.execute({ conversationId: "conv-1" })).toEqual({
      action: "handoff",
      reason: "medical",
    });
    expect(gateway.sent.map((s) => s.text)).toEqual(["Dạ chuyên viên sẽ phản hồi bạn sớm ạ."]);
    expect(gateway.typing).toEqual([true]);
    const c = await repo.findById("conv-1");
    expect(c?.handoff?.reason).toBe("medical");

    c?.receiveCustomerMessage({ id: "mid-9", text: "vẫn còn đau", sentAt: clock.now() });
    if (c) await repo.save(c);
    await uc.execute({ conversationId: "conv-1" });
    expect(gateway.sent).toHaveLength(1);
  });

  it("hands over when the customer asks the same thing again after the bot answered", async () => {
    await seed("mấy giờ mở cửa");
    const uc = make(new StubMatcher({ entryId: "hours", confidence: 0.9, source: "keyword" }));
    await uc.execute({ conversationId: "conv-1" });
    const c = await repo.findById("conv-1");
    c?.receiveCustomerMessage({ id: "mid-2", text: "mở cửa lúc mấy giờ", sentAt: clock.now() });
    if (c) await repo.save(c);
    expect(await uc.execute({ conversationId: "conv-1" })).toEqual({
      action: "handoff",
      reason: "repeated_question",
    });
    expect((await repo.findById("conv-1"))?.handoff?.reason).toBe("repeated_question");
  });

  it("answers the same question again once some time has passed (e.g. a greeting next day)", async () => {
    await seed("mấy giờ mở cửa");
    const uc = make(new StubMatcher({ entryId: "hours", confidence: 0.9, source: "keyword" }));
    await uc.execute({ conversationId: "conv-1" });
    clock.current = new Date(clock.current.getTime() + 2 * 3_600_000);
    const c = await repo.findById("conv-1");
    c?.receiveCustomerMessage({ id: "mid-2", text: "mấy giờ mở cửa", sentAt: clock.now() });
    if (c) await repo.save(c);
    expect(await uc.execute({ conversationId: "conv-1" })).toMatchObject({ action: "replied" });
  });

  it("ignores a re-delivered webhook for a message that was already answered", async () => {
    await seed("mấy giờ mở cửa");
    const uc = make(new StubMatcher({ entryId: "hours", confidence: 0.9, source: "keyword" }));
    await uc.execute({ conversationId: "conv-1" });
    expect(await uc.execute({ conversationId: "conv-1" })).toEqual({
      action: "skipped",
      reason: "already_answered",
    });
    expect(gateway.sent).toHaveLength(1);
  });

  it("stays quiet while a human owns the conversation", async () => {
    const c = await seed("mấy giờ mở cửa");
    c.requestHuman("medical", clock.now());
    await repo.save(c);
    const out = await make(
      new StubMatcher({ entryId: "hours", confidence: 1, source: "keyword" }),
    ).execute({ conversationId: "conv-1" });
    expect(out).toEqual({ action: "skipped", reason: "human_handling" });
  });

  it("respects the Messenger 24 hour window", async () => {
    await seed("mấy giờ mở cửa", "messenger", new Date("2026-11-29T09:00:00Z"));
    const out = await make(
      new StubMatcher({ entryId: "hours", confidence: 1, source: "keyword" }),
    ).execute({ conversationId: "conv-1" });
    expect(out).toEqual({ action: "skipped", reason: "outside_window" });
  });

  it("lists follow-up questions as text on channels without quick replies", async () => {
    await seed("mấy giờ mở cửa", "zalo");
    await make(new StubMatcher({ entryId: "hours", confidence: 1, source: "keyword" })).execute({
      conversationId: "conv-1",
    });
    expect(gateway.quick[0]).toBeUndefined();
    expect(gateway.sent[0]?.text).toContain("• Phòng khám ở đâu?");
  });

  it("degrades to human review when the matcher or the channel fails", async () => {
    await seed("mấy giờ mở cửa");
    expect(await make(new StubMatcher(null, true)).execute({ conversationId: "conv-1" })).toEqual({
      action: "skipped",
      reason: "no_match",
    });
    gateway.fail = true;
    const out = await make(
      new StubMatcher({ entryId: "hours", confidence: 1, source: "keyword" }),
    ).execute({ conversationId: "conv-1" });
    expect(out).toMatchObject({ action: "skipped", reason: "send_failed" });
  });
});

describe("Conversation handoff", () => {
  it("clears the handoff when a human agent replies, but not when the bot does", async () => {
    const c = await seed("đau quá");
    c.requestHuman("medical", clock.now());
    c.reply({ id: "b1", text: "Dạ chờ chút ạ", sentAt: clock.now() }, { by: "bot", faqId: "x" });
    expect(c.botAnswered("x")).toBe(true);
    expect(c.handoff).not.toBeNull();
    c.reply({ id: "h1", text: "Chào chị, em là bác sĩ", sentAt: clock.now() });
    expect(c.handoff).toBeNull();
    const back = Conversation.fromSnapshot(c.toSnapshot());
    expect(back.messages.find((m) => m.id === "b1")?.sentBy).toBe("bot");
  });
});

describe("Address script with a map button", () => {
  it("sends the map as a URL button on Messenger", async () => {
    await seed("chỉ đường giúp em");
    await make(new StubMatcher({ entryId: "map", confidence: 0.95, source: "keyword" })).execute({
      conversationId: "conv-1",
    });
    expect(gateway.buttons[0]).toEqual([
      { title: "Xem bản đồ", url: "https://maps.app.goo.gl/abc" },
    ]);
    expect(gateway.quick[0]).toEqual([{ title: "Giờ mở cửa", payload: "FAQ:hours" }]);
  });

  it("puts the map link in the text on channels without buttons", async () => {
    await seed("chỉ đường giúp em", "zalo");
    await make(new StubMatcher({ entryId: "map", confidence: 0.95, source: "keyword" })).execute({
      conversationId: "conv-1",
    });
    expect(gateway.buttons[0]).toBeUndefined();
    expect(gateway.sent[0]?.text).toContain("Xem bản đồ: https://maps.app.goo.gl/abc");
  });

  it("treats a placeholder map link as owner input still missing", () => {
    const e = FaqEntry.create({
      id: "x",
      topic: "location",
      question: "Ở đâu?",
      variants: [],
      answer: "Dạ ở 1 Đường A ạ.",
      quickLabel: "Địa chỉ",
      followUps: [],
      link: { title: "Xem bản đồ", url: "[[LINK GOOGLE MAPS]]" },
    });
    expect(e.needsOwnerInput()).toBe(true);
  });
});

describe("Asking the customer back when unsure", () => {
  const unsure = () =>
    new StubMatcher({
      entryId: "address",
      confidence: 0.45,
      source: "keyword",
      alternatives: [
        { entryId: "address", confidence: 0.45 },
        { entryId: "hours", confidence: 0.4 },
      ],
    });

  it("asks which topic the customer means, offering the closest questions as buttons", async () => {
    settings.value = { ...settings.value, clarify: true };
    await seed("cho hỏi chỗ đó");
    const out = await make(unsure()).execute({ conversationId: "conv-1" });
    expect(out).toEqual({ action: "clarified", options: ["address", "hours"] });
    expect(gateway.sent[0]?.text).toMatch(/muốn hỏi/);
    expect(gateway.quick[0]).toEqual([
      { title: "Địa chỉ", payload: "FAQ:address" },
      { title: "Giờ mở cửa", payload: "FAQ:hours" },
    ]);
  });

  it("hands over if the customer is still unclear after being asked once", async () => {
    settings.value = { ...settings.value, clarify: true };
    await seed("cho hỏi chỗ đó");
    const uc = make(unsure());
    await uc.execute({ conversationId: "conv-1" });
    const c = await repo.findById("conv-1");
    c?.receiveCustomerMessage({ id: "mid-2", text: "ý là cái kia", sentAt: clock.now() });
    if (c) await repo.save(c);
    expect(await uc.execute({ conversationId: "conv-1" })).toEqual({
      action: "handoff",
      reason: "unclear",
    });
  });
});

describe("Greetings and photos", () => {
  beforeEach(() => {
    ENTRIES.push(
      FaqEntry.create({
        id: "greeting",
        topic: "booking",
        question: "Xin chào",
        variants: ["hi"],
        answer: "Dạ Aura Clinic xin chào bạn ạ!",
        quickLabel: "Chào",
        followUps: ["address", "hours"],
      }),
    );
  });
  afterEach(() => {
    ENTRIES.pop();
  });

  it("greets again when the customer says hi twice, instead of calling staff", async () => {
    await seed("hi");
    const uc = make(new StubMatcher({ entryId: "greeting", confidence: 0.88, source: "keyword" }));
    await uc.execute({ conversationId: "conv-1" });
    const c = await repo.findById("conv-1");
    c?.receiveCustomerMessage({ id: "mid-2", text: "Hi", sentAt: clock.now() });
    if (c) await repo.save(c);

    expect(await uc.execute({ conversationId: "conv-1" })).toMatchObject({
      action: "replied",
      faqId: "greeting",
    });
    expect((await repo.findById("conv-1"))?.handoff).toBeNull();
  });

  it("hands a photo to staff with a 'received your photo' message, without asking back", async () => {
    settings.value = { ...settings.value, clarify: true };
    await seed("[Hình ảnh]");
    const matcher = new StubMatcher(null);
    const out = await make(matcher).execute({ conversationId: "conv-1" });

    expect(out).toEqual({ action: "handoff", reason: "attachment" });
    expect(matcher.calls).toEqual([]);
    expect(gateway.sent.map((s) => s.text)).toEqual([PHOTO_RECEIVED_MESSAGE]);
    expect((await repo.findById("conv-1"))?.handoff?.reason).toBe("attachment");
  });

  it("ignores a sticker", async () => {
    await seed("[Sticker]", "zalo");
    expect(await make(new StubMatcher(null)).execute({ conversationId: "conv-1" })).toEqual({
      action: "skipped",
      reason: "sticker",
    });
    expect(gateway.sent).toHaveLength(0);
  });
});
