import { describe, expect, it } from "vitest";
import { GeminiJsonClient } from "../src/llm/gemini";
import { LlmMessageClassifier, LlmReplySuggester } from "../src/llm/llm-adapters";
import { OpenAiJsonClient } from "../src/llm/openai";
import type { StructuredLlm } from "../src/llm/structured-llm";

type Call = { url: string; init: RequestInit };

function fakeFetch(status: number, body: unknown) {
  const calls: Call[] = [];
  const fetchImpl = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response(JSON.stringify(body), { status });
  }) as unknown as typeof fetch;
  return { fetchImpl, calls };
}

const req = {
  name: "classification",
  system: "SYS",
  user: "<message>Hàng lỗi</message>",
  schema: { type: "object", properties: { a: { type: "string" } }, required: ["a"] },
};

describe("GeminiJsonClient", () => {
  it("calls generateContent with JSON schema output and parses the text part", async () => {
    const { fetchImpl, calls } = fakeFetch(200, {
      candidates: [{ content: { parts: [{ text: '{"a":"x"}' }] } }],
    });
    const out = await new GeminiJsonClient({
      apiKey: "k",
      model: "gemini-test",
      fetch: fetchImpl,
    }).generateJson(req);
    expect(out).toEqual({ a: "x" });
    const call = calls[0]!;
    expect(call.url).toBe(
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-test:generateContent",
    );
    expect((call.init.headers as Record<string, string>)["x-goog-api-key"]).toBe("k");
    const body = JSON.parse(String(call.init.body));
    expect(body.systemInstruction.parts[0].text).toBe("SYS");
    expect(body.contents[0].parts[0].text).toContain("Hàng lỗi");
    expect(body.generationConfig.responseMimeType).toBe("application/json");
    expect(body.generationConfig.responseJsonSchema).toEqual(req.schema);
  });

  it("throws on HTTP errors and blocked prompts so the fallback takes over", async () => {
    const bad = fakeFetch(429, { error: { message: "quota" } });
    await expect(
      new GeminiJsonClient({ apiKey: "k", fetch: bad.fetchImpl }).generateJson(req),
    ).rejects.toThrow(/429/);
    const blocked = fakeFetch(200, { promptFeedback: { blockReason: "SAFETY" } });
    await expect(
      new GeminiJsonClient({ apiKey: "k", fetch: blocked.fetchImpl }).generateJson(req),
    ).rejects.toThrow(/SAFETY|no candidates/i);
  });
});

describe("OpenAiJsonClient", () => {
  it("calls chat completions with a strict json_schema and parses the content", async () => {
    const { fetchImpl, calls } = fakeFetch(200, {
      choices: [{ message: { content: '{"a":"y"}', refusal: null } }],
    });
    const out = await new OpenAiJsonClient({
      apiKey: "sk",
      model: "gpt-test",
      baseURL: "https://models.github.ai/inference/",
      fetch: fetchImpl,
    }).generateJson(req);
    expect(out).toEqual({ a: "y" });
    const call = calls[0]!;
    expect(call.url).toBe("https://models.github.ai/inference/chat/completions");
    expect((call.init.headers as Record<string, string>).Authorization).toBe("Bearer sk");
    const body = JSON.parse(String(call.init.body));
    expect(body.model).toBe("gpt-test");
    expect(body.messages[0]).toEqual({ role: "system", content: "SYS" });
    expect(body.response_format.type).toBe("json_schema");
    expect(body.response_format.json_schema.strict).toBe(true);
  });

  it("throws on refusal", async () => {
    const { fetchImpl } = fakeFetch(200, {
      choices: [{ message: { content: null, refusal: "no" } }],
    });
    await expect(
      new OpenAiJsonClient({ apiKey: "sk", fetch: fetchImpl }).generateJson(req),
    ).rejects.toThrow(/refus/i);
  });
});

function fakeLlm(output: unknown) {
  const calls: Parameters<StructuredLlm["generateJson"]>[0][] = [];
  const llm: StructuredLlm = {
    async generateJson(r) {
      calls.push(r);
      return output;
    },
  };
  return { llm, calls };
}

describe("LlmMessageClassifier", () => {
  it("validates model output into a Classification", async () => {
    const { llm, calls } = fakeLlm({
      category: "complaint",
      priority: "high",
      sentiment: "negative",
      confidence: 1.4,
      reason: "Khách phàn nàn",
    });
    const c = await new LlmMessageClassifier(llm).classify({ text: "Hàng lỗi", channel: "zalo" });
    expect(c.category).toBe("complaint");
    expect(c.confidence).toBe(1);
    expect(c.source).toBe("ai");
    expect(calls[0]!.user).toContain("Hàng lỗi");
    expect(JSON.stringify(calls[0]!.schema)).not.toContain("$schema");
  });

  it("rejects output that does not match the schema", async () => {
    const { llm } = fakeLlm({ category: "nope" });
    await expect(
      new LlmMessageClassifier(llm).classify({ text: "x", channel: "zalo" }),
    ).rejects.toThrow();
  });
});

describe("LlmReplySuggester", () => {
  it("returns up to three suggestions", async () => {
    const { llm } = fakeLlm({
      suggestions: [
        { text: "Dạ shop kiểm tra ngay ạ", tone: "friendly" },
        { text: "Chúng tôi xin lỗi.", tone: "formal" },
        { text: "Shop check liền!", tone: "concise" },
        { text: "extra", tone: "concise" },
      ],
    });
    const s = await new LlmReplySuggester(llm).suggest({
      channel: "messenger",
      customer: { externalId: "1", displayName: "An" },
      history: [],
      classification: null,
    });
    expect(s).toHaveLength(3);
    expect(s[0]!.tone).toBe("friendly");
  });
});
