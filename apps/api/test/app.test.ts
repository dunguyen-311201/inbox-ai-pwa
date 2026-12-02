import { MockChannelGateway, RuleBasedClassifier, TemplateReplySuggester } from "@inbox/adapters";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app";

function makeApp(over: Partial<Parameters<typeof createApp>[0]> = {}) {
  const gateway = new MockChannelGateway();
  const app = createApp({
    classifier: new RuleBasedClassifier(),
    suggester: new TemplateReplySuggester(),
    gateway,
    aiEnabled: false,
    model: "claude-opus-5-5",
    messengerVerifyToken: "secret",
    rateLimitPerMinute: 1000,
    ...over,
  });
  return { app, gateway };
}

const json = (body: unknown) => ({
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});

describe("API", () => {
  it("GET /api/health reports AI status", async () => {
    const { app } = makeApp();
    const res = await app.request("/api/health");
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, ai: false, model: "claude-opus-5-5" });
  });

  it("POST /api/classify classifies text", async () => {
    const { app } = makeApp();
    const res = await app.request("/api/classify", json({ text: "Hàng bị lỗi", channel: "zalo" }));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ category: "complaint", source: "rules" });
  });

  it("POST /api/classify validates input", async () => {
    const { app } = makeApp();
    const res = await app.request("/api/classify", json({ text: "", channel: "fax" }));
    expect(res.status).toBe(400);
  });

  it("POST /api/suggest returns suggestions", async () => {
    const { app } = makeApp();
    const res = await app.request(
      "/api/suggest",
      json({
        channel: "messenger",
        customer: { externalId: "1", displayName: "An" },
        history: [
          { id: "1", direction: "inbound", text: "Shop ơi", sentAt: new Date().toISOString() },
        ],
        classification: null,
      }),
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { suggestions: unknown[] };
    expect(body.suggestions).toHaveLength(3);
  });

  it("Messenger webhook verification echoes the challenge only with the right token", async () => {
    const { app } = makeApp();
    const ok = await app.request(
      "/api/webhooks/messenger?hub.mode=subscribe&hub.verify_token=secret&hub.challenge=42",
    );
    expect(await ok.text()).toBe("42");
    const bad = await app.request(
      "/api/webhooks/messenger?hub.mode=subscribe&hub.verify_token=nope&hub.challenge=42",
    );
    expect(bad.status).toBe(403);
  });

  it("Zalo webhook stores and classifies the message; inbox lists it", async () => {
    const { app } = makeApp();
    const res = await app.request(
      "/api/webhooks/zalo",
      json({
        event_name: "user_send_text",
        sender: { id: "Z1" },
        message: { msg_id: "z-1", text: "Cho mình đặt 1 áo" },
        timestamp: Date.now(),
      }),
    );
    expect(res.status).toBe(200);
    const inbox = (await (await app.request("/api/conversations")).json()) as {
      conversations: { channel: string; classification: { category: string } }[];
    };
    expect(inbox.conversations[0]).toMatchObject({
      channel: "zalo",
      classification: { category: "order" },
    });
  });

  it("reply endpoint sends through the gateway", async () => {
    const { app, gateway } = makeApp();
    await app.request(
      "/api/webhooks/zalo",
      json({
        event_name: "user_send_text",
        sender: { id: "Z1" },
        message: { msg_id: "z-1", text: "Hi" },
        timestamp: Date.now(),
      }),
    );
    const inbox = (await (await app.request("/api/conversations")).json()) as {
      conversations: { id: string }[];
    };
    const id = inbox.conversations[0]?.id;
    const res = await app.request(`/api/conversations/${id}/reply`, json({ text: "Chào bạn" }));
    expect(res.status).toBe(200);
    expect(gateway.sent).toHaveLength(1);
  });

  it("sends a photo to the customer (multipart upload)", async () => {
    const { app, gateway } = makeApp();
    await app.request(
      "/api/webhooks/zalo",
      json({
        event_name: "user_send_text",
        sender: { id: "Z1" },
        message: { msg_id: "z-1", text: "Cho xem ảnh" },
        timestamp: Date.now(),
      }),
    );
    const inbox = (await (await app.request("/api/conversations")).json()) as {
      conversations: { id: string }[];
    };
    const id = inbox.conversations[0]?.id;
    const form = new FormData();
    form.set("file", new Blob([new Uint8Array([255, 216, 255])], { type: "image/jpeg" }), "a.jpg");
    const res = await app.request(`/api/conversations/${id}/image`, { method: "POST", body: form });
    expect(res.status).toBe(200);
    expect(gateway.images).toHaveLength(1);
    expect(gateway.images[0]?.image.mimeType).toBe("image/jpeg");
    const body = (await res.json()) as { messages: { attachments?: unknown[] }[] };
    expect(body.messages.at(-1)?.attachments).toHaveLength(1);
  });

  it("rejects non-images and files over 4 MB", async () => {
    const { app } = makeApp();
    const bad = new FormData();
    bad.set("file", new Blob(["x"], { type: "text/plain" }), "a.txt");
    expect(
      (await app.request("/api/conversations/c1/image", { method: "POST", body: bad })).status,
    ).toBe(400);
    const big = new FormData();
    big.set(
      "file",
      new Blob([new Uint8Array(4 * 1024 * 1024 + 1)], { type: "image/jpeg" }),
      "b.jpg",
    );
    expect(
      (await app.request("/api/conversations/c1/image", { method: "POST", body: big })).status,
    ).toBe(413);
  });

  it("rate limits AI endpoints per client", async () => {
    const { app } = makeApp({ rateLimitPerMinute: 2 });
    const call = () =>
      app.request("/api/classify", {
        ...json({ text: "hi", channel: "zalo" }),
        headers: { "content-type": "application/json", "x-forwarded-for": "1.2.3.4" },
      });
    expect((await call()).status).toBe(200);
    expect((await call()).status).toBe(200);
    expect((await call()).status).toBe(429);
  });
});
