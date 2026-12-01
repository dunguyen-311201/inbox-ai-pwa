import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { type ReplySuggester, ReplySuggestion, type SuggestInput } from "@inbox/core";
import type { ClaudeOptions, ClaudeParseClient } from "./client";
import { DEFAULT_CLAUDE_MODEL } from "./models";
import { buildSuggestPrompt, SUGGESTER_SYSTEM } from "./prompts";
import { SuggestionsSchema } from "./schemas";

/** Adapter: ReplySuggester backed by Claude structured outputs. */
export class ClaudeReplySuggester implements ReplySuggester {
  constructor(
    private readonly client: ClaudeParseClient,
    private readonly opts: ClaudeOptions = {},
  ) {}

  async suggest(input: SuggestInput): Promise<ReplySuggestion[]> {
    const response = await this.client.messages.parse({
      model: this.opts.model ?? DEFAULT_CLAUDE_MODEL,
      max_tokens: 8000,
      system: SUGGESTER_SYSTEM,
      messages: [{ role: "user", content: buildSuggestPrompt(input) }],
      output_config: {
        effort: this.opts.effort ?? "low",
        format: zodOutputFormat(SuggestionsSchema),
      },
    });
    if (response.stop_reason === "refusal") throw new Error("Claude refused to suggest replies");
    const out = SuggestionsSchema.parse(response.parsed_output);
    const suggestions = out.suggestions
      .filter((s) => s.text.trim())
      .slice(0, 3)
      .map((s) => ReplySuggestion.create({ text: s.text.slice(0, 1000), tone: s.tone }));
    if (suggestions.length === 0) throw new Error("Claude returned no suggestions");
    return suggestions;
  }
}
