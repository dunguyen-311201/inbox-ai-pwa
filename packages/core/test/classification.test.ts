import { describe, expect, it } from "vitest";
import { Classification } from "../src/domain/classification";
import { DomainError } from "../src/domain/errors";

describe("Classification", () => {
  it("creates a valid classification", () => {
    const c = Classification.create({
      category: "order",
      priority: "high",
      sentiment: "positive",
      confidence: 0.9,
      source: "ai",
      reason: "Khách muốn đặt hàng",
    });
    expect(c.category).toBe("order");
    expect(c.priority).toBe("high");
    expect(c.isUrgent()).toBe(true);
  });

  it("rejects confidence outside [0,1]", () => {
    const base = {
      category: "other",
      priority: "low",
      sentiment: "neutral",
      source: "rules",
    } as const;
    expect(() => Classification.create({ ...base, confidence: 1.2 })).toThrow(DomainError);
    expect(() => Classification.create({ ...base, confidence: -0.1 })).toThrow(DomainError);
  });

  it("rejects unknown category", () => {
    expect(() =>
      Classification.create({
        // @ts-expect-error invalid on purpose
        category: "weird",
        priority: "low",
        sentiment: "neutral",
        confidence: 0.5,
        source: "rules",
      }),
    ).toThrow(DomainError);
  });

  it("treats a negative complaint as urgent even when priority is medium", () => {
    const c = Classification.create({
      category: "complaint",
      priority: "medium",
      sentiment: "negative",
      confidence: 0.7,
      source: "rules",
    });
    expect(c.isUrgent()).toBe(true);
  });

  it("spam is never urgent", () => {
    const c = Classification.create({
      category: "spam",
      priority: "high",
      sentiment: "neutral",
      confidence: 0.99,
      source: "ai",
    });
    expect(c.isUrgent()).toBe(false);
  });
});
