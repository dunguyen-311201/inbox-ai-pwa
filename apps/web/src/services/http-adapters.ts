import {
  Classification,
  type ClassificationProps,
  type ClassifyInput,
  type MessageClassifier,
  type ReplySuggester,
  ReplySuggestion,
  type ReplySuggestionProps,
  type SuggestInput,
} from "@inbox/core";

const toDto = (history: SuggestInput["history"]) =>
  history.map((m) => ({ ...m, sentAt: m.sentAt.toISOString() }));

async function post<T>(fetchImpl: typeof fetch, url: string, body: unknown): Promise<T> {
  const res = await fetchImpl(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`API ${res.status}`);
  return (await res.json()) as T;
}

/** Driven adapter: calls apps/api so the Claude key stays on the server. */
export class HttpClassifier implements MessageClassifier {
  constructor(
    private readonly baseUrl: string,
    private readonly fetchImpl: typeof fetch = (...a) => fetch(...a),
  ) {}

  async classify({ text, channel, history }: ClassifyInput) {
    const body = await post<ClassificationProps>(this.fetchImpl, `${this.baseUrl}/api/classify`, {
      text,
      channel,
      ...(history ? { history: toDto(history) } : {}),
    });
    return Classification.create(body);
  }
}

export class HttpSuggester implements ReplySuggester {
  constructor(
    private readonly baseUrl: string,
    private readonly fetchImpl: typeof fetch = (...a) => fetch(...a),
  ) {}

  async suggest(input: SuggestInput) {
    const body = await post<{ suggestions: ReplySuggestionProps[] }>(
      this.fetchImpl,
      `${this.baseUrl}/api/suggest`,
      {
        channel: input.channel,
        customer: input.customer,
        history: toDto(input.history),
        classification: input.classification?.toJSON() ?? null,
        ...(input.businessContext ? { businessContext: input.businessContext } : {}),
      },
    );
    return body.suggestions.map((s) => ReplySuggestion.create(s));
  }
}
