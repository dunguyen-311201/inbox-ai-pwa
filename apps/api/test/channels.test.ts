import { createHash, createHmac } from "node:crypto";
import {
  InMemoryOAuthStateStore,
  InMemoryZaloTokenStore,
  MockChannelGateway,
  RuleBasedClassifier,
  TemplateReplySuggester,
  ZaloOAuth,
  ZaloTokenManager,
} from "@inbox/adapters";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app";
import { depsFromEnv } from "../src/config";

const APP_ID = "APP";
const SECRET = "OA_SECRET";

function makeApp(zalo: Parameters<typeof createApp>[0]["zalo"]) {
  return createApp({
    classifier: new RuleBasedClassifier(),
    suggester: new TemplateReplySuggester(),
    gateway: new MockChannelGateway(),
    aiEnabled: false,
    model: "rule-based",
    rateLimitPerMinute: 1000,
    zalo,
  });
}

const event = (over: Record<string, unknown> = {}) =>
  JSON.stringify({
    app_id: APP_ID,
    event_name: "user_send_text",
    sender: { id: "U1" },
    recipient: { id: "OA1" },
    message: { msg_id: "z-1", text: "Cho mình đặt 1 áo" },
    timestamp: "1764579600000",
    ...over,
  });

const sign = (raw: string, ts = "1764579600000") =>
  `mac=${createHash("sha256").update(`${APP_ID}${raw}${ts}${SECRET}`).digest("hex")}`;

const post = (raw: string, signature?: string) => ({
  method: "POST",
  headers: {
    "content-type": "application/json",
    ...(signature ? { "x-zevent-signature": signature } : {}),
  },
  body: raw,
});

describe("Zalo OA webhook security", () => {
  it("rejects unsigned or tampered events when the OA secret key is configured", async () => {
    const app = makeApp({ appId: APP_ID, oaSecretKey: SECRET });
    const raw = event();
    expect((await app.request("/api/webhooks/zalo", post(raw))).status).toBe(401);
    expect(
      (
        await app.request(
          "/api/webhooks/zalo",
          post(event({ message: { msg_id: "x", text: "hack" } }), sign(raw)),
        )
      ).status,
    ).toBe(401);
    const res = await app.request("/api/webhooks/zalo", post(raw, sign(raw)));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ received: 1 });
  });

  it("ignores events addressed to another app", async () => {
    const app = makeApp({ appId: APP_ID, oaSecretKey: SECRET });
    const raw = event({ app_id: "OTHER" });
    const res = await app.request("/api/webhooks/zalo", post(raw, sign(raw)));
    expect(await res.json()).toEqual({ received: 0 });
  });

  it("returns 400 for a non-JSON body", async () => {
    const app = makeApp(undefined);
    expect((await app.request("/api/webhooks/zalo", post("not json"))).status).toBe(400);
  });

  it("uses the Zalo profile for the customer's name on a new conversation", async () => {
    const app = makeApp({
      appId: APP_ID,
      profiles: { lookup: async () => ({ displayName: "Lan Anh", avatarUrl: "a.jpg" }) },
    });
    await app.request("/api/webhooks/zalo", post(event()));
    const inbox = (await (await app.request("/api/conversations")).json()) as {
      conversations: { customer: { displayName: string; avatarUrl?: string } }[];
    };
    expect(inbox.conversations[0]?.customer).toMatchObject({
      displayName: "Lan Anh",
      avatarUrl: "a.jpg",
    });
  });
});

