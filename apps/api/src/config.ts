import {
  AURA_CLINIC_CONTEXT,
  AURA_CLINIC_FAQ,
  CachedClassifier,
  CachedFaqMatcher,
  ClinicSafetyPolicy,
  CompositeChannelGateway,
  DEFAULT_HANDOFF_MESSAGE,
  FallbackClassifier,
  FallbackSuggester,
  HybridFaqMatcher,
  InMemoryAutoReplySettingsStore,
  InMemoryFaqStore,
  InMemoryInboxVersion,
  InMemoryJobQueue,
  InMemoryOAuthStateStore,
  InMemoryZaloTokenStore,
  KeywordFaqMatcher,
  MessengerGateway,
  MessengerPageSetup,
  MessengerProfileClient,
  MockChannelGateway,
  RedisAutoReplySettingsStore,
  RedisConversationRepository,
  RedisFaqStore,
  RedisInboxVersion,
  type RedisLike,
  RedisOAuthStateStore,
  RedisZaloTokenStore,
  RuleBasedClassifier,
  TemplateReplySuggester,
  UpstashRestRedis,
  ZaloGateway,
  ZaloOAuth,
  ZaloProfileClient,
  ZaloTokenManager,
} from "@inbox/adapters";
import {
  ClaudeMessageClassifier,
  ClaudeReplySuggester,
  createClaudeClient,
  DEFAULT_CLAUDE_MODEL,
} from "@inbox/adapters/claude";
import {
  DEFAULT_GEMINI_MODEL,
  DEFAULT_OPENAI_MODEL,
  GeminiJsonClient,
  LlmFaqMatcher,
  LlmMessageClassifier,
  LlmReplySuggester,
  OpenAiJsonClient,
} from "@inbox/adapters/llm";
import {
  createPgClient,
  PostgresConversationRepository,
  PostgresJobQueue,
  PostgresLeadQuery,
  PostgresReportQuery,
  PostgresReportStore,
  withMigrations,
} from "@inbox/adapters/postgres";
import type {
  ConversationRepository,
  FaqMatcher,
  MessageClassifier,
  ReplySuggester,
} from "@inbox/core";
import type { AppDeps, AutomationDeps, ChatbotDeps, ZaloDeps } from "./app";

export const AI_PROVIDERS = ["claude", "gemini", "openai"] as const;
export type AiProvider = (typeof AI_PROVIDERS)[number] | "none";

type Env = Record<string, string | undefined>;

interface AiWiring {
  provider: AiProvider;
  model: string;
  classifier?: MessageClassifier;
  suggester?: ReplySuggester;
  /** LLM fallback for FAQ paraphrases the keyword matcher is unsure about. */
  faqMatcher?: FaqMatcher;
}

const keyFor: Record<(typeof AI_PROVIDERS)[number], string> = {
  claude: "ANTHROPIC_API_KEY",
  gemini: "GEMINI_API_KEY",
  openai: "OPENAI_API_KEY",
};

/** AI_PROVIDER wins when its key exists; otherwise the first provider with a key (ADR-0013). */
function pickProvider(env: Env): AiProvider {
  const has = (p: (typeof AI_PROVIDERS)[number]) => Boolean(env[keyFor[p]]?.trim());
  const wanted = env.AI_PROVIDER?.trim().toLowerCase();
  if (wanted) {
    return (AI_PROVIDERS as readonly string[]).includes(wanted) &&
      has(wanted as (typeof AI_PROVIDERS)[number])
      ? (wanted as AiProvider)
      : "none";
  }
  return AI_PROVIDERS.find(has) ?? "none";
}

function wireAi(env: Env): AiWiring {
  const provider = pickProvider(env);
  const key = provider === "none" ? "" : (env[keyFor[provider]]?.trim() ?? "");
  switch (provider) {
    case "claude": {
      const model = env.CLAUDE_MODEL?.trim() || DEFAULT_CLAUDE_MODEL;
      const client = createClaudeClient({ apiKey: key });
      return {
        provider,
        model,
        classifier: new ClaudeMessageClassifier(client, { model }),
        suggester: new ClaudeReplySuggester(client, { model }),
      };
    }
    case "gemini": {
      const model = env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL;
      const llm = new GeminiJsonClient({ apiKey: key, model });
      return {
        provider,
        model,
        classifier: new LlmMessageClassifier(llm),
        suggester: new LlmReplySuggester(llm),
        faqMatcher: new LlmFaqMatcher(llm),
      };
    }
    case "openai": {
      const model = env.OPENAI_MODEL?.trim() || DEFAULT_OPENAI_MODEL;
      const baseURL = env.OPENAI_BASE_URL?.trim();
      const llm = new OpenAiJsonClient({ apiKey: key, model, ...(baseURL ? { baseURL } : {}) });
      return {
        provider,
        model,
        classifier: new LlmMessageClassifier(llm),
        suggester: new LlmReplySuggester(llm),
        faqMatcher: new LlmFaqMatcher(llm),
      };
    }
    default:
      return { provider: "none", model: "rule-based" };
  }
}

