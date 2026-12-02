import { beforeEach, describe, expect, it } from "vitest";
import { GenerateReplySuggestions } from "../src/application/generate-reply-suggestions";
import { GetInboxStats } from "../src/application/get-inbox-stats";
import { ListInbox } from "../src/application/list-inbox";
import { ReceiveIncomingMessage } from "../src/application/receive-incoming-message";
import { SendImageReply, SendReply } from "../src/application/send-reply";
import { Classification } from "../src/domain/classification";
import { DomainError } from "../src/domain/errors";
import {
  FailingClassifier,
  FixedClock,
  InMemoryRepo,
  RecordingGateway,
  SeqIds,
  StubClassifier,
  StubSuggester,
} from "./fakes";

let repo: InMemoryRepo;
let clock: FixedClock;
let ids: SeqIds;

beforeEach(() => {
  repo = new InMemoryRepo();
  clock = new FixedClock();
  ids = new SeqIds();
});

const incoming = (over: Partial<Parameters<ReceiveIncomingMessage["execute"]>[0]> = {}) => ({
  channel: "messenger" as const,
  externalMessageId: "mid-1",
  customer: { externalId: "psid-1", displayName: "Minh" },
  text: "Cho mình đặt 2 áo size M",
  sentAt: new Date("2026-12-01T08:59:00Z"),
  ...over,
});

describe("ReceiveIncomingMessage", () => {
  it("opens a conversation, stores the message and classifies it", async () => {
    const classifier = new StubClassifier();
    const uc = new ReceiveIncomingMessage(repo, classifier, clock, ids);
    const { conversation } = await uc.execute(incoming());
    expect(conversation.channel).toBe("messenger");
    expect(conversation.messages).toHaveLength(1);
    expect(conversation.classification?.category).toBe("order");
    expect(classifier.calls).toEqual(["Cho mình đặt 2 áo size M"]);
    expect(await repo.list()).toHaveLength(1);
  });

  it("appends to the existing conversation of the same customer and channel", async () => {
    const uc = new ReceiveIncomingMessage(repo, new StubClassifier(), clock, ids);
    await uc.execute(incoming());
    await uc.execute(incoming({ externalMessageId: "mid-2", text: "Giao trong hôm nay nhé" }));
    const all = await repo.list();
    expect(all).toHaveLength(1);
    expect(all[0]?.messages).toHaveLength(2);
  });

  it("same customer id on another channel is another conversation", async () => {
    const uc = new ReceiveIncomingMessage(repo, new StubClassifier(), clock, ids);
    await uc.execute(incoming());
    await uc.execute(incoming({ channel: "zalo", externalMessageId: "z-1" }));
    expect(await repo.list()).toHaveLength(2);
  });

  it("still stores the message when classification fails", async () => {
    const uc = new ReceiveIncomingMessage(repo, new FailingClassifier(), clock, ids);
    const { conversation, classificationError } = await uc.execute(incoming());
    expect(conversation.messages).toHaveLength(1);
    expect(conversation.classification).toBeNull();
    expect(classificationError).toBe("AI down");
  });
});

describe("GenerateReplySuggestions", () => {
  it("attaches suggestions built from conversation history", async () => {
    await new ReceiveIncomingMessage(repo, new StubClassifier(), clock, ids).execute(incoming());
    const [conv] = await repo.list();
    const suggester = new StubSuggester();
    const result = await new GenerateReplySuggestions(repo, suggester).execute({
      conversationId: conv!.id,
    });
    expect(result.map((s) => s.tone)).toEqual(["friendly", "formal"]);
    expect(suggester.lastHistoryLength).toBe(1);
    expect((await repo.findById(conv!.id))?.suggestions).toHaveLength(2);
  });

  it("throws for unknown conversation", async () => {
    await expect(
      new GenerateReplySuggestions(repo, new StubSuggester()).execute({ conversationId: "nope" }),
    ).rejects.toThrow(/not found/i);
  });
});

