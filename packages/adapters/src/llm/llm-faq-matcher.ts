import type { FaqEntry, FaqMatch, FaqMatcher } from "@inbox/core";
import { z } from "zod";
import { buildFaqMatchPrompt, FAQ_MATCH_SYSTEM } from "../claude/prompts";
import { FaqMatchSchema } from "../claude/schemas";
import type { StructuredLlm } from "./structured-llm";

const { $schema: _ignored, ...FAQ_MATCH_JSON } = z.toJSONSchema(FaqMatchSchema) as Record<
  string,
  unknown
>;

/** FaqMatcher for paraphrases keywords miss: the LLM only picks an id, never writes answers. */
export class LlmFaqMatcher implements FaqMatcher {
  constructor(private readonly llm: StructuredLlm) {}

  async match(input: {
    text: string;
    entries: readonly FaqEntry[];
    version?: string;
  }): Promise<FaqMatch | null> {
    const raw = await this.llm.generateJson({
      name: "faq_match",
      system: FAQ_MATCH_SYSTEM,
      user: buildFaqMatchPrompt(input.text, input.entries),
      schema: FAQ_MATCH_JSON,
    });
    const out = FaqMatchSchema.parse(raw);
    if (!input.entries.some((e) => e.id === out.faqId)) return null;
    return {
      entryId: out.faqId,
      confidence: Math.min(1, Math.max(0, out.confidence)),
      source: "ai",
    };
  }
}
