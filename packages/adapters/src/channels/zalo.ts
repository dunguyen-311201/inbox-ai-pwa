import type { IncomingMessage } from "@inbox/core";

/**
 * Anti-corruption layer: Zalo Official Account webhook → IncomingMessage[].
 * https://developers.zalo.me/docs/official-account/webhook
 */
export function parseZaloWebhook(body: unknown): IncomingMessage[] {
  const b = body as {
    event_name?: string;
    sender?: { id?: string };
    message?: { msg_id?: string; text?: string };
    timestamp?: string | number;
  } | null;
  if (b?.event_name !== "user_send_text") return [];
  const id = b.sender?.id;
  const text = b.message?.text;
  const mid = b.message?.msg_id;
  if (!id || !text || !mid) return [];
  return [
    {
      channel: "zalo",
      externalMessageId: mid,
      customer: { externalId: id, displayName: `Khách Zalo ${id}` },
      text,
      sentAt: new Date(Number(b.timestamp ?? Date.now())),
    },
  ];
}

/** Zalo OA "customer service" message API (v3). Needs an OA access token. */
export class ZaloGateway {
  constructor(
    private readonly accessToken: string,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  async send({ recipientExternalId, text }: { recipientExternalId: string; text: string }) {
    const res = await this.fetchImpl("https://openapi.zalo.me/v3.0/oa/message/cs", {
      method: "POST",
      headers: { "content-type": "application/json", access_token: this.accessToken },
      body: JSON.stringify({ recipient: { user_id: recipientExternalId }, message: { text } }),
    });
    const json = (await res.json()) as {
      error?: number;
      message?: string;
      data?: { message_id?: string };
    };
    if (!res.ok || (json.error && json.error !== 0)) {
      throw new Error(`Zalo send failed: ${json.message ?? res.status}`);
    }
    return { externalMessageId: json.data?.message_id ?? "" };
  }
}
