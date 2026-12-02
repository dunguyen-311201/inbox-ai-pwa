import { describe, expect, it } from "vitest";
import { depsFromEnv } from "../src/config";

describe("depsFromEnv AI provider selection", () => {
  it("runs rule-based without any key", () => {
    const d = depsFromEnv({});
    expect(d.aiEnabled).toBe(false);
    expect(d.provider).toBe("none");
  });

  it("picks Gemini when only GEMINI_API_KEY is set", () => {
    const d = depsFromEnv({ GEMINI_API_KEY: "g" });
    expect(d.aiEnabled).toBe(true);
    expect(d.provider).toBe("gemini");
    expect(d.model).toMatch(/^gemini/);
  });

  it("honours AI_PROVIDER and model overrides", () => {
    const d = depsFromEnv({
      AI_PROVIDER: "openai",
      ANTHROPIC_API_KEY: "a",
      OPENAI_API_KEY: "o",
      OPENAI_MODEL: "gpt-x",
    });
    expect(d.provider).toBe("openai");
    expect(d.model).toBe("gpt-x");
  });

  it("prefers Claude when several keys exist and AI_PROVIDER is unset", () => {
    expect(depsFromEnv({ ANTHROPIC_API_KEY: "a", GEMINI_API_KEY: "g" }).provider).toBe("claude");
  });

  it("falls back to rules when AI_PROVIDER names a provider without a key", () => {
    const d = depsFromEnv({ AI_PROVIDER: "gemini" });
    expect(d.aiEnabled).toBe(false);
    expect(d.provider).toBe("none");
  });
});

describe("depsFromEnv FAQ chatbot", () => {
  it("keeps auto-reply off by default and reads its settings from env", async () => {
    expect(await depsFromEnv({}).chatbot?.settings.get()).toMatchObject({ enabled: false });
    const d = depsFromEnv({
      AUTO_REPLY_ENABLED: "true",
      AUTO_REPLY_THRESHOLD: "0.9",
      ADMIN_TOKEN: "t",
    });
    expect(await d.chatbot?.settings.get()).toMatchObject({ enabled: true, threshold: 0.9 });
    expect(d.adminToken).toBe("t");
  });

  it("matches with keywords + the configured LLM, behind the Redis answer cache", () => {
    const d = depsFromEnv({
      GEMINI_API_KEY: "g",
      UPSTASH_REDIS_REST_URL: "https://x.upstash.io",
      UPSTASH_REDIS_REST_TOKEN: "t",
    });
    expect(d.chatbot?.matcher.constructor.name).toBe("CachedFaqMatcher");
    expect(d.chatbot?.faq.constructor.name).toBe("RedisFaqStore");
  });
});

describe("depsFromEnv business context", () => {
  it("uses the Aura Clinic context unless BUSINESS_CONTEXT is set", () => {
    expect(depsFromEnv({}).businessContext).toMatch(/Aura Clinic/);
    expect(depsFromEnv({ BUSINESS_CONTEXT: "Shop X" }).businessContext).toBe("Shop X");
  });
});

describe("depsFromEnv AI classification cache", () => {
  it("caches AI classifications in Redis when Redis is configured", () => {
    const d = depsFromEnv({
      GEMINI_API_KEY: "g",
      UPSTASH_REDIS_REST_URL: "https://x.upstash.io",
      UPSTASH_REDIS_REST_TOKEN: "t",
    });
    const primary = (d.classifier as unknown as { primary: object }).primary;
    expect(primary.constructor.name).toBe("CachedClassifier");
  });
});
