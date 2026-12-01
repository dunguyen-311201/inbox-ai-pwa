import type { IncomingMessage } from "@inbox/core";

/**
 * TikTok does not offer a general public DM API. Access to TikTok Shop / Business
 * messaging is partner-gated, so we accept a *normalised relay format* that any
 * approved integration (or an automation bridge) can POST to /webhooks/tiktok.
 * See docs/adr/0005-channel-integration-strategy.md.
 */
export interface TikTokRelayPayload {
  type: "message";
  conversation_id: string;
  message_id: string;
  sender: { user_id: string; nickname?: string };
  text: string;
  create_time: number; // unix seconds
}

export function parseTikTokWebhook(body: unknown): IncomingMessage[] {
  const b = body as Partial<TikTokRelayPayload> | null;
  if (b?.type !== "message" || !b.message_id || !b.sender?.user_id || !b.text) return [];
  return [
    {
      channel: "tiktok",
      externalMessageId: b.message_id,
      customer: {
        externalId: b.sender.user_id,
        displayName: b.sender.nickname ?? `Khách TikTok ${b.sender.user_id}`,
      },
      text: b.text,
      sentAt: new Date((b.create_time ?? Date.now() / 1000) * 1000),
    },
  ];
}
