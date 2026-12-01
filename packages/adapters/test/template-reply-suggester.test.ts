import { Classification } from "@inbox/core";
import { describe, expect, it } from "vitest";
import { TemplateReplySuggester } from "../src/suggesters/template-reply-suggester";

describe("TemplateReplySuggester", () => {
  it("returns three tones personalised with the customer name", async () => {
    const s = await new TemplateReplySuggester().suggest({
      channel: "messenger",
      customer: { externalId: "1", displayName: "Hoa" },
      history: [{ id: "m", direction: "inbound", text: "Đơn mình đâu rồi", sentAt: new Date() }],
      classification: Classification.create({
        category: "shipping",
        priority: "medium",
        sentiment: "neutral",
        confidence: 0.7,
        source: "rules",
      }),
    });
    expect(s.map((x) => x.tone)).toEqual(["friendly", "formal", "concise"]);
    expect(s[0]?.text).toContain("Hoa");
  });

  it("falls back to generic templates when not classified", async () => {
    const s = await new TemplateReplySuggester().suggest({
      channel: "zalo",
      customer: { externalId: "1", displayName: "Nam" },
      history: [],
      classification: null,
    });
    expect(s).toHaveLength(3);
  });
});