/** Upstash Redis REST (Vercel Marketplace sets KV_REST_API_* or UPSTASH_REDIS_REST_*). ADR-0014. */
function wireRedis(env: Env): RedisLike | undefined {
  const url = (env.UPSTASH_REDIS_REST_URL ?? env.KV_REST_API_URL)?.trim();
  const token = (env.UPSTASH_REDIS_REST_TOKEN ?? env.KV_REST_API_TOKEN)?.trim();
  return url && token ? new UpstashRestRedis({ url, token }) : undefined;
}

/** Zalo OA: token manager (auto refresh), OAuth connect, profile lookup, webhook signature. */
function wireZalo(env: Env, redis: RedisLike | undefined): ZaloDeps | undefined {
  const appId = env.ZALO_APP_ID?.trim();
  if (!appId) return undefined;
  const appSecret = env.ZALO_APP_SECRET?.trim() ?? "";
  const tokens = new ZaloTokenManager({
    appId,
    appSecret,
    store: redis ? new RedisZaloTokenStore(redis) : new InMemoryZaloTokenStore(),
    seed: {
      accessToken: env.ZALO_OA_ACCESS_TOKEN?.trim() ?? "",
      refreshToken: env.ZALO_OA_REFRESH_TOKEN?.trim() ?? "",
    },
  });
  const oaId = env.ZALO_OA_ID?.trim();
  const redirectUri = env.ZALO_REDIRECT_URI?.trim();
  const oaSecretKey = env.ZALO_OA_SECRET_KEY?.trim();
  return {
    appId,
    tokens,
    profiles: new ZaloProfileClient(tokens),
    ...(oaSecretKey ? { oaSecretKey } : {}),
    ...(redirectUri ? { redirectUri } : {}),
    ...(appSecret
      ? {
          oauth: new ZaloOAuth({
            appId,
            tokens,
            states: redis ? new RedisOAuthStateStore(redis) : new InMemoryOAuthStateStore(),
            ...(oaId ? { expectedOaId: oaId } : {}),
          }),
        }
      : {}),
  };
}

/** FAQ chatbot (ADR-0015): Redis-backed FAQ + answer cache when Redis is configured. */
function wireChatbot(
  env: Env,
  redis: RedisLike | undefined,
  aiMatcher: FaqMatcher | undefined,
  log: (err: unknown) => void,
): ChatbotDeps {
  const threshold = Number(env.AUTO_REPLY_THRESHOLD ?? 0.75);
  const defaults = {
    enabled: /^(1|true|on|yes)$/i.test(env.AUTO_REPLY_ENABLED?.trim() ?? ""),
    threshold: Number.isFinite(threshold) ? Math.min(1, Math.max(0, threshold)) : 0.75,
    handoffMessage: env.AUTO_REPLY_HANDOFF_MESSAGE ?? DEFAULT_HANDOFF_MESSAGE,
    clarify: !/^(0|false|off|no)$/i.test(env.AUTO_REPLY_CLARIFY?.trim() ?? ""),
  };
  const matcher = new HybridFaqMatcher(new KeywordFaqMatcher(), aiMatcher, { onError: log });
  const ttl = Number(env.FAQ_CACHE_TTL_SECONDS ?? 7 * 24 * 3600);
  return {
    faq: redis ? new RedisFaqStore(redis, AURA_CLINIC_FAQ) : new InMemoryFaqStore(AURA_CLINIC_FAQ),
    matcher: redis ? new CachedFaqMatcher(matcher, redis, { ttlSeconds: ttl }) : matcher,
    settings: redis
      ? new RedisAutoReplySettingsStore(redis, defaults)
      : new InMemoryAutoReplySettingsStore(defaults),
    safety: new ClinicSafetyPolicy(),
  };
}

/**
 * Postgres (ADR-0016): conversations, job queue, daily reports and leads. Neon via the Vercel
 * Marketplace sets POSTGRES_URL / DATABASE_URL; Railway sets DATABASE_URL. The schema is
 * migrated on first use.
 */
