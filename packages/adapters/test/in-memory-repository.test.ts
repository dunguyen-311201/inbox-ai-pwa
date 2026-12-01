import { Conversation } from "@inbox/core";
import { describe, expect, it } from "vitest";
import { InMemoryConversationRepository } from "../src/persistence/in-memory-repository";
import { KeyValueConversationRepository } from "../src/persistence/key-value-repository";

function conv(id: string, ext: string) {
  const c = Conversation.open({
    id,
    channel: "zalo",
    customer: { externalId: ext, displayName: ext },
    openedAt: new Date(0),
  });
  c.receiveCustomerMessage({ id: `${id}-m`, text: "hi", sentAt: new Date(0) });
  return c;
}

describe.each([
  ["in-memory", () => new InMemoryConversationRepository()],
  [
    "key-value",
    () => {
      const store = new Map<string, string>();
      return new KeyValueConversationRepository({
        getItem: (k) => store.get(k) ?? null,
        setItem: (k, v) => void store.set(k, v),
      });
    },
  ],
])("%s repository", (_name, make) => {
  it("saves, finds and lists", async () => {
    const repo = make();
    await repo.save(conv("c1", "u1"));
    await repo.save(conv("c2", "u2"));
    expect((await repo.findById("c1"))?.customer.externalId).toBe("u1");
    expect((await repo.findByChannelCustomer("zalo", "u2"))?.id).toBe("c2");
    expect(await repo.findByChannelCustomer("tiktok", "u2")).toBeNull();
    expect(await repo.list()).toHaveLength(2);
  });

  it("returns isolated copies (no shared mutable state)", async () => {
    const repo = make();
    await repo.save(conv("c1", "u1"));
    const a = await repo.findById("c1");
    a?.markRead();
    expect((await repo.findById("c1"))?.unreadCount).toBe(1);
  });
});
