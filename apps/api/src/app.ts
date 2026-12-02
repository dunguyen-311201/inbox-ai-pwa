import {
  type InboxVersion,
  InMemoryConversationRepository,
  InMemoryInboxVersion,
  parseMessengerWebhook,
  parseTikTokWebhook,
  parseZaloWebhook,
  RandomIds,
  SystemClock,
  verifyMessengerSignature,
  verifyZaloSignature,
  type ZaloAccessTokenProvider,
  type ZaloOAuth,
} from "@inbox/adapters";
import {
  CATEGORIES,
  CHANNELS,
  type ChannelGateway,
  Classification,
  type Conversation,
  type ConversationRepository,
  type Customer,
  GenerateReplySuggestions,
  type IncomingMessage,
  ListInbox,
  type MessageClassifier,
  NotFoundError,
  PRIORITIES,
  ReceiveIncomingMessage,
  type ReplySuggester,
  SENTIMENTS,
  SendReply,
} from "@inbox/core";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { z } from "zod";
import { createRateLimiter } from "./rate-limit";

type ProfileLookup = { lookup(id: string): Promise<Omit<Customer, "externalId"> | null> };

export interface MessengerDeps {
  /** Meta App Secret; when set, events without a valid X-Hub-Signature-256 are rejected. */
  appSecret?: string;
  profiles?: ProfileLookup;
}

export interface ZaloDeps {
  appId: string;
  /** "OA Secret Key" from the app's Webhook page; when set, unsigned events are rejected. */
  oaSecretKey?: string;
  tokens?: ZaloAccessTokenProvider & { status(): Promise<"connected" | "needs_auth"> };
  oauth?: ZaloOAuth;
  /** Fixed callback URL (must match the app's OA callback URL); defaults to this host. */
  redirectUri?: string;
  profiles?: ProfileLookup;
}

export interface AppDeps {
  classifier: MessageClassifier;
  suggester: ReplySuggester;
  gateway: ChannelGateway;
  repo?: ConversationRepository;
  aiEnabled: boolean;
  /** Which AI vendor backs classify/suggest: claude, gemini, openai, or none (rules only). */
  provider?: string;
  model: string;
  messengerVerifyToken?: string;
  corsOrigins?: string[];
  rateLimitPerMinute?: number;
  businessContext?: string;
  zalo?: ZaloDeps;
  messenger?: MessengerDeps;
  inboxVersion?: InboxVersion;
  /** Last AI failure (fallback to rules/templates), for /api/health diagnostics. */
  aiStatus?: () => { lastError?: { message: string; at: string } };
  /** Where server-side conversations live: "redis" survives cold starts, "memory" does not. */
  inbox?: "redis" | "memory";
}

const MessageDto = z.object({
  id: z.string(),
  direction: z.enum(["inbound", "outbound"]),
  text: z.string().max(4000),
  sentAt: z.string(),
});

const ClassifyBody = z.object({
  text: z.string().trim().min(1).max(4000),
  channel: z.enum(CHANNELS),
  history: z.array(MessageDto).max(50).optional(),
});

const SuggestBody = z.object({
  channel: z.enum(CHANNELS),
  customer: z.object({ externalId: z.string(), displayName: z.string().max(200) }),
  history: z.array(MessageDto).min(1).max(50),
  classification: z
    .object({
      category: z.enum(CATEGORIES),
      priority: z.enum(PRIORITIES),
      sentiment: z.enum(SENTIMENTS),
      confidence: z.number(),
      source: z.enum(["ai", "rules"]),
      reason: z.string().optional(),
    })
    .nullable(),
  businessContext: z.string().max(4000).optional(),
});

const toMessages = (h: z.infer<typeof MessageDto>[]) =>
  h.map((m) => ({ ...m, sentAt: new Date(m.sentAt) }));

const view = (c: Conversation) => ({
  ...c.toSnapshot(),
  urgent: c.classification?.isUrgent() ?? false,
});