function wirePostgres(
  env: Env,
): { repo: ConversationRepository; automation: Omit<AutomationDeps, "followUp"> } | undefined {
  const url = (env.DATABASE_URL ?? env.POSTGRES_URL)?.trim();
  if (!url) return undefined;
  const db = withMigrations(createPgClient(url));
  return {
    repo: new PostgresConversationRepository(db),
    automation: {
      queue: new PostgresJobQueue(db),
      reports: new PostgresReportStore(db),
      reportQuery: new PostgresReportQuery(db),
      leads: new PostgresLeadQuery(db),
    },
  };
}

const isOff = (v: string | undefined) => /^(0|false|off|no)$/i.test(v?.trim() ?? "");

/** Composition root: wires adapters from environment variables. */
export function depsFromEnv(env: Env = process.env): AppDeps {
  const ai = wireAi(env);
  let lastError: { message: string; at: string } | undefined;
  const log = (err: unknown) => {
    const message = String((err as Error)?.message ?? err).slice(0, 300);
    lastError = { message, at: new Date().toISOString() };
    console.warn(`[${ai.provider}] falling back:`, message);
  };
  const rules = new RuleBasedClassifier();
  const templates = new TemplateReplySuggester();
  const redis = wireRedis(env);
  const sql = wirePostgres(env);
  const delay = Number(env.FOLLOW_UP_DELAY_MINUTES ?? 180);
  const followUp = {
    enabled: !isOff(env.FOLLOW_UP_ENABLED),
    delayMinutes: Number.isFinite(delay) && delay > 0 ? delay : 180,
  };
  const zalo = wireZalo(env, redis);
  const pageToken = env.MESSENGER_PAGE_ACCESS_TOKEN?.trim();
  const zaloGateway = zalo?.tokens
    ? new ZaloGateway(zalo.tokens)
    : env.ZALO_OA_ACCESS_TOKEN
      ? new ZaloGateway(env.ZALO_OA_ACCESS_TOKEN)
      : undefined;

  return {
    aiEnabled: ai.provider !== "none",
    provider: ai.provider,
    model: ai.model,
    classifier: ai.classifier
      ? new FallbackClassifier(
          redis
            ? new CachedClassifier(ai.classifier, redis, {
                namespace: `${ai.provider}-${ai.model}`,
              })
            : ai.classifier,
          rules,
          log,
        )
      : rules,
    suggester: ai.suggester ? new FallbackSuggester(ai.suggester, templates, log) : templates,
    gateway: new CompositeChannelGateway(
      {
        ...(pageToken ? { messenger: new MessengerGateway(pageToken) } : {}),
        ...(zaloGateway ? { zalo: zaloGateway } : {}),
      },
      new MockChannelGateway(),
    ),
    ...(env.MESSENGER_VERIFY_TOKEN ? { messengerVerifyToken: env.MESSENGER_VERIFY_TOKEN } : {}),
    corsOrigins: (env.CORS_ORIGINS ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean),
    rateLimitPerMinute: Number(env.RATE_LIMIT_PER_MINUTE ?? 30),
    businessContext: env.BUSINESS_CONTEXT?.trim() || AURA_CLINIC_CONTEXT,
    ...(sql ? { repo: sql.repo } : redis ? { repo: new RedisConversationRepository(redis) } : {}),
    inbox: sql ? "postgres" : redis ? "redis" : "memory",
    database: sql ? "postgres" : "none",
    // Without a database the queue lives in memory: fine for one long-running server only.
    automation: sql ? { ...sql.automation, followUp } : { queue: new InMemoryJobQueue(), followUp },
    ...(env.CRON_SECRET?.trim() ? { cronSecret: env.CRON_SECRET.trim() } : {}),
    inboxVersion: redis ? new RedisInboxVersion(redis) : new InMemoryInboxVersion(),
    aiStatus: () => (lastError ? { lastError } : {}),
    chatbot: wireChatbot(env, redis, ai.faqMatcher, log),
    ...(env.ADMIN_TOKEN?.trim() ? { adminToken: env.ADMIN_TOKEN.trim() } : {}),
    ...(zalo ? { zalo } : {}),
    ...(pageToken
      ? {
          messenger: {
            profiles: new MessengerProfileClient(pageToken),
            pageSetup: new MessengerPageSetup(pageToken),
            ...(env.MESSENGER_APP_SECRET?.trim()
              ? { appSecret: env.MESSENGER_APP_SECRET.trim() }
              : {}),
          },
        }
      : {}),
  };
}
