import {
  type HttpClientOptions,
  type JsonRequest,
  postJson,
  type StructuredLlm,
} from "./structured-llm";

export const DEFAULT_GEMINI_MODEL = "gemini-3.1-flash-lite";

interface GeminiResponse {
  candidates?: { content?: { parts?: { text?: string }[] }; finishReason?: string }[];
  promptFeedback?: { blockReason?: string };
}

/** Google Gemini API (generateContent) with JSON-schema structured output. */
export class GeminiJsonClient implements StructuredLlm {
  constructor(private readonly opts: HttpClientOptions) {}

  async generateJson(req: JsonRequest): Promise<unknown> {
    const base = (this.opts.baseURL ?? "https://generativelanguage.googleapis.com/v1beta").replace(
      /\/+$/,
      "",
    );
    const model = this.opts.model ?? DEFAULT_GEMINI_MODEL;
    const data = (await postJson(
      this.opts.fetch ?? fetch,
      `${base}/models/${model}:generateContent`,
      { "x-goog-api-key": this.opts.apiKey },
      {
        systemInstruction: { parts: [{ text: req.system }] },
        contents: [{ role: "user", parts: [{ text: req.user }] }],
        generationConfig: {
          responseMimeType: "application/json",
          responseJsonSchema: req.schema,
        },
      },
      this.opts.timeoutMs ?? 30_000,
      "Gemini",
    )) as GeminiResponse;
    const text = data.candidates?.[0]?.content?.parts
      ?.map((p) => p.text ?? "")
      .join("")
      .trim();
    if (!text) {
      const why = data.promptFeedback?.blockReason ?? data.candidates?.[0]?.finishReason;
      throw new Error(`Gemini returned no candidates${why ? ` (${why})` : ""}`);
    }
    return JSON.parse(text);
  }
}
