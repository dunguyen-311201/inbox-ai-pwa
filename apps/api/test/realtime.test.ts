import { MockChannelGateway, RuleBasedClassifier, TemplateReplySuggester } from "@inbox/adapters";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app";
import { depsFromEnv } from "../src/config";

const post = (body: unknown) => ({
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});

const messengerEvent = (mid: string, text: string) => ({
  object: "page",
  entry: [
    { messaging: [{ sender: { id: "P4758" }, timestamp: Date.now(), message: { mid, text } }] },
  ],
});

function makeApp(profiles?: { lookup: (id: string) => Promise<{ displayName: string } | null> }) {
  return createApp({
    classifier: new RuleBasedClassifier(),
    suggester: new TemplateReplySuggester(),
    gateway: new MockChannelGateway(),
    aiEnabled: false,
    model: "rule-based",
    rateLimitPerMinute: 1000,
    ...(profiles ? { messenger: { profiles } } : {}),
  });
}

const version = async (app: ReturnType<typeof makeApp>) => {
  const res = await app.request("/api/inbox/version");
  expect(res.headers.get("cache-control")).toContain("no-store");
  return ((await res.json()) as { version: string }).version;
};

describe("GET /api/inbox/version", () => {
  it("changes when a message arrives or a reply is sent", async () => {
    const app = makeApp();
    const v0 = await version(app);
    await app.request("/api/webhooks/messenger", post(messengerEvent("m1", "Hi")));
    const v1 = await version(app);
    expect(v1).not.toBe(v0);
    const { conversations } = (await (await app.request("/api/conversations")).json()) as {
      conversations: { id: string }[];
    };
    await app.request(
      `/api/conversations/${conversations[0]?.id}/reply`,
      post({ text: "Chào bạn" }),
    );
    expect(await version(app)).not.toBe(v1);
  });
});

describe("customer names", () => {
  it("renames an existing conversation that still has the placeholder name", async () => {
    let available = false;
    const app = makeApp({
      lookup: async () => (available ? { displayName: "Nguyễn Lan" } : null),
    });
    await app.request("/api/webhooks/messenger", post(messengerEvent("m1", "Hi")));
    available = true;
    await app.request("/api/webhooks/messenger", post(messengerEvent("m2", "How about you")));
    const { conversations } = (await (await app.request("/api/conversations")).json()) as {
      conversations: { customer: { displayName: string }; messages: unknown[] }[];
    };
    expect(conversations).toHaveLength(1);
    expect(conversations[0]?.customer.displayName).toBe("Nguyễn Lan");
    expect(conversations[0]?.messages).toHaveLength(2);
  });
});

describe("AI diagnostics", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("health shows the last AI error (without the key) after a fallback", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response('{"error":{"message":"API key not valid"}}', { status: 400 })),
    );
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const deps = depsFromEnv({ GEMINI_API_KEY: "secret-key-123" });
    const app = createApp({ ...deps, rateLimitPerMinute: 1000 });
    const c = await app.request(
      "/api/classify",
      post({ text: "Còn hàng không", channel: "messenger" }),
    );
    expect(((await c.json()) as { source: string }).source).toBe("rules");
    const health = (await (await app.request("/api/health")).json()) as {
      aiError: { message: string; at: string } | null;
    };
    expect(health.aiError?.message).toContain("Gemini HTTP 400");
    expect(health.aiError?.message).not.toContain("secret-key-123");
    expect(health.aiError?.at).toBeTruthy();
  });

  it("aiError is null while AI works or is off", async () => {
    const health = (await (await makeApp().request("/api/health")).json()) as {
      aiError: unknown;
    };
    expect(health.aiError).toBeNull();
  });
});
