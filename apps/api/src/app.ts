import {
  AURA_CLINIC_FAQ,
  type AutoReplyLog,
  ClinicSafetyPolicy,
  DEFAULT_HANDOFF_MESSAGE,
  type InboxVersion,
  InMemoryAutoReplyLog,
  InMemoryAutoReplySettingsStore,
  InMemoryConversationRepository,
  InMemoryFaqStore,
  InMemoryInboxVersion,
  KeywordFaqMatcher,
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
  type AutoReplySettingsStore,
  AutoReplyToCustomer,
  CATEGORIES,
  CHANNELS,
  type ChannelGateway,
  Classification,
  type Conversation,
  type ConversationRepository,
  type Customer,
  DomainError,
  FAQ_PAYLOAD_PREFIX,
  FAQ_TOPICS,
  FaqEntry,
  type FaqMatcher,
  type FaqStore,
  GenerateReplySuggestions,
  type IncomingMessage,
  ListInbox,
  type MessageClassifier,
  NotFoundError,
  PRIORITIES,
  ReceiveIncomingMessage,
  type ReplySuggester,
  type SafetyPolicy,
  SENTIMENTS,
  SendImageReply,
  SendReply,
} from "@inbox/core";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { z } from "zod";
import { createRateLimiter } from "./rate-limit";

type ProfileLookup = {
  lookup(id: string): Promise<Omit<Customer, "externalId"> | null>;
  /** Last lookup failure, for /api/health. */
  lastError?: { message: string; at: string } | undefined;
};

export interface MessengerDeps {
  /** Meta App Secret; when set, events without a valid X-Hub-Signature-256 are rejected. */
  appSecret?: string;
  profiles?: ProfileLookup;
  /** Publishes page-level settings such as ice breakers (needs the page token). */
  pageSetup?: { setIceBreakers(items: { question: string; payload: string }[]): Promise<void> };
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

/** FAQ chatbot: clinic-approved answers, cached matching, auto-reply with human handover. */
export interface ChatbotDeps {
  faq: FaqStore;
  matcher: FaqMatcher;
  settings: AutoReplySettingsStore;
  safety?: SafetyPolicy;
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
  chatbot?: ChatbotDeps;
  /** Recent auto-reply decisions (Redis in production) shown in the Chatbot tab. */
  autoReplyLog?: AutoReplyLog;
  /** When set, FAQ and chatbot settings changes need the `x-admin-token` header. */
  adminToken?: string;
}

const FaqEntryDto = z.object({
  id: z.string(),
  topic: z.enum(FAQ_TOPICS),
  question: z.string().max(300),
  variants: z.array(z.string().max(200)).max(30).default([]),
  answer: z.string(),
  quickLabel: z.string(),
  followUps: z.array(z.string()).default([]),
  link: z.object({ title: z.string(), url: z.string().max(500) }).optional(),
});

const SettingsDto = z.object({
  enabled: z.boolean(),
  threshold: z.number().min(0).max(1),
  handoffMessage: z.string().max(640).default(""),
  clarify: z.boolean().default(true),
});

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
  const chatbot: Required<ChatbotDeps> = {
    faq: deps.chatbot?.faq ?? new InMemoryFaqStore(AURA_CLINIC_FAQ),
    matcher: deps.chatbot?.matcher ?? new KeywordFaqMatcher(),
    settings:
      deps.chatbot?.settings ??
      new InMemoryAutoReplySettingsStore({
        enabled: false,
        threshold: 0.75,
        handoffMessage: DEFAULT_HANDOFF_MESSAGE,
        clarify: true,
      }),
    safety: deps.chatbot?.safety ?? new ClinicSafetyPolicy(),
  };
  const autoReplyLog = deps.autoReplyLog ?? new InMemoryAutoReplyLog();
  const autoReply = new AutoReplyToCustomer(
    repo,
    chatbot.faq,
    chatbot.matcher,
    chatbot.safety,
    chatbot.settings,
    deps.gateway,
    clock,
    ids,
  );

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
  app.use("/faq/match", aiGuard);

