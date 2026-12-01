import Anthropic from "@anthropic-ai/sdk";

export { CLAUDE_MODELS, DEFAULT_CLAUDE_MODEL } from "./models";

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
