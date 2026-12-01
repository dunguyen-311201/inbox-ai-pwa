import Anthropic from "@anthropic-ai/sdk";

export const DEFAULT_CLAUDE_MODEL = "claude-opus-5-5";

export const CLAUDE_MODELS = [
  { id: "claude-opus-5-5", label: "Claude Opus 5.5 (chất lượng cao nhất)" },
  { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5 (cân bằng)" },
  { id: "claude-haiku-5-5", label: "Claude Haiku 5.5 (nhanh, rẻ)" },
] as const;

export interface ClaudeOptions {
  model?: string;
  effort?: "low" | "medium" | "high";
}

/** The narrow slice of the SDK we depend on — makes the adapters trivially testable. */
export interface ClaudeParseClient {
  messages: {
    // biome-ignore lint/suspicious/noExplicitAny: mirrors the SDK's generic signature
    parse(params: any): Promise<{ parsed_output: unknown; stop_reason: string | null }>;
  };
}

export function createClaudeClient(opts: {
  apiKey?: string;
  baseURL?: string;
  browser?: boolean;
}): ClaudeParseClient {
  return new Anthropic({
    ...(opts.apiKey ? { apiKey: opts.apiKey } : {}),
    ...(opts.baseURL ? { baseURL: opts.baseURL } : {}),
    // Only for the personal "bring your own key" demo mode in the PWA. Production uses apps/api.
    dangerouslyAllowBrowser: opts.browser ?? false,
  }) as unknown as ClaudeParseClient;
}