  const requireAdmin = async (
    c: Parameters<Parameters<typeof app.use>[1]>[0],
    next: () => Promise<void>,
  ) => {
    if (deps.adminToken && c.req.header("x-admin-token") !== deps.adminToken) {
      return c.json({ error: "unauthorized" }, 401);
    }
    await next();
  };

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
      messengerProfileError: deps.messenger?.profiles?.lastError ?? null,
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
  /** Customers whose failed name lookup was already logged (once per instance). */
  const profileFailuresLogged = new Set<string>();
  const withProfiles = async (messages: IncomingMessage[], profiles?: ProfileLookup) => {
    if (!profiles) return messages;
    for (const m of messages) {
      const existing = await repo.findByChannelCustomer(m.channel, m.customer.externalId);
      // Look up new senders, and existing ones still shown with the placeholder name.
      if (existing && existing.customer.displayName !== m.customer.displayName) continue;
      const profile = await profiles.lookup(m.customer.externalId);
      if (!profile) {
        const key = `${m.channel}:${m.customer.externalId}`;
        if (!profileFailuresLogged.has(key)) {
          profileFailuresLogged.add(key);
          await autoReplyLog
            .record({
              at: new Date().toISOString(),
              channel: m.channel,
              customer: m.customer.displayName,
              action: "error",
              reason: "profile_lookup",
              error: profiles.lastError?.message ?? "không rõ",
            })
            .catch(() => {});
        }
        continue;
      }
      m.customer = { externalId: m.customer.externalId, ...profile };
      if (existing) {
        existing.updateCustomerProfile(profile);
        await repo.save(existing);
      }
    }
    return messages;
  };

  const ingest = async (messages: IncomingMessage[]) => {
    for (const m of messages) {
      // 1) store + show the message at once, 2) let the bot answer, 3) classify (AI, slowest).
      const { conversation } = await receive.execute(m, { classify: false });
      await inboxVersion.bump();
      const logged = {
        at: new Date().toISOString(),
        channel: m.channel,
        customer: conversation.customer.displayName,
      };
      try {
        const outcome = await autoReply.execute({
          conversationId: conversation.id,
          ...(m.quickReplyPayload ? { quickReplyPayload: m.quickReplyPayload } : {}),
        });
        if (outcome.action === "skipped" && outcome.reason === "send_failed") {
          console.warn("auto-reply send failed:", outcome.error);
        }
        await autoReplyLog
          .record({
            ...logged,
            action: outcome.action,
            ...("reason" in outcome && outcome.reason ? { reason: outcome.reason } : {}),
            ...("error" in outcome && outcome.error ? { error: outcome.error.slice(0, 300) } : {}),
          })
          .catch(() => {});
      } catch (err) {
        // The message is stored; a person can still answer it from the inbox.
        const error = String((err as Error)?.message ?? err).slice(0, 300);
        console.warn("auto-reply failed:", error);
        await autoReplyLog.record({ ...logged, action: "error", error }).catch(() => {});
      }
      await inboxVersion.bump();
      await receive.execute(m);
    }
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
      if (!valid) {
        // Facebook's own events failing here usually means MESSENGER_APP_SECRET is wrong.
        const incoming = parseMessengerWebhook(body);
        if (incoming.length) {
          await autoReplyLog
            .record({
              at: new Date().toISOString(),
              channel: "messenger",
              customer: incoming[0]?.customer.displayName ?? "Không rõ",
              action: "error",
              reason: "invalid_signature",
              error:
                "Chữ ký webhook không khớp: kiểm tra MESSENGER_APP_SECRET trên Vercel đúng App Secret hiện tại rồi Redeploy",
            })
            .catch(() => {});
        }
        return c.json({ error: "invalid_signature" }, 401);
      }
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

  // ---- FAQ chatbot ----
  const faqView = async () => {
    const { version, kb } = await chatbot.faq.load();
    return {
      version,
      entries: kb.entries.map((e) => ({ ...e.toJSON(), needsOwnerInput: e.needsOwnerInput() })),
    };
  };
  app.get("/faq", async (c) => c.json(await faqView()));
  app.put("/faq", requireAdmin, async (c) => {
    const parsed = z
      .object({ entries: z.array(FaqEntryDto).max(200) })
      .safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);
    try {
      const { version } = await chatbot.faq.replace(
        parsed.data.entries.map((e) => FaqEntry.create(e)),
      );
      return c.json({ version });
    } catch (err) {
      if (err instanceof DomainError)
        return c.json({ error: "invalid_faq", message: err.message }, 400);
      throw err;
    }
  });
  app.post("/faq/match", async (c) => {
    const parsed = z
      .object({ text: z.string().trim().min(1).max(1000) })
      .safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid_body" }, 400);
    const text = parsed.data.text;
    const { version, kb } = await chatbot.faq.load();
    const found = await chatbot.matcher.match({ text, entries: kb.entries, version });
    const entry = found ? kb.get(found.entryId) : undefined;
    const settings = await chatbot.settings.get();
    return c.json({
      handoff: chatbot.safety.assess(text),
      match:
        found && entry
          ? {
              ...found,
              question: entry.question,
              answer: entry.answer,
              needsOwnerInput: entry.needsOwnerInput(),
              wouldAutoReply: found.confidence >= settings.threshold && !entry.needsOwnerInput(),
              followUps: kb.followUpsOf(entry.id).map((f) => ({ id: f.id, label: f.quickLabel })),
            }
          : null,
    });
  });
  // ---- Starter questions: offered as buttons before the customer types (ice breakers) ----
  const popularFaqIds = async () => {
    const counts = new Map<string, number>();
    for (const conv of await repo.list()) {
      for (const m of conv.messages) {
        if (m.sentBy === "bot" && m.faqId) counts.set(m.faqId, (counts.get(m.faqId) ?? 0) + 1);
      }
    }
    return [...counts].sort((a, b) => b[1] - a[1]).map(([id]) => id);
  };
  const starters = async () => {
    const { kb } = await chatbot.faq.load();
    return kb.starters(await popularFaqIds());
  };
  app.get("/chatbot/starters", async (c) =>
    c.json({
      messenger: Boolean(deps.messenger?.pageSetup),
      starters: (await starters()).map((e) => ({
        id: e.id,
        question: e.question,
        needsOwnerInput: e.needsOwnerInput(),
      })),
    }),
  );
  app.post("/chatbot/starters/publish", requireAdmin, async (c) => {
    const setup = deps.messenger?.pageSetup;
    if (!setup) return c.json({ error: "messenger_not_connected" }, 409);
    const items = (await starters()).map((e) => ({
      question: e.question,
      payload: `${FAQ_PAYLOAD_PREFIX}${e.id}`,
    }));
    try {
      await setup.setIceBreakers(items);
    } catch (err) {
      return c.json({ error: "messenger_failed", message: (err as Error).message }, 502);
    }
    return c.json({ published: items.length });
  });

