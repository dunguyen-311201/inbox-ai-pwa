import {
  Classification,
  type ClassifyInput,
  type MessageClassifier,
  type ReplySuggester,
  ReplySuggestion,
  type SuggestInput,
} from "@inbox/core";
import { z } from "zod";
import {
  buildClassifyPrompt,
  buildSuggestPrompt,
  CLASSIFIER_SYSTEM,
  SUGGESTER_SYSTEM,
} from "../claude/prompts";
import { ClassificationSchema, SuggestionsSchema } from "../claude/schemas";
import type { StructuredLlm } from "./structured-llm";

function jsonSchema(schema: z.ZodType): Record<string, unknown> {
  const { $schema: _ignored, ...rest } = z.toJSONSchema(schema) as Record<string, unknown>;
  return rest;
}

const CLASSIFICATION_JSON = jsonSchema(ClassificationSchema);
const SUGGESTIONS_JSON = jsonSchema(SuggestionsSchema);

/** MessageClassifier for any vendor behind StructuredLlm (Gemini, OpenAI, GitHub Models...). */
export class LlmMessageClassifier implements MessageClassifier {
  constructor(private readonly llm: StructuredLlm) {}

  async classify(input: ClassifyInput): Promise<Classification> {
    const raw = await this.llm.generateJson({
      name: "classification",
      system: CLASSIFIER_SYSTEM,
      user: buildClassifyPrompt(input),
      schema: CLASSIFICATION_JSON,
    });
    const out = ClassificationSchema.parse(raw);
    return Classification.create({
      ...out,
      confidence: Math.min(1, Math.max(0, out.confidence)),
      source: "ai",
    });
  }
}

export class LlmReplySuggester implements ReplySuggester {
  constructor(private readonly llm: StructuredLlm) {}

  async suggest(input: SuggestInput): Promise<ReplySuggestion[]> {
    const raw = await this.llm.generateJson({
      name: "suggestions",
      system: SUGGESTER_SYSTEM,
      user: buildSuggestPrompt(input),
      schema: SUGGESTIONS_JSON,
    });
    const suggestions = SuggestionsSchema.parse(raw)
      .suggestions.filter((s) => s.text.trim())
      .slice(0, 3)
      .map((s) => ReplySuggestion.create({ text: s.text.slice(0, 1000), tone: s.tone }));
    if (suggestions.length === 0) throw new Error("Model returned no suggestions");
    return suggestions;
  }
}
