import { describe, expect, it } from "vitest";
import { Classification } from "../src/domain/classification";
import { Conversation } from "../src/domain/conversation";
import { DomainError } from "../src/domain/errors";
import { ReplySuggestion } from "../src/domain/reply-suggestion";

const t0 = new Date("2026-12-01T08:00:00Z");
const t1 = new Date("2026-12-01T08:05:00Z");

function newConversation() {
  return Conversation.open({
    id: "conv-1",
    channel: "zalo",
    customer: { externalId: "u-1", displayName: "Lan" },
    openedAt: t0,
  });
}

const classification = Classification.create({
  category: "shipping",
  priority: "medium",
  sentiment: "neutral",
  confidence: 0.8,
  source: "rules",
});

describe("Conversation aggregate", () => {
  it("receives customer messages and tracks unread count", () => {
    const c = newConversation();
    c.receiveCustomerMessage({ id: "m1", text: "Đơn của mình tới đâu rồi?", sentAt: t0 });
    c.receiveCustomerMessage({ id: "m2", text: "Shop ơi", sentAt: t1 });
    expect(c.messages).toHaveLength(2);
    expect(c.unreadCount).toBe(2);
    expect(c.lastMessageAt).toEqual(t1);
    expect(c.status).toBe("open");
  });

  it("ignores duplicate message ids (idempotent webhooks)", () => {
    const c = newConversation();
    c.receiveCustomerMessage({ id: "m1", text: "Hi", sentAt: t0 });
    c.receiveCustomerMessage({ id: "m1", text: "Hi", sentAt: t0 });
    expect(c.messages).toHaveLength(1);
  });

  it("rejects empty messages", () => {
    const c = newConversation();
    expect(() => c.receiveCustomerMessage({ id: "m1", text: "  ", sentAt: t0 })).toThrow(
      DomainError,
    );
  });

  it("emits domain events", () => {
    const c = newConversation();
    c.receiveCustomerMessage({ id: "m1", text: "Hi", sentAt: t0 });
    c.classify(classification);
    const events = c.pullEvents();
    expect(events.map((e) => e.type)).toEqual(["MessageReceived", "ConversationClassified"]);
    expect(c.pullEvents()).toEqual([]);
  });

  it("returns the latest customer message", () => {
    const c = newConversation();
    c.receiveCustomerMessage({ id: "m1", text: "A", sentAt: t0 });
    c.receiveCustomerMessage({ id: "m2", text: "B", sentAt: t1 });
    expect(c.latestCustomerMessage()?.text).toBe("B");
  });

  it("replying marks conversation replied, clears unread and suggestions", () => {
    const c = newConversation();
    c.receiveCustomerMessage({ id: "m1", text: "Hi", sentAt: t0 });
    c.attachSuggestions([ReplySuggestion.create({ text: "Dạ chào bạn", tone: "friendly" })]);
    c.reply({ id: "r1", text: "Dạ chào bạn", sentAt: t1 });
    expect(c.status).toBe("replied");
    expect(c.unreadCount).toBe(0);
    expect(c.suggestions).toEqual([]);
    expect(c.messages.at(-1)?.direction).toBe("outbound");
  });

  it("a new customer message re-opens a replied conversation", () => {
    const c = newConversation();
    c.receiveCustomerMessage({ id: "m1", text: "Hi", sentAt: t0 });
    c.reply({ id: "r1", text: "Chào bạn", sentAt: t1 });
    c.receiveCustomerMessage({ id: "m2", text: "Cho mình hỏi thêm", sentAt: t1 });
    expect(c.status).toBe("open");
  });

  it("cannot reply to an archived conversation", () => {
    const c = newConversation();
    c.receiveCustomerMessage({ id: "m1", text: "Hi", sentAt: t0 });
    c.archive();
    expect(() => c.reply({ id: "r1", text: "x", sentAt: t1 })).toThrow(DomainError);
  });

  it("round-trips through snapshot", () => {
    const c = newConversation();
    c.receiveCustomerMessage({ id: "m1", text: "Hi", sentAt: t0 });
    c.classify(classification);
    c.attachSuggestions([ReplySuggestion.create({ text: "Dạ", tone: "concise" })]);
    const restored = Conversation.fromSnapshot(JSON.parse(JSON.stringify(c.toSnapshot())));
    expect(restored.toSnapshot()).toEqual(c.toSnapshot());
    expect(restored.classification?.category).toBe("shipping");
  });
});

describe("Conversation.updateCustomerProfile", () => {
  it("replaces name and avatar but keeps the channel identity", () => {
    const c = Conversation.open({
      id: "c1",
      channel: "messenger",
      customer: { externalId: "P1", displayName: "Khách Messenger 4758" },
      openedAt: new Date(0),
    });
    c.updateCustomerProfile({ displayName: "Nguyễn Lan", avatarUrl: "p.jpg" });
    expect(c.customer).toEqual({ externalId: "P1", displayName: "Nguyễn Lan", avatarUrl: "p.jpg" });
    expect(Conversation.fromSnapshot(c.toSnapshot()).customer.displayName).toBe("Nguyễn Lan");
    expect(() => c.updateCustomerProfile({ displayName: "  " })).toThrow(DomainError);
  });
});

describe("Conversation: photos, videos, stickers", () => {
  it("keeps https attachments of a customer message and survives a snapshot round trip", () => {
    const c = newConversation();
    c.receiveCustomerMessage({
      id: "m1",
      text: "[Hình ảnh]",
      sentAt: t0,
      attachments: [
        { type: "image", url: "https://cdn.example.com/a.jpg" },
        { type: "video", url: "http://insecure.example.com/v.mp4" },
        { type: "image", url: "javascript:alert(1)" },
      ],
    });
    expect(c.messages[0]?.attachments).toEqual([
      { type: "image", url: "https://cdn.example.com/a.jpg" },
    ]);
    const back = Conversation.fromSnapshot(c.toSnapshot());
    expect(back.messages[0]?.attachments).toEqual([
      { type: "image", url: "https://cdn.example.com/a.jpg" },
    ]);
  });

  it("leaves plain text messages without attachments", () => {
    const c = newConversation();
    c.receiveCustomerMessage({ id: "m1", text: "Hi", sentAt: t0 });
    expect(c.messages[0]).not.toHaveProperty("attachments");
  });
});