describe("Zalo OA connect (OAuth v4 + PKCE)", () => {
  const setup = () => {
    const store = new InMemoryZaloTokenStore();
    const fetchImpl = vi.fn(
      async () =>
        new Response(
          JSON.stringify({ access_token: "A", refresh_token: "R", expires_in: "90000" }),
        ),
    );
    const tokens = new ZaloTokenManager({ appId: APP_ID, appSecret: "S", store, fetchImpl });
    const oauth = new ZaloOAuth({
      appId: APP_ID,
      tokens,
      states: new InMemoryOAuthStateStore(),
      expectedOaId: "OA1",
    });
    return { app: makeApp({ appId: APP_ID, tokens, oauth }), store };
  };

  it("redirects to Zalo with a callback on this host, then stores tokens on callback", async () => {
    const { app, store } = setup();
    const res = await app.request("/api/zalo/connect", {
      headers: { "x-forwarded-proto": "https", "x-forwarded-host": "shop.vercel.app" },
    });
    expect(res.status).toBe(302);
    const to = new URL(res.headers.get("location") ?? "");
    expect(to.host).toBe("oauth.zaloapp.com");
    expect(to.searchParams.get("redirect_uri")).toBe(
      "https://shop.vercel.app/api/zalo/oauth/callback",
    );
    const state = to.searchParams.get("state");
    const cb = await app.request(`/api/zalo/oauth/callback?code=C&oa_id=OA1&state=${state}`);
    expect(cb.status).toBe(200);
    expect(await cb.text()).toContain("Đã kết nối");
    expect((await store.get())?.accessToken).toBe("A");

    const health = (await (await app.request("/api/health")).json()) as {
      channels: { zalo: string };
    };
    expect(health.channels.zalo).toBe("connected");
  });

  it("rejects a callback with an unknown state", async () => {
    const { app } = setup();
    const cb = await app.request("/api/zalo/oauth/callback?code=C&oa_id=OA1&state=forged");
    expect(cb.status).toBe(400);
  });

  it("is 404 when Zalo OAuth is not configured", async () => {
    expect((await makeApp(undefined).request("/api/zalo/connect")).status).toBe(404);
  });
});

describe("depsFromEnv Zalo + Redis wiring", () => {
  it("keeps Zalo off without env", async () => {
    const d = depsFromEnv({});
    expect(d.zalo).toBeUndefined();
    expect(d.inbox).toBe("memory");
  });

  it("wires Zalo token manager, OAuth and webhook secret from env", async () => {
    const d = depsFromEnv({
      ZALO_APP_ID: "APP",
      ZALO_APP_SECRET: "S",
      ZALO_OA_SECRET_KEY: "K",
      ZALO_OA_ACCESS_TOKEN: "ENV_TOKEN",
    });
    expect(d.zalo?.appId).toBe("APP");
    expect(d.zalo?.oaSecretKey).toBe("K");
    expect(d.zalo?.oauth).toBeDefined();
    expect(await d.zalo?.tokens?.getAccessToken()).toBe("ENV_TOKEN");
  });

  it("uses Upstash Redis for the inbox when its REST env vars exist (Vercel KV names too)", () => {
    expect(
      depsFromEnv({ UPSTASH_REDIS_REST_URL: "https://x", UPSTASH_REDIS_REST_TOKEN: "t" }).inbox,
    ).toBe("redis");
    expect(depsFromEnv({ KV_REST_API_URL: "https://x", KV_REST_API_TOKEN: "t" }).inbox).toBe(
      "redis",
    );
  });
});

