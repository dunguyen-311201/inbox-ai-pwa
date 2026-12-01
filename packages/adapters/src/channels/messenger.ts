import type { ChannelGateway, IncomingMessage } from "@inbox/core";

interface MessengerEvent {
  sender?: { id?: string };
  timestamp?: number;
  message?: { mid?: string; text?: string; is_echo?: boolean };
}

/**
 * Anti-corruption layer: Meta Messenger Platform webhook → IncomingMessage[].
 * https://developers.facebook.com/docs/messenger-platform/webhooks
 */
export function parseMessengerWebhook(body: unknown): IncomingMessage[] {
  const b = body as { object?: string; entry?: { messaging?: MessengerEvent[] }[] } | null;
  if (b?.object !== "page" || !Array.isArray(b.entry)) return [];
  const out: IncomingMessage[] = [];
  for (const entry of b.entry) {
    for (const ev of entry.messaging ?? []) {
      const m = ev.message;
      if (!m || m.is_echo || !m.text || !m.mid || !ev.sender?.id) continue;
      out.push({
        channel: "messenger",
        externalMessageId: m.mid,
        customer: {
          externalId: ev.sender.id,
          displayName: `Khách Messenger ${ev.sender.id.slice(-4)}`,
        },
        text: m.text,
        sentAt: new Date(ev.timestamp ?? Date.now()),
      });
    }
  }
  return out;
}

/** Messenger Send API. Needs a Page access token with pages_messaging permission. */
export class MessengerGateway implements Pick<ChannelGateway, "send"> {
  constructor(
    private readonly pageAccessToken: string,
    private readonly fetchImpl: typeof fetch = fetch,
    private readonly graphVersion = "v21.0",
  ) {}

  async send({ recipientExternalId, text }: { recipientExternalId: string; text: string }) {
    const res = await this.fetchImpl(
      `https://graph.facebook.com/${this.graphVersion}/me/messages?access_token=${encodeURIComponent(this.pageAccessToken)}`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          recipient: { id: recipientExternalId },
          messaging_type: "RESPONSE",
          message: { text },
        }),
      },
    );
    if (!res.ok) throw new Error(`Messenger send failed: ${res.status}`);
    const json = (await res.json()) as { message_id?: string };
    return { externalMessageId: json.message_id ?? "" };
  }
}
