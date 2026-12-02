import {
  CompositeChannelGateway,
  FallbackClassifier,
  FallbackSuggester,
  MessengerGateway,
  MockChannelGateway,
  RuleBasedClassifier,
  TemplateReplySuggester,
  ZaloGateway,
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
  LlmMessageClassifier,
  LlmReplySuggester,
  OpenAiJsonClient,
} from "@inbox/adapters/llm";
import type { MessageClassifier, ReplySuggester } from "@inbox/core";
import type { AppDeps } from "./app";

export const AI_PROVIDERS = ["claude", "gemini", "openai"] as const;
export type AiProvider = (typeof AI_PROVIDERS)[number] | "none";

type Env = Record<string, string | undefined>;

interface AiWiring {
  provider: AiProvider;
  model: string;
  classifier?: MessageClassifier;
  suggester?: ReplySuggester;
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
      };
    }
    default:
      return { provider: "none", model: "rule-based" };
  }
}

/** Composition root: wires adapters from environment variables. */
export function depsFromEnv(env: Env = process.env): AppDeps {
  const ai = wireAi(env);
  const log = (err: unknown) =>
    console.warn(`[${ai.provider}] falling back:`, (err as Error)?.message);
  const rules = new RuleBasedClassifier();
  const templates = new TemplateReplySuggester();

  return {
    aiEnabled: ai.provider !== "none",
    provider: ai.provider,
    model: ai.model,
    classifier: ai.classifier ? new FallbackClassifier(ai.classifier, rules, log) : rules,
    suggester: ai.suggester ? new FallbackSuggester(ai.suggester, templates, log) : templates,
    gateway: new CompositeChannelGateway(
      {
        ...(env.MESSENGER_PAGE_ACCESS_TOKEN
          ? { messenger: new MessengerGateway(env.MESSENGER_PAGE_ACCESS_TOKEN) }
          : {}),
        ...(env.ZALO_OA_ACCESS_TOKEN ? { zalo: new ZaloGateway(env.ZALO_OA_ACCESS_TOKEN) } : {}),
      },
      new MockChannelGateway(),
    ),
    ...(env.MESSENGER_VERIFY_TOKEN ? { messengerVerifyToken: env.MESSENGER_VERIFY_TOKEN } : {}),
    corsOrigins: (env.CORS_ORIGINS ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean),
    rateLimitPerMinute: Number(env.RATE_LIMIT_PER_MINUTE ?? 30),
    ...(env.BUSINESS_CONTEXT ? { businessContext: env.BUSINESS_CONTEXT } : {}),
  };
}
