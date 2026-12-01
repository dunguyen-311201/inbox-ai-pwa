import { describe, expect, it } from "vitest";
import { DomainError } from "../src/domain/errors";
import { ReplySuggestion } from "../src/domain/reply-suggestion";

describe("ReplySuggestion", () => {
  it("trims text", () => {
    const s = ReplySuggestion.create({ text: "  Dạ shop chào bạn ạ  ", tone: "friendly" });
    expect(s.text).toBe("Dạ shop chào bạn ạ");
  });

  it("rejects empty text", () => {
    expect(() => ReplySuggestion.create({ text: "   ", tone: "formal" })).toThrow(DomainError);
  });

  it("rejects text longer than 1000 characters", () => {
    expect(() => ReplySuggestion.create({ text: "a".repeat(1001), tone: "concise" })).toThrow(
      DomainError,
    );
  });
});
