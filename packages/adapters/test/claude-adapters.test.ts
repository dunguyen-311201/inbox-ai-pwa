import { Classification } from "@inbox/core";
import { describe, expect, it } from "vitest";
import { ClaudeMessageClassifier } from "../src/claude/claude-classifier";
import { ClaudeReplySuggester } from "../src/claude/claude-reply-suggester";
import type { ClaudeParseClient } from "../src/claude/client";

function fakeClient(parsed: unknown, stop_reason = "end_turn") {
  const calls: Record<string, unknown>[] = [];
  const client: ClaudeParseClient = {
    messages: {
      // biome-ignore lint/suspicious/noExplicitAny: test double
      parse: async (params: any) => {
        calls.push(params);
        return { parsed_output: parsed, stop_reason } as never;
      },
    },
  };
  return { client, calls };
}

describe("ClaudeMessageClassifier", () => {
  it("maps structured output to a Classification", async () => {
    const { client, calls } = fakeClient({
      category: "complaint",
      priority: "high",
      sentiment: "negative",
      confidence: 0.93,
      reason: "Khách phàn nàn hàng lỗi",
    });
    const c = await new ClaudeMessageClassifier(client, { model: "claude-opus-5-5" }).classify({
      text: "Hàng lỗi",
      channel: "tiktok",
    });
    expect(c.category).toBe("complaint");
    expect(c.source).toBe("ai");
    expect(calls[0]?.model).toBe("claude-opus-5-5");
    expect(JSON.stringify(calls[0]?.messages)).toContain("Hàng lỗi");
  });

  it("throws on refusal so the fallback can take over", async () => {
    const { client } = fakeClient(null, "refusal");
    await expect(
      new ClaudeMessageClassifier(client).classify({ text: "x", channel: "zalo" }),
    ).rejects.toThrow(/refus/i);
  });
});

describe("ClaudeReplySuggester", () => {
  it("returns suggestions and sends conversation history", async () => {
    const { client, calls } = fakeClient({
      suggestions: [
        { text: "Dạ shop kiểm tra ngay ạ", tone: "friendly" },
        { text: "Chúng tôi xin lỗi vì sự bất tiện.", tone: "formal" },
        { text: "Shop check liền nhé!", tone: "concise" },
      ],
    });
    const s = await new ClaudeReplySuggester(client).suggest({
      channel: "messenger",
      customer: { externalId: "1", displayName: "An" },
      history: [
        { id: "1", direction: "inbound", text: "Đơn mình đâu?", sentAt: new Date() },
        { id: "2", direction: "outbound", text: "Dạ bạn chờ chút", sentAt: new Date() },
      ],
      classification: Classification.create({
        category: "shipping",
        priority: "medium",
        sentiment: "neutral",
        confidence: 0.8,
        source: "ai",
      }),
      businessContext: "Shop thời trang Lan Anh",
    });
    expect(s).toHaveLength(3);
    const sent = JSON.stringify(calls[0]);
    expect(sent).toContain("Đơn mình đâu?");
    expect(sent).toContain("Shop thời trang Lan Anh");
  });
});
