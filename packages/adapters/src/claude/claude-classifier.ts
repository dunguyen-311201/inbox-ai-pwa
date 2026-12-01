import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { Classification, type ClassifyInput, type MessageClassifier } from "@inbox/core";
import type { ClaudeOptions, ClaudeParseClient } from "./client";
import { DEFAULT_CLAUDE_MODEL } from "./models";
import { CLASSIFIER_SYSTEM, formatHistory } from "./prompts";
import { ClassificationSchema } from "./schemas";

/** Adapter: MessageClassifier backed by Claude structured outputs. */
export class ClaudeMessageClassifier implements MessageClassifier {
  constructor(
    private readonly client: ClaudeParseClient,
    private readonly opts: ClaudeOptions = {},
  ) {}

  async classify({ text, channel, history }: ClassifyInput): Promise<Classification> {
    const context = history && history.length > 1 ? formatHistory(history.slice(0, -1), 6) : "";
    const response = await this.client.messages.parse({
      model: this.opts.model ?? DEFAULT_CLAUDE_MODEL,
      max_tokens: 4096,
      system: CLASSIFIER_SYSTEM,
      messages: [
        {
          role: "user",
          content: [
            `Kênh: ${channel}`,
            context ? `<previous_messages>\n${context}\n</previous_messages>` : "",
            `<message>\n${text}\n</message>`,
          ]
            .filter(Boolean)
            .join("\n\n"),
        },
      ],
      output_config: {
        effort: this.opts.effort ?? "low",
        format: zodOutputFormat(ClassificationSchema),
      },
    });
    if (response.stop_reason === "refusal") throw new Error("Claude refused to classify");
    const out = ClassificationSchema.parse(response.parsed_output);
    return Classification.create({
      ...out,
      confidence: Math.min(1, Math.max(0, out.confidence)),
      source: "ai",
    });
  }
}