describe("Messenger webhook security", () => {
  const raw = JSON.stringify({
    object: "page",
    entry: [
      {
        messaging: [
          {
            sender: { id: "P1" },
            timestamp: 1764579600000,
            message: { mid: "m1", text: "Shop ơi" },
          },
        ],
      },
    ],
  });
  const sig = `sha256=${createHmac("sha256", "APP_SECRET").update(raw).digest("hex")}`;
  const app = () =>
    createApp({
      classifier: new RuleBasedClassifier(),
      suggester: new TemplateReplySuggester(),
      gateway: new MockChannelGateway(),
      aiEnabled: false,
      model: "rule-based",
      rateLimitPerMinute: 1000,
      messenger: {
        appSecret: "APP_SECRET",
        profiles: { lookup: async () => ({ displayName: "Nguyễn Lan" }) },
      },
    });
  const req = (signature?: string) => ({
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(signature ? { "x-hub-signature-256": signature } : {}),
    },
    body: raw,
  });

  it("rejects events without a valid X-Hub-Signature-256", async () => {
    expect((await app().request("/api/webhooks/messenger", req())).status).toBe(401);
    expect((await app().request("/api/webhooks/messenger", req("sha256=00"))).status).toBe(401);
  });

  it("shows rejected messages in the auto-reply log so a wrong App Secret is visible", async () => {
    const a = app();
    await a.request("/api/webhooks/messenger", req("sha256=00"));
    const stats = (await (await a.request("/api/chatbot/stats")).json()) as {
      recent: { action: string; reason?: string; error?: string }[];
    };
    expect(stats.recent[0]).toMatchObject({ action: "error", reason: "invalid_signature" });
    expect(stats.recent[0]?.error).toMatch(/MESSENGER_APP_SECRET/);
  });

  it("does not log empty unsigned requests", async () => {
    const a = app();
    await a.request("/api/webhooks/messenger", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ object: "page", entry: [] }),
    });
    const stats = (await (await a.request("/api/chatbot/stats")).json()) as { recent: unknown[] };
    expect(stats.recent).toEqual([]);
  });

  it("accepts signed events and names the customer from their profile", async () => {
    const a = app();
    const res = await a.request("/api/webhooks/messenger", req(sig));
    expect(await res.json()).toEqual({ received: 1 });
    const inbox = (await (await a.request("/api/conversations")).json()) as {
      conversations: { customer: { displayName: string } }[];
    };
    expect(inbox.conversations[0]?.customer.displayName).toBe("Nguyễn Lan");
  });

  it("health explains why customer names are missing (Graph profile error)", async () => {
    const a = createApp({
      classifier: new RuleBasedClassifier(),
      suggester: new TemplateReplySuggester(),
      gateway: new MockChannelGateway(),
      aiEnabled: false,
      model: "rule-based",
      rateLimitPerMinute: 1000,
      messenger: {
        profiles: {
          lookup: async () => null,
          lastError: { message: "(#230) Requires pages_messaging", at: "2026-12-10T00:00:00Z" },
        },
      },
    });
    const health = (await (await a.request("/api/health")).json()) as {
      messengerProfileError: { message: string } | null;
    };
    expect(health.messengerProfileError?.message).toContain("#230");
  });

  it("logs a failed name lookup once per customer, so the Chatbot tab shows the Graph error", async () => {
    const profiles = {
      lastError: undefined as { message: string; at: string } | undefined,
      lookup: vi.fn(async () => {
        profiles.lastError = {
          message: "(#230) Requires pages_messaging",
          at: "2026-12-10T00:00:00Z",
        };
        return null;
      }),
    };
    const a = createApp({
      classifier: new RuleBasedClassifier(),
      suggester: new TemplateReplySuggester(),
      gateway: new MockChannelGateway(),
      aiEnabled: false,
      model: "rule-based",
      rateLimitPerMinute: 1000,
      messenger: { appSecret: "APP_SECRET", profiles },
    });
    await a.request("/api/webhooks/messenger", req(sig));
    await a.request("/api/webhooks/messenger", req(sig));
    const stats = (await (await a.request("/api/chatbot/stats")).json()) as {
      recent: { reason?: string; error?: string }[];
    };
    const lookups = stats.recent.filter((r) => r.reason === "profile_lookup");
    expect(lookups).toHaveLength(1);
    expect(lookups[0]?.error).toContain("#230");
  });

  it("health reports messenger status and config wires it from env", async () => {
    const health = (await (await app().request("/api/health")).json()) as {
      channels: { messenger: string };
    };
    expect(health.channels.messenger).toBe("connected");
    const d = depsFromEnv({
      MESSENGER_PAGE_ACCESS_TOKEN: "T",
      MESSENGER_APP_SECRET: "S",
      MESSENGER_VERIFY_TOKEN: "v",
    });
    expect(d.messenger?.appSecret).toBe("S");
    expect(d.messenger?.profiles).toBeDefined();
  });
});
