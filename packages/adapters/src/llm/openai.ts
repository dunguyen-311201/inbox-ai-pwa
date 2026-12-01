import {
  type HttpClientOptions,
  type JsonRequest,
  postJson,
  type StructuredLlm,
} from "./structured-llm";

export const DEFAULT_OPENAI_MODEL = "gpt-5-mini";

interface ChatResponse {
  choices?: { message?: { content?: string | null; refusal?: string | null } }[];
}

/**
 * OpenAI Chat Completions with strict json_schema output. Works with any compatible endpoint
 * via baseURL, e.g. GitHub Models (https://models.github.ai/inference) using a GitHub token.
 */
export class OpenAiJsonClient implements StructuredLlm {
  constructor(private readonly opts: HttpClientOptions) {}

  async generateJson(req: JsonRequest): Promise<unknown> {
    const base = (this.opts.baseURL ?? "https://api.openai.com/v1").replace(/\/+$/, "");
    const data = (await postJson(
      this.opts.fetch ?? fetch,
      `${base}/chat/completions`,
      { Authorization: `Bearer ${this.opts.apiKey}` },
      {
        model: this.opts.model ?? DEFAULT_OPENAI_MODEL,
        messages: [
          { role: "system", content: req.system },
          { role: "user", content: req.user },
        ],
        response_format: {
          type: "json_schema",
          json_schema: { name: req.name, strict: true, schema: req.schema },
        },
      },
      this.opts.timeoutMs ?? 30_000,
      "OpenAI",
    )) as ChatResponse;
    const msg = data.choices?.[0]?.message;
    if (msg?.refusal) throw new Error(`OpenAI refused: ${msg.refusal}`);
    if (!msg?.content) throw new Error("OpenAI returned no content");
    return JSON.parse(msg.content);
  }
}
