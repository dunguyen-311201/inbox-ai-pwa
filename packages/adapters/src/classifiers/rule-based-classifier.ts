import {
  type Category,
  Classification,
  type ClassifyInput,
  type MessageClassifier,
  type Priority,
  type Sentiment,
} from "@inbox/core";
import { containsPhrase, normalizeVi } from "../text";

interface Rule {
  category: Category;
  priority: Priority;
  sentiment: Sentiment;
  keywords: string[];
}

/** Ordered: the first matching rule wins (most specific / most important first). */
const RULES: Rule[] = [
  {
    category: "spam",
    priority: "low",
    sentiment: "neutral",
    keywords: [
      "bit.ly",
      "kiem tien",
      "trung thuong",
      "vay tien",
      "casino",
      "click vao",
      "tuyen ctv",
      "nhan qua mien phi",
    ],
  },
  {
    category: "complaint",
    priority: "high",
    sentiment: "negative",
    keywords: [
      "loi",
      "bi loi",
      "hong",
      "that vong",
      "rach",
      "sai hang",
      "giao sai",
      "tra hang",
      "hoan tien",
      "lua dao",
      "boc phot",
      "khong hai long",
      "cham qua",
      "te qua",
      "kem chat luong",
      "buc minh",
    ],
  },
  {
    category: "payment",
    priority: "high",
    sentiment: "neutral",
    keywords: [
      "chuyen khoan",
      "thanh toan",
      "stk",
      "so tai khoan",
      "cod",
      "tra tien",
      "da ck",
      "momo",
      "zalopay",
    ],
  },
  {
    category: "shipping",
    priority: "medium",
    sentiment: "neutral",
    keywords: [
      "giao hang",
      "giao",
      "van chuyen",
      "ship",
      "don hang",
      "toi dau",
      "bao gio nhan",
      "ma van don",
      "phi ship",
    ],
  },
  {
    category: "order",
    priority: "high",
    sentiment: "positive",
    keywords: ["dat", "dat hang", "chot don", "chot", "len don", "lay", "mua", "order"],
  },
  {
    category: "product_question",
    priority: "medium",
    sentiment: "neutral",
    keywords: [
      "con hang",
      "size",
      "mau",
      "gia",
      "bao nhieu",
      "chat lieu",
      "tu van",
      "co khong",
      "con khong",
      "link",
    ],
  },
  {
    category: "feedback",
    priority: "low",
    sentiment: "positive",
    keywords: [
      "dep",
      "cam on",
      "tuyet voi",
      "hai long",
      "ung ho",
      "xin xo",
      "chat luong tot",
      "ok lam",
    ],
  },
  {
    category: "greeting",
    priority: "low",
    sentiment: "neutral",
    keywords: ["hello", "hi", "chao", "xin chao", "alo", "shop oi"],
  },
];

/**
 * Deterministic, offline classifier. Used as the fallback when Claude is
 * unavailable and as the classifier in demo mode.
 */
export class RuleBasedClassifier implements MessageClassifier {
  async classify({ text }: ClassifyInput): Promise<Classification> {
    const normalized = normalizeVi(text);
    for (const rule of RULES) {
      const hits = rule.keywords.filter((k) => containsPhrase(normalized, k));
      if (hits.length > 0) {
        return Classification.create({
          category: rule.category,
          priority: rule.priority,
          sentiment: rule.sentiment,
          confidence: Math.min(0.9, 0.55 + 0.1 * hits.length),
          source: "rules",
          reason: `Từ khoá: ${hits.join(", ")}`,
        });
      }
    }
    return Classification.create({
      category: "other",
      priority: "low",
      sentiment: "neutral",
      confidence: 0.3,
      source: "rules",
      reason: "Không khớp từ khoá nào",
    });
  }
}
