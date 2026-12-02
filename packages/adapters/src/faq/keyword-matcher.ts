import type { FaqEntry, FaqMatch, FaqMatcher } from "@inbox/core";
import { normalizeVi } from "../text";

/** Normalised, punctuation-free text: "Phòng khám ở đâu ạ?" → "phong kham o dau a". */
export function normalizeQuestion(text: string): string {
  return normalizeVi(text)
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Filler words that carry no meaning for matching (after accent stripping). */
const STOPWORDS = new Set(
  (
    "a ah ad ak alo nha nhe nhi oi vay the thi la co khong ko k hong hok duoc dc cho minh em chi anh ban " +
    "shop clinic phong kham hoi xin cam on voi va cua bi muon can toi tui ben a nao gi sao ha"
  ).split(" "),
);

const tokens = (normalized: string) => normalized.split(" ").filter((t) => t && !STOPWORDS.has(t));

/**
 * Deterministic matcher: accent-insensitive phrase containment, then word overlap.
 * Free, instant and good at the common phrasings; ambiguous ones go to the LLM matcher.
 */
export class KeywordFaqMatcher implements FaqMatcher {
  async match(input: {
    text: string;
    entries: readonly FaqEntry[];
    version?: string;
  }): Promise<FaqMatch | null> {
    const text = ` ${normalizeQuestion(input.text)} `;
    const words = new Set(tokens(text.trim()));
    let best: FaqMatch | null = null;
    for (const entry of input.entries) {
      for (const phrase of [entry.question, ...entry.variants]) {
        const p = normalizeQuestion(phrase);
        if (!p) continue;
        const pTokens = p.split(" ");
        let score: number;
        if (text.includes(` ${p} `)) {
          // Longer phrases are more specific: "doi lich hen" beats "lich hen".
          score = Math.min(0.97, 0.85 + 0.03 * pTokens.length);
        } else {
          const meaningful = [...new Set(tokens(p))];
          if (!meaningful.length || !words.size) continue;
          const hits = meaningful.filter((t) => words.has(t)).length;
          score = 0.7 * (hits / meaningful.length) * 0.9 + 0.3 * (hits / words.size) * 0.9;
        }
        if (score > (best?.confidence ?? 0)) {
          best = { entryId: entry.id, confidence: Number(score.toFixed(3)), source: "keyword" };
        }
      }
    }
    return best;
  }
}
