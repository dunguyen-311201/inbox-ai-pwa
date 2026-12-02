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
