/** A provider-neutral "give me JSON matching this schema" call. Implemented per vendor. */
export interface JsonRequest {
  name: string;
  system: string;
  user: string;
  /** Plain JSON Schema (no `$schema` key). */
  schema: Record<string, unknown>;
}

export interface StructuredLlm {
  generateJson(req: JsonRequest): Promise<unknown>;
}

export interface HttpClientOptions {
  apiKey: string;
  model?: string;
  baseURL?: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
}

export async function postJson(
  fetchImpl: typeof fetch,
  url: string,
  headers: Record<string, string>,
  body: unknown,
  timeoutMs: number,
  vendor: string,
): Promise<unknown> {
  const res = await fetchImpl(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) {
    const detail = (await res.text().catch(() => "")).slice(0, 200);
    throw new Error(`${vendor} HTTP ${res.status}: ${detail}`);
  }
  return res.json();
}