/** HTTP driving adapter (Hono). Pure factory → easy to test with app.request(). */
export function createApp(deps: AppDeps) {
  const repo = deps.repo ?? new InMemoryConversationRepository();
  const clock = new SystemClock();
  const ids = new RandomIds();
  const receive = new ReceiveIncomingMessage(repo, deps.classifier, clock, ids);
  const limiter = createRateLimiter(deps.rateLimitPerMinute ?? 30);
  const inboxVersion = deps.inboxVersion ?? new InMemoryInboxVersion();

  const app = new Hono().basePath("/api");

  app.use(
    "*",
    cors({
      origin: (origin) =>
        !deps.corsOrigins?.length || deps.corsOrigins.includes(origin) ? origin : null,
    }),
  );

  app.onError((err, c) => {
    if (err instanceof NotFoundError) return c.json({ error: err.message }, 404);
    console.error(err);
    return c.json({ error: "internal_error" }, 500);
  });

  const aiGuard = async (
    c: Parameters<Parameters<typeof app.use>[1]>[0],
    next: () => Promise<void>,
  ) => {
    const key = c.req.header("x-forwarded-for")?.split(",")[0]?.trim() || "anon";
    if (!limiter(key)) return c.json({ error: "rate_limited" }, 429);
    await next();
  };
  app.use("/classify", aiGuard);
  app.use("/suggest", aiGuard);

  const zaloStatus = async () => {
    if (!deps.zalo) return "off";
    return deps.zalo.tokens ? deps.zalo.tokens.status() : "needs_auth";
  };

  app.get("/health", async (c) =>
    c.json({
      ok: true,
      ai: deps.aiEnabled,
      provider: deps.provider ?? "none",
      model: deps.model,
      inbox: deps.inbox ?? "memory",
      aiError: deps.aiStatus?.().lastError ?? null,
      channels: { zalo: await zaloStatus(), messenger: deps.messenger ? "connected" : "off" },
    }),
  );

  app.post("/classify", async (c) => {
    const parsed = ClassifyBody.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);
    const { text, channel, history } = parsed.data;
    const result = await deps.classifier.classify({
      text,
      channel,
      ...(history ? { history: toMessages(history) } : {}),
    });
    return c.json(result.toJSON());
  });

  app.post("/suggest", async (c) => {
    const parsed = SuggestBody.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);
    const b = parsed.data;
    const context = b.businessContext ?? deps.businessContext;
    const suggestions = await deps.suggester.suggest({
      channel: b.channel,
      customer: b.customer,
      history: toMessages(b.history),
      classification: b.classification ? Classification.create(b.classification) : null,
      ...(context ? { businessContext: context } : {}),
    });
    return c.json({ suggestions: suggestions.map((s) => s.toJSON()) });
  });

  // ---- Channel webhooks (inbound) ----
  /** Real customer names for first-time senders; failures keep the placeholder name. */
  const withProfiles = async (messages: IncomingMessage[], profiles?: ProfileLookup) => {
    if (!profiles) return messages;
    for (const m of messages) {
      const existing = await repo.findByChannelCustomer(m.channel, m.customer.externalId);
      // Look up new senders, and existing ones still shown with the placeholder name.
      if (existing && existing.customer.displayName !== m.customer.displayName) continue;
      const profile = await profiles.lookup(m.customer.externalId);
      if (!profile) continue;
      m.customer = { externalId: m.customer.externalId, ...profile };
      if (existing) {
        existing.updateCustomerProfile(profile);
        await repo.save(existing);
      }
    }
    return messages;
  };

  const ingest = async (messages: IncomingMessage[]) => {
    for (const m of messages) await receive.execute(m);
    if (messages.length) await inboxVersion.bump();
    return messages.length;
  };

  app.get("/webhooks/messenger", (c) => {
    const mode = c.req.query("hub.mode");
    const token = c.req.query("hub.verify_token");
    if (mode === "subscribe" && deps.messengerVerifyToken && token === deps.messengerVerifyToken) {
      return c.text(c.req.query("hub.challenge") ?? "");
    }
    return c.text("forbidden", 403);
  });
  app.post("/webhooks/messenger", async (c) => {
    const raw = await c.req.text();
    let body: unknown;
    try {
      body = JSON.parse(raw);
    } catch {
      return c.json({ error: "invalid_body" }, 400);
    }
    const messenger = deps.messenger;
    if (messenger?.appSecret) {
      const valid = await verifyMessengerSignature({
        appSecret: messenger.appSecret,
        rawBody: raw,
        signature: c.req.header("x-hub-signature-256") ?? "",
      });
      if (!valid) return c.json({ error: "invalid_signature" }, 401);
    }
    const messages = await withProfiles(parseMessengerWebhook(body), messenger?.profiles);
    return c.json({ received: await ingest(messages) });
  });
  app.post("/webhooks/zalo", async (c) => {
    const raw = await c.req.text();
    let body: { app_id?: unknown; timestamp?: unknown } | null;
    try {
      body = JSON.parse(raw);
    } catch {
      return c.json({ error: "invalid_body" }, 400);
    }
    const zalo = deps.zalo;
    if (zalo?.oaSecretKey) {
      const valid = await verifyZaloSignature({
        appId: zalo.appId,
        oaSecretKey: zalo.oaSecretKey,
        rawBody: raw,
        timestamp: String(body?.timestamp ?? ""),
        signature: c.req.header("x-zevent-signature") ?? "",
      });
      if (!valid) return c.json({ error: "invalid_signature" }, 401);
    }
    if (zalo && body?.app_id !== undefined && String(body.app_id) !== zalo.appId) {
      return c.json({ received: 0 });
    }
    const messages = await withProfiles(parseZaloWebhook(body), zalo?.profiles);
    return c.json({ received: await ingest(messages) });
  });

  // ---- Zalo OA connect (OAuth v4 + PKCE) ----
  const callbackUrl = (c: { req: { url: string; header(n: string): string | undefined } }) => {
    if (deps.zalo?.redirectUri) return deps.zalo.redirectUri;
    const url = new URL(c.req.url);
    const proto =
      c.req.header("x-forwarded-proto")?.split(",")[0]?.trim() || url.protocol.slice(0, -1);
    const host = c.req.header("x-forwarded-host")?.split(",")[0]?.trim() || url.host;
    return `${proto}://${host}/api/zalo/oauth/callback`;
  };

  app.get("/zalo/connect", async (c) => {
    const oauth = deps.zalo?.oauth;
    if (!oauth) return c.json({ error: "zalo_not_configured" }, 404);
    return c.redirect(await oauth.start(callbackUrl(c)), 302);
  });

  app.get("/zalo/oauth/callback", async (c) => {
    const oauth = deps.zalo?.oauth;
    if (!oauth) return c.json({ error: "zalo_not_configured" }, 404);
    const result = await oauth.complete({
      code: c.req.query("code") ?? "",
      state: c.req.query("state") ?? "",
      oaId: c.req.query("oa_id") ?? "",
    });
    if (!result.ok) {
      const messages = {
        invalid_state: "Liên kết hết hạn hoặc không hợp lệ. Hãy mở lại /api/zalo/connect.",
        wrong_oa: "OA vừa cấp quyền không khớp ZALO_OA_ID đã cấu hình.",
        already_connected: "Đã có OA được kết nối. Đặt ZALO_OA_ID để kết nối lại.",
      } as const;
      return c.text(messages[result.reason], result.reason === "invalid_state" ? 400 : 403);
    }
    return c.text("Đã kết nối Zalo OA. Bạn có thể đóng trang này và quay lại Inbox AI.");
  });
  app.post("/webhooks/tiktok", async (c) =>
    c.json({ received: await ingest(parseTikTokWebhook(await c.req.json())) }),
  );

  // ---- Server-side inbox (used when webhooks are connected) ----
  app.get("/inbox/version", async (c) => {
    c.header("cache-control", "no-store");
    return c.json({ version: await inboxVersion.get() });
  });
  app.get("/conversations", async (c) => {
    const list = await new ListInbox(repo).execute({});
    return c.json({ conversations: list.map(view) });
  });
  app.post("/conversations/:id/suggestions", async (c) => {
    const s = await new GenerateReplySuggestions(
      repo,
      deps.suggester,
      deps.businessContext,
    ).execute({
      conversationId: c.req.param("id"),
    });
    return c.json({ suggestions: s.map((x) => x.toJSON()) });
  });
  app.post("/conversations/:id/reply", async (c) => {
    const body = z
      .object({ text: z.string().trim().min(1).max(1000) })
      .safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: "invalid_body" }, 400);
    try {
      const conv = await new SendReply(repo, deps.gateway, clock, ids).execute({
        conversationId: c.req.param("id"),
        text: body.data.text,
      });
      await inboxVersion.bump();
      return c.json(view(conv));
    } catch (err) {
      if (err instanceof NotFoundError) throw err;
      // Channel API refused (expired token, 48 h window, quota…): tell the agent why.
      console.warn("reply failed:", (err as Error)?.message);
      return c.json({ error: "channel_error", message: (err as Error)?.message ?? "" }, 502);
    }
  });

  return app;
}
