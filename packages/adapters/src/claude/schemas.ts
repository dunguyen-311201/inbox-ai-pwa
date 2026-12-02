import { CATEGORIES, PRIORITIES, SENTIMENTS, TONES } from "@inbox/core";
import { z } from "zod";

export const ClassificationSchema = z.object({
  category: z.enum(CATEGORIES),
  priority: z.enum(PRIORITIES),
  sentiment: z.enum(SENTIMENTS),
  confidence: z.number(),
  reason: z.string(),
});

export const SuggestionsSchema = z.object({
  suggestions: z.array(z.object({ text: z.string(), tone: z.enum(TONES) })),
});

export const FaqMatchSchema = z.object({
  faqId: z.string(),
  confidence: z.number(),
});