describe("SendReply", () => {
  it("sends via the channel gateway and records the outbound message", async () => {
    await new ReceiveIncomingMessage(repo, new StubClassifier(), clock, ids).execute(incoming());
    const [conv] = await repo.list();
    const gateway = new RecordingGateway();
    await new SendReply(repo, gateway, clock, ids).execute({
      conversationId: conv!.id,
      text: "Dạ shop lên đơn cho bạn nhé",
    });
    expect(gateway.sent).toEqual([
      { channel: "messenger", to: "psid-1", text: "Dạ shop lên đơn cho bạn nhé" },
    ]);
    const saved = await repo.findById(conv!.id);
    expect(saved?.status).toBe("replied");
    expect(saved?.messages.at(-1)?.text).toBe("Dạ shop lên đơn cho bạn nhé");
  });
});

describe("SendImageReply", () => {
  const image = { bytes: new Uint8Array([1, 2, 3]), mimeType: "image/jpeg" };

  it("sends a photo through the channel and shows it in the conversation", async () => {
    await new ReceiveIncomingMessage(repo, new StubClassifier(), clock, ids).execute(incoming());
    const [conv] = await repo.list();
    const sent: unknown[] = [];
    const gateway = {
      send: async () => ({ externalMessageId: "x" }),
      sendImage: async (i: unknown) => {
        sent.push(i);
        return { externalMessageId: "img-1", url: "https://cdn.example.com/sent.jpg" };
      },
    };
    await new SendImageReply(repo, gateway, clock, ids).execute({
      conversationId: conv!.id,
      image,
    });
    expect(sent).toEqual([{ channel: "messenger", recipientExternalId: "psid-1", image }]);
    const last = (await repo.findById(conv!.id))?.messages.at(-1);
    expect(last).toMatchObject({
      id: "img-1",
      direction: "outbound",
      text: "[Hình ảnh]",
      attachments: [{ type: "image", url: "https://cdn.example.com/sent.jpg" }],
    });
  });

  it("refuses channels that cannot send photos", async () => {
    await new ReceiveIncomingMessage(repo, new StubClassifier(), clock, ids).execute(incoming());
    const [conv] = await repo.list();
    await expect(
      new SendImageReply(repo, new RecordingGateway(), clock, ids).execute({
        conversationId: conv!.id,
        image,
      }),
    ).rejects.toThrow(DomainError);
  });
});

describe("ListInbox & GetInboxStats", () => {
  async function seed() {
    const high = new StubClassifier();
    const low = new StubClassifier(
      Classification.create({
        category: "spam",
        priority: "low",
        sentiment: "neutral",
        confidence: 0.9,
        source: "rules",
      }),
    );
    await new ReceiveIncomingMessage(repo, low, clock, ids).execute(
      incoming({
        customer: { externalId: "a", displayName: "A" },
        sentAt: new Date("2026-12-01T08:00:00Z"),
      }),
    );
    await new ReceiveIncomingMessage(repo, high, clock, ids).execute(
      incoming({
        channel: "tiktok",
        externalMessageId: "t-1",
        customer: { externalId: "b", displayName: "B" },
        sentAt: new Date("2026-12-01T07:00:00Z"),
      }),
    );
  }

  it("sorts urgent first, then newest", async () => {
    await seed();
    const list = await new ListInbox(repo).execute({});
    expect(list.map((c) => c.customer.displayName)).toEqual(["B", "A"]);
  });

  it("filters by channel and category", async () => {
    await seed();
    expect(await new ListInbox(repo).execute({ channel: "tiktok" })).toHaveLength(1);
    expect(await new ListInbox(repo).execute({ category: "spam" })).toHaveLength(1);
    expect(await new ListInbox(repo).execute({ search: "b" })).toHaveLength(1);
  });

  it("computes stats per channel and category", async () => {
    await seed();
    const stats = await new GetInboxStats(repo).execute();
    expect(stats.total).toBe(2);
    expect(stats.byChannel).toEqual({ tiktok: 1, messenger: 1, zalo: 0 });
    expect(stats.byCategory.spam).toBe(1);
    expect(stats.urgent).toBe(1);
    expect(stats.unread).toBe(2);
  });
});

describe("ArchiveConversation", () => {
  it("archives and hides it from the default inbox", async () => {
    const { ArchiveConversation } = await import("../src/application/archive-conversation");
    await new ReceiveIncomingMessage(repo, new StubClassifier(), clock, ids).execute(incoming());
    const [conv] = await repo.list();
    await new ArchiveConversation(repo).execute({ conversationId: conv!.id });
    expect(await new ListInbox(repo).execute({})).toHaveLength(0);
    expect(await new ListInbox(repo).execute({ status: "archived" })).toHaveLength(1);
  });
});
