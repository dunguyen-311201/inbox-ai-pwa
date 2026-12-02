import { describe, expect, it } from "vitest";
import { HttpClassifier, HttpSuggester } from "../src/services/http-adapters";
import { detectServer } from "../src/services/settings";

function fakeFetch(body: unknown, status = 200) {
  const calls: { url: string; init?: RequestInit }[] = [];
  const f = (async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    return new Response(JSON.stringify(body), { status });
  }) as typeof fetch;
  return { f, calls };
}

describe("HTTP adapters", () => {
  it("HttpClassifier posts to /api/classify and maps the result", async () => {
    const { f, calls } = fakeFetch({
      category: "order",
      priority: "high",
      sentiment: "positive",
      confidence: 0.8,
      source: "ai",
    });
    const c = await new HttpClassifier("https://x.dev", f).classify({
      text: "đặt",
      channel: "zalo",
    });
    expect(c.category).toBe("order");
    expect(calls[0]?.url).toBe("https://x.dev/api/classify");
  });

  it("HttpSuggester throws on HTTP errors (so the fallback kicks in)", async () => {
    const { f } = fakeFetch({ error: "x" }, 500);
    await expect(
      new HttpSuggester("", f).suggest({
        channel: "zalo",
        customer: { externalId: "1", displayName: "A" },
        history: [],
        classification: null,
      }),
    ).rejects.toThrow("API 500");
  });

  it("detectServer returns AI status or null", async () => {
    expect(await detectServer("", fakeFetch({ ok: true, ai: true, model: "m" }).f)).toEqual({
      ai: true,
      model: "m",
      inbox: "memory",
    });
    expect(await detectServer("", fakeFetch({}, 404).f)).toBeNull();
  });
});
