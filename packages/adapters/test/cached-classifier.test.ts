import { Classification } from "@inbox/core";
import { describe, expect, it } from "vitest";
import { CachedClassifier, type RedisLike } from "../src";
import { FakeRedis } from "./fake-redis";

const ai = (source: "ai" | "rules" = "ai") => {
  const calls: string[] = [];
  return {
    calls,
    classify: async ({ text }: { text: string }) => {
      calls.push(text);
      return Classification.create({
        category: "product_question",
        priority: "medium",
        sentiment: "neutral",
        confidence: 0.8,
        source,
      });
    },
  };
};

describe("CachedClassifier", () => {
  it("classifies a repeated customer question from Redis instead of calling the AI again", async () => {
    const inner = ai();
    const c = new CachedClassifier(inner, new FakeRedis(), { namespace: "gemini-x" });
    await c.classify({ text: "Giá trị mụn bao nhiêu ạ?", channel: "messenger" });
    const again = await c.classify({ text: "gia tri mun bao nhieu a", channel: "zalo" });
    expect(inner.calls).toHaveLength(1);
    expect(again.category).toBe("product_question");
    expect(again.source).toBe("ai");
  });

  it("does not cache rule-based fallbacks, and works when Redis is down", async () => {
    const rules = ai("rules");
    const c = new CachedClassifier(rules, new FakeRedis());
    await c.classify({ text: "x", channel: "messenger" });
    await c.classify({ text: "x", channel: "messenger" });
    expect(rules.calls).toHaveLength(2);

    const down: RedisLike = { cmd: async () => Promise.reject(new Error("down")) };
    const inner = ai();
    expect(
      (await new CachedClassifier(inner, down).classify({ text: "y", channel: "messenger" }))
        .category,
    ).toBe("product_question");
  });
});
