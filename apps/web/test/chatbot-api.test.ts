import { describe, expect, it } from "vitest";
import { ChatbotApi } from "../src/services/chatbot-api";

function fakeFetch(body: unknown, status = 200) {
  const calls: { url: string; init?: RequestInit }[] = [];
  const f = (async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    return new Response(JSON.stringify(body), { status });
  }) as typeof fetch;
  return { f, calls };
}

describe("ChatbotApi", () => {
  it("loads the FAQ", async () => {
    const { f, calls } = fakeFetch({ version: "v1", entries: [] });
    expect(await new ChatbotApi("https://x.dev/", f).faq()).toEqual({ version: "v1", entries: [] });
    expect(calls[0]?.url).toBe("https://x.dev/api/faq");
  });

  it("saves FAQ and settings with the admin token", async () => {
    const { f, calls } = fakeFetch({ version: "v2" });
    const api = new ChatbotApi("", f, () => "tok");
    await api.saveFaq([]);
    expect(calls[0]?.url).toBe("/api/faq");
    expect(calls[0]?.init?.method).toBe("PUT");
    expect((calls[0]?.init?.headers as Record<string, string> | undefined)?.["x-admin-token"]).toBe(
      "tok",
    );
    await api.saveSettings({ enabled: true, threshold: 0.8, handoffMessage: "" });
    expect(calls[1]?.url).toBe("/api/chatbot/settings");
  });

  it("turns API errors into readable messages", async () => {
    const { f } = fakeFetch({ error: "unauthorized" }, 401);
    await expect(new ChatbotApi("", f).saveFaq([])).rejects.toThrow(/mã quản trị/i);
    const bad = fakeFetch({ error: "invalid_faq", message: "FAQ x: unknown follow-up y" }, 400);
    await expect(new ChatbotApi("", bad.f).saveFaq([])).rejects.toThrow(/unknown follow-up/);
  });

  it("loads and publishes the starter questions", async () => {
    const { f, calls } = fakeFetch({ messenger: true, starters: [] });
    const api = new ChatbotApi("", f, () => "tok");
    expect(await api.starters()).toEqual({ messenger: true, starters: [] });
    expect(calls[0]?.url).toBe("/api/chatbot/starters");
    await api.publishStarters();
    expect(calls[1]?.url).toBe("/api/chatbot/starters/publish");
    expect(calls[1]?.init?.method).toBe("POST");
  });

  it("explains that Messenger must be connected before publishing", async () => {
    const { f } = fakeFetch({ error: "messenger_not_connected" }, 409);
    await expect(new ChatbotApi("", f).publishStarters()).rejects.toThrow(/Messenger/);
  });

  it("tries a question", async () => {
    const { f, calls } = fakeFetch({ handoff: { handoff: false }, match: null });
    await new ChatbotApi("", f).tryQuestion("ở đâu");
    expect(calls[0]?.url).toBe("/api/faq/match");
    expect(JSON.parse(String(calls[0]?.init?.body))).toEqual({ text: "ở đâu" });
  });
});

describe("describeAutoReply", () => {
  it("explains the bot's decision in Vietnamese", async () => {
    const { describeAutoReply } = await import("../src/services/chatbot-api");
    expect(describeAutoReply({ action: "replied" })).toBe("Bot đã tự trả lời");
    expect(
      describeAutoReply({ action: "error", reason: "profile_lookup", error: "(#230) x" }),
    ).toMatch(/Không lấy được tên khách.*#230/);
    expect(describeAutoReply({ action: "skipped", reason: "disabled" })).toMatch(/đang tắt/);
    expect(
      describeAutoReply({
        action: "skipped",
        reason: "send_failed",
        error: "Messenger send failed: x",
      }),
    ).toMatch(/Gửi lỗi.*x/);
    expect(describeAutoReply({ action: "handoff", reason: "complaint" })).toMatch(/nhân viên/);
    expect(describeAutoReply({ action: "error", reason: "invalid_signature", error: "x" })).toMatch(
      /Chữ ký webhook sai/,
    );
  });
});
