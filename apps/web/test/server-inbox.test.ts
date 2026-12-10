import { KeyValueConversationRepository, type KeyValueStore } from "@inbox/adapters";
import { Conversation, type ConversationSnapshot } from "@inbox/core";
import { describe, expect, it, vi } from "vitest";
import { ServerInbox } from "../src/services/server-inbox";
import { detectServer } from "../src/services/settings";
import { siteVerificationMeta } from "../src/site-verification";

const memory = (): KeyValueStore => {
  const m = new Map<string, string>();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v) };
};

const snapshot = (over: Partial<ConversationSnapshot> = {}): ConversationSnapshot => ({
  id: "conv-z1",
  channel: "zalo",
  customer: { externalId: "U1", displayName: "Lan Anh" },
  status: "open",
  openedAt: "2026-12-01T00:00:00.000Z",
  unreadCount: 1,
  messages: [
    {
      id: "m1",
      direction: "inbound",
      text: "Còn size M không shop",
      sentAt: "2026-12-01T00:00:00.000Z",
    },
  ],
  classification: null,
  suggestions: [],
  ...over,
});

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

describe("ServerInbox", () => {
  it("pulls server conversations into the local repo", async () => {
    const repo = new KeyValueConversationRepository(memory());
    const fetchImpl = vi.fn(async () => json({ conversations: [snapshot()] }));
    const inbox = new ServerInbox("", repo, fetchImpl);
    expect(await inbox.sync()).toBe(1);
    expect((fetchImpl.mock.calls[0] as unknown as [string])[0]).toBe("/api/conversations");
    expect((await repo.findById("conv-z1"))?.customer.displayName).toBe("Lan Anh");
  });

  it("drops local-only conversations (demo data) so the inbox shows only real chats", async () => {
    const repo = new KeyValueConversationRepository(memory());
    await repo.save(Conversation.fromSnapshot(snapshot({ id: "demo-1" })));
    const inbox = new ServerInbox(
      "",
      repo,
      vi.fn(async () => json({ conversations: [snapshot()] })),
    );
    expect(await inbox.sync()).toBe(2);
    expect((await repo.list()).map((c) => c.id)).toEqual(["conv-z1"]);
  });

  it("keeps local read state until the server has a new message", async () => {
    const repo = new KeyValueConversationRepository(memory());
    const local = Conversation.fromSnapshot(snapshot());
    local.markRead();
    await repo.save(local);
    const inbox = new ServerInbox(
      "",
      repo,
      vi.fn(async () => json({ conversations: [snapshot()] })),
    );
    expect(await inbox.sync()).toBe(0);
    expect((await repo.findById("conv-z1"))?.unreadCount).toBe(0);

    const newer = snapshot({
      unreadCount: 2,
      messages: [
        ...snapshot().messages,
        { id: "m2", direction: "inbound", text: "Shop ơi", sentAt: "2026-12-01T00:01:00.000Z" },
      ],
    });
    const inbox2 = new ServerInbox(
      "",
      repo,
      vi.fn(async () => json({ conversations: [newer] })),
    );
    expect(await inbox2.sync()).toBe(1);
    expect((await repo.findById("conv-z1"))?.messages).toHaveLength(2);
  });

  it("sends replies through the server and stores the returned conversation", async () => {
    const repo = new KeyValueConversationRepository(memory());
    await repo.save(Conversation.fromSnapshot(snapshot()));
    const replied = snapshot({
      status: "replied",
      unreadCount: 0,
      messages: [
        ...snapshot().messages,
        { id: "zm-9", direction: "outbound", text: "Còn ạ", sentAt: "2026-12-01T00:02:00.000Z" },
      ],
    });
    const fetchImpl = vi.fn(async () => json({ ...replied, urgent: false }));
    const inbox = new ServerInbox("https://api.example", repo, fetchImpl);
    const c = await inbox.reply("conv-z1", "Còn ạ");
    expect(c?.status).toBe("replied");
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.example/api/conversations/conv-z1/reply");
    expect(JSON.parse(String(init.body))).toEqual({ text: "Còn ạ" });
    expect((await repo.findById("conv-z1"))?.messages.at(-1)?.id).toBe("zm-9");
  });

  it("uploads a photo reply and stores the returned conversation", async () => {
    const repo = new KeyValueConversationRepository(memory());
    const replied = snapshot({
      messages: [
        ...snapshot().messages,
        {
          id: "img-1",
          direction: "outbound",
          text: "[Hình ảnh]",
          sentAt: "2026-12-01T00:03:00.000Z",
          attachments: [{ type: "image", url: "https://cdn.example.com/a.jpg" }],
        },
      ],
    });
    const fetchImpl = vi.fn(async () => json({ ...replied, urgent: false }));
    const inbox = new ServerInbox("https://api.example", repo, fetchImpl);
    const blob = new Blob([new Uint8Array([1])], { type: "image/jpeg" });
    const c = await inbox.replyImage("conv-z1", blob);
    expect(c?.messages.at(-1)?.attachments?.[0]?.url).toBe("https://cdn.example.com/a.jpg");
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.example/api/conversations/conv-z1/image");
    expect((init.body as FormData).get("file")).toBeInstanceOf(Blob);
  });

  it("returns null when the server does not know the conversation (local demo data)", async () => {
    const repo = new KeyValueConversationRepository(memory());
    const inbox = new ServerInbox(
      "",
      repo,
      vi.fn(async () => json({ error: "nf" }, 404)),
    );
    expect(await inbox.reply("local-1", "hi")).toBeNull();
  });

  it("throws the server error message when sending fails", async () => {
    const repo = new KeyValueConversationRepository(memory());
    const inbox = new ServerInbox(
      "",
      repo,
      vi.fn(async () => json({ error: "channel_error", message: "Zalo send failed: quota" }, 502)),
    );
    await expect(inbox.reply("conv-z1", "hi")).rejects.toThrow(/quota/);
  });
});

describe("detectServer", () => {
  it("reports a persistent server inbox", async () => {
    const h = await detectServer(
      "",
      vi.fn(async () =>
        json({
          ok: true,
          ai: false,
          model: "rule-based",
          inbox: "redis",
          channels: { zalo: "connected" },
        }),
      ),
    );
    expect(h).toEqual({ ai: false, model: "rule-based", inbox: "redis" });
  });
});

describe("siteVerificationMeta", () => {
  it("renders the Zalo domain verification tag only when configured", () => {
    expect(siteVerificationMeta({})).toBe("");
    expect(siteVerificationMeta({ ZALO_SITE_VERIFICATION: 'ab"c' })).toBe(
      '<meta name="zalo-platform-site-verification" content="ab&quot;c" />',
    );
  });
});

describe("ServerInbox version check", () => {
  it("only downloads conversations when the server inbox version changed", async () => {
    const repo = new KeyValueConversationRepository(memory());
    let v = "1";
    const fetchImpl = vi.fn(async (url: string) =>
      url.endsWith("/inbox/version") ? json({ version: v }) : json({ conversations: [snapshot()] }),
    );
    const inbox = new ServerInbox("", repo, fetchImpl as unknown as typeof fetch);
    expect(await inbox.poll()).toBe(1);
    expect(await inbox.poll()).toBe(0);
    const urls = () => fetchImpl.mock.calls.map((c) => c[0] as string);
    expect(urls().filter((u) => u.endsWith("/conversations"))).toHaveLength(1);
    v = "2";
    await inbox.poll();
    expect(urls().filter((u) => u.endsWith("/conversations"))).toHaveLength(2);
  });
});
