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
import type { AppDeps } from "./app";

/** Composition root: wires adapters from environment variables. */
export function depsFromEnv(env: NodeJS.ProcessEnv = process.env): AppDeps {
  const apiKey = env.ANTHROPIC_API_KEY?.trim();
  const model = env.CLAUDE_MODEL?.trim() || DEFAULT_CLAUDE_MODEL;
  const log = (err: unknown) => console.warn("[claude] falling back:", (err as Error)?.message);

  const rules = new RuleBasedClassifier();
  const templates = new TemplateReplySuggester();
  const client = apiKey ? createClaudeClient({ apiKey }) : null;

  return {
    aiEnabled: Boolean(client),
    model,
    classifier: client
      ? new FallbackClassifier(new ClaudeMessageClassifier(client, { model }), rules, log)
      : rules,
    suggester: client
      ? new FallbackSuggester(new ClaudeReplySuggester(client, { model }), templates, log)
      : templates,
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