  app.get("/chatbot/settings", async (c) => c.json(await chatbot.settings.get()));
  app.put("/chatbot/settings", requireAdmin, async (c) => {
    const parsed = SettingsDto.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);
    await chatbot.settings.save(parsed.data);
    return c.json(parsed.data);
  });
  app.get("/chatbot/stats", async (c) => {
    const all = await repo.list();
    const bot = all.flatMap((x) => x.messages.filter((m) => m.sentBy === "bot" && m.faqId));
    return c.json({
      recent: await autoReplyLog.recent().catch(() => []),
      conversations: all.length,
      botReplies: bot.length,
      handoffs: all.filter((x) => x.handoff).length,
      topFaqs: Object.entries(
        bot.reduce<Record<string, number>>((acc, m) => {
          acc[m.faqId ?? ""] = (acc[m.faqId ?? ""] ?? 0) + 1;
          return acc;
        }, {}),
      )
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5)
        .map(([faqId, count]) => ({ faqId, count })),
    });
  });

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

  const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"];
  const MAX_IMAGE_BYTES = 4 * 1024 * 1024; // Vercel functions accept ~4.5 MB request bodies
  app.post("/conversations/:id/image", async (c) => {
    const form = await c.req.formData().catch(() => null);
    const file = form?.get("file");
    if (!(file instanceof Blob) || !IMAGE_TYPES.includes(file.type)) {
      return c.json(
        { error: "invalid_image", message: "Chỉ gửi được ảnh JPG, PNG, WebP, GIF." },
        400,
      );
    }
    if (file.size > MAX_IMAGE_BYTES) {
      return c.json({ error: "too_large", message: "Ảnh quá 4 MB." }, 413);
    }
    try {
      const conv = await new SendImageReply(repo, deps.gateway, clock, ids).execute({
        conversationId: c.req.param("id"),
        image: { bytes: new Uint8Array(await file.arrayBuffer()), mimeType: file.type },
      });
      await inboxVersion.bump();
      return c.json(view(conv));
    } catch (err) {
      if (err instanceof NotFoundError) throw err;
      if (err instanceof DomainError) {
        return c.json({ error: "unsupported", message: err.message }, 422);
      }
      console.warn("image reply failed:", (err as Error)?.message);
      return c.json({ error: "channel_error", message: (err as Error)?.message ?? "" }, 502);
    }
  });

  return app;
}
