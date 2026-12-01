import { describe, expect, it } from "vitest";
import { RuleBasedClassifier } from "../src/classifiers/rule-based-classifier";
import { FallbackClassifier, FallbackSuggester } from "../src/fallback";
import { TemplateReplySuggester } from "../src/suggesters/template-reply-suggester";

const broken = {
  classify: async () => {
    throw new Error("network");
  },
  suggest: async () => {
    throw new Error("network");
  },
};

describe("Fallback decorators", () => {
  it("classifier uses secondary when primary fails", async () => {
    const errors: unknown[] = [];
    const c = new FallbackClassifier(broken, new RuleBasedClassifier(), (e) => errors.push(e));
    const r = await c.classify({ text: "Cho mình đặt hàng", channel: "zalo" });
    expect(r.source).toBe("rules");
    expect(errors).toHaveLength(1);
  });

  it("suggester uses secondary when primary fails", async () => {
    const s = new FallbackSuggester(broken, new TemplateReplySuggester());
    const r = await s.suggest({
      channel: "zalo",
      customer: { externalId: "1", displayName: "X" },
      history: [],
      classification: null,
    });
    expect(r.length).toBeGreaterThan(0);
  });
});
