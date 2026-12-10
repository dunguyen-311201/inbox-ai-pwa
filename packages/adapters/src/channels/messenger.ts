import type {
  ChannelGateway,
  Customer,
  IncomingMessage,
  LinkButton,
  MessageAttachment,
  QuickReply,
} from "@inbox/core";
import { hmacSha256Hex, safeEqual } from "./crypto";

interface MessengerEvent {
  sender?: { id?: string };
  timestamp?: number;
  message?: {
    mid?: string;
    text?: string;
    is_echo?: boolean;
    quick_reply?: { payload?: string };
    attachments?: { type?: string; payload?: { url?: string; sticker_id?: number } }[];
  };
  /** Tapped ice breaker / persistent-menu item / postback button. */
  postback?: { mid?: string; title?: string; payload?: string };
}

const ATTACHMENT_TEXT: Record<string, string> = {
  image: "[Hình ảnh]",
  video: "[Video]",
  audio: "[Tin nhắn thoại]",
  file: "[Tệp đính kèm]",
  location: "[Vị trí]",
  fallback: "[Liên kết]",
};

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
      const pb = ev.postback;
      if (pb && ev.sender?.id && (pb.title || pb.payload)) {
        // A tapped starter question reads like the customer typed it, and carries the FAQ id.
        out.push({
          channel: "messenger",
          externalMessageId: pb.mid ?? `pb-${ev.sender.id}-${ev.timestamp ?? Date.now()}`,
          customer: {
            externalId: ev.sender.id,
            displayName: `Khách Messenger ${ev.sender.id.slice(-4)}`,
          },
          text: (pb.title || pb.payload || "").trim(),
          sentAt: new Date(ev.timestamp ?? Date.now()),
          ...(pb.payload ? { quickReplyPayload: pb.payload } : {}),
        });
        continue;
      }
      const m = ev.message;
      if (!m || m.is_echo || !m.mid || !ev.sender?.id) continue;
      const type = m.attachments?.[0]?.type;
      const sticker = Boolean(m.attachments?.[0]?.payload?.sticker_id);
      const label = sticker ? "[Sticker]" : type ? (ATTACHMENT_TEXT[type] ?? "[Tệp đính kèm]") : "";
      const text = m.text?.trim() || label;
      const attachments = (m.attachments ?? []).flatMap((a): MessageAttachment[] => {
        const url = a.payload?.url;
        if (!url) return [];
        if (a.payload?.sticker_id) return [{ type: "sticker", url }];
        const t = a.type === "image" || a.type === "video" || a.type === "audio" ? a.type : "file";
        return a.type === "fallback" || a.type === "location" ? [] : [{ type: t, url }];
      });
      if (!text) continue;
      out.push({
        channel: "messenger",
        externalMessageId: m.mid,
        customer: {
          externalId: ev.sender.id,
          displayName: `Khách Messenger ${ev.sender.id.slice(-4)}`,
        },
        text,
        sentAt: new Date(ev.timestamp ?? Date.now()),
        ...(m.quick_reply?.payload ? { quickReplyPayload: m.quick_reply.payload } : {}),
        ...(attachments.length ? { attachments } : {}),
      });
    }
  }
  return out;
}

/** Meta signs webhooks with `X-Hub-Signature-256: sha256=HMAC_SHA256(app secret, raw body)`. */
export async function verifyMessengerSignature(input: {
  appSecret: string;
  rawBody: string;
  signature: string;
}): Promise<boolean> {
  const given = input.signature
    .trim()
    .replace(/^sha256=/i, "")
    .toLowerCase();
  if (!given) return false;
  return safeEqual(given, await hmacSha256Hex(input.appSecret, input.rawBody));
}

const GRAPH = "https://graph.facebook.com";

type GraphError = { error?: { message?: string } };

/** Messenger Send API. Needs a Page access token with pages_messaging permission. */
/** How long the bot "types" on Messenger before its reply: short, a bit longer for long answers. */
export const messengerTypingMs = (text: string) => Math.min(2000, 600 + text.length * 8);

export interface MessengerGatewayOptions {
  /** Injected in tests; defaults to setTimeout. */
  sleep?: (ms: number) => Promise<void>;
  typingMs?: (text: string) => number;
}

export class MessengerGateway implements Pick<ChannelGateway, "send"> {
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly typingMs: (text: string) => number;

  constructor(
    private readonly pageAccessToken: string,
    private readonly fetchImpl: typeof fetch = (...a) => fetch(...a),
    private readonly graphVersion = "v21.0",
    options: MessengerGatewayOptions = {},
  ) {
    this.sleep = options.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
    this.typingMs = options.typingMs ?? messengerTypingMs;
  }

  /** Sender actions (mark_seen, typing_on) are cosmetic: failures never block the reply. */
  private async senderAction(recipientExternalId: string, action: "mark_seen" | "typing_on") {
    try {
      await this.fetchImpl(`${GRAPH}/${this.graphVersion}/me/messages`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${this.pageAccessToken}`,
        },
        body: JSON.stringify({ recipient: { id: recipientExternalId }, sender_action: action }),
      });
    } catch {
      // ignore
    }
  }

  async send({
    recipientExternalId,
    text,
    quickReplies,
    buttons,
    typing,
  }: {
    recipientExternalId: string;
    text: string;
    quickReplies?: QuickReply[];
    buttons?: LinkButton[];
    typing?: boolean;
  }) {
    if (typing) {
      // Like a person: read the message, start typing, then answer. Messenger clears the
      // indicator when the message arrives.
      await this.senderAction(recipientExternalId, "mark_seen");
      await this.senderAction(recipientExternalId, "typing_on");
      await this.sleep(this.typingMs(text));
    }
    // Button templates allow 640 characters and 3 buttons; longer answers carry the link as text.
    const useTemplate = Boolean(buttons?.length) && text.length <= 640;
    const body =
      buttons?.length && !useTemplate
        ? `${text}\n${buttons.map((b) => `${b.title}: ${b.url}`).join("\n")}`
        : text;
    const res = await this.fetchImpl(`${GRAPH}/${this.graphVersion}/me/messages`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${this.pageAccessToken}`,
      },
      body: JSON.stringify({
        recipient: { id: recipientExternalId },
        messaging_type: "RESPONSE",
        message: {
          ...(useTemplate
            ? {
                attachment: {
                  type: "template",
                  payload: {
                    template_type: "button",
                    text,
                    buttons: (buttons ?? []).slice(0, 3).map((b) => ({
                      type: "web_url",
                      title: b.title.slice(0, 20),
                      url: b.url,
                    })),
                  },
                },
              }
            : { text: body }),
          ...(quickReplies?.length
            ? {
                quick_replies: quickReplies.slice(0, 13).map((q) => ({
                  content_type: "text",
                  title: q.title.slice(0, 20),
                  payload: q.payload,
                })),
              }
            : {}),
        },
      }),
    });
    const json = (await res.json().catch(() => ({}))) as GraphError & { message_id?: string };
    if (!res.ok || json.error) {
      throw new Error(`Messenger send failed: ${json.error?.message ?? res.status}`);
    }
    return { externalMessageId: json.message_id ?? "" };
  }

  /**
   * Sends a photo by uploading it with the message (multipart), so no file hosting is needed.
   * Then looks up the CDN URL Meta assigned, so the inbox can show the sent photo.
   */
  async sendImage({
    recipientExternalId,
    image,
  }: {
    recipientExternalId: string;
    image: { bytes: Uint8Array; mimeType: string };
  }): Promise<{ externalMessageId: string; url?: string }> {
    const form = new FormData();
    form.set("recipient", JSON.stringify({ id: recipientExternalId }));
    form.set("messaging_type", "RESPONSE");
    form.set(
      "message",
      JSON.stringify({ attachment: { type: "image", payload: { is_reusable: false } } }),
    );
    const ext = image.mimeType.split("/")[1] ?? "jpg";
    form.set(
      "filedata",
      new Blob([image.bytes as BlobPart], { type: image.mimeType }),
      `photo.${ext}`,
    );
    const res = await this.fetchImpl(`${GRAPH}/${this.graphVersion}/me/messages`, {
      method: "POST",
      headers: { authorization: `Bearer ${this.pageAccessToken}` },
      body: form,
    });
    const json = (await res.json().catch(() => ({}))) as GraphError & { message_id?: string };
    if (!res.ok || json.error || !json.message_id) {
      throw new Error(`Messenger send failed: ${json.error?.message ?? res.status}`);
    }
    const url = await this.attachmentUrl(json.message_id);
    return { externalMessageId: json.message_id, ...(url ? { url } : {}) };
  }

  private async attachmentUrl(messageId: string): Promise<string | undefined> {
    try {
      const res = await this.fetchImpl(
        `${GRAPH}/${this.graphVersion}/${encodeURIComponent(messageId)}?fields=attachments`,
        { headers: { authorization: `Bearer ${this.pageAccessToken}` } },
      );
      const j = (await res.json().catch(() => ({}))) as GraphError & {
        attachments?: { data?: { image_data?: { url?: string } }[] };
      };
      return res.ok && !j.error ? j.attachments?.data?.[0]?.image_data?.url : undefined;
    } catch {
      return undefined;
    }
  }
}

/** Page-level Messenger setup (Messenger Profile API). */
export class MessengerPageSetup {
  constructor(
    private readonly pageAccessToken: string,
    private readonly fetchImpl: typeof fetch = (...a) => fetch(...a),
    private readonly graphVersion = "v21.0",
  ) {}

  /**
   * Ice breakers: up to 4 questions shown when a customer opens the chat, before typing.
   * Tapping one sends a postback with its payload (handled like a quick reply).
   */
  async setIceBreakers(items: { question: string; payload: string }[]): Promise<void> {
    const res = await this.fetchImpl(`${GRAPH}/${this.graphVersion}/me/messenger_profile`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${this.pageAccessToken}`,
      },
      body: JSON.stringify({
        ice_breakers: [
          {
            locale: "default",
            call_to_actions: items.slice(0, 4).map((i) => ({
              question: i.question.slice(0, 80),
              payload: i.payload.slice(0, 1000),
            })),
          },
        ],
      }),
    });
    const json = (await res.json().catch(() => ({}))) as GraphError;
    if (!res.ok || json.error) {
      throw new Error(`Messenger setup failed: ${json.error?.message ?? res.status}`);
    }
  }
}

/** Looks up the customer's name/picture by PSID so the inbox shows real names. */
export class MessengerProfileClient {
  constructor(
    private readonly pageAccessToken: string,
    private readonly fetchImpl: typeof fetch = (...a) => fetch(...a),
    private readonly graphVersion = "v21.0",
  ) {}

  /** Last Graph failure, shown by /api/health to explain "Khách Messenger 1234" names. */
  lastError?: { message: string; at: string };

  async lookup(psid: string): Promise<Omit<Customer, "externalId"> | null> {
    // Some apps may read only `name`; try the split fields first, then the plain one.
    // Without Advanced "Business Asset User Profile Access" the profile API refuses
    // non-role users; the Page's own conversation list may still carry their name.
    const found =
      (await this.fetchProfile(psid, "first_name,last_name,profile_pic")) ??
      (await this.fetchProfile(psid, "name,profile_pic")) ??
      (await this.fetchFromConversations(psid));
    if (found) this.lastError = undefined;
    return found;
  }

  private async fetchFromConversations(psid: string): Promise<Omit<Customer, "externalId"> | null> {
    const profileError = this.lastError?.message;
    try {
      const url = new URL(`${GRAPH}/${this.graphVersion}/me/conversations`);
      url.searchParams.set("platform", "messenger");
      url.searchParams.set("user_id", psid);
      url.searchParams.set("fields", "participants");
      const res = await this.fetchImpl(url.toString(), {
        headers: { authorization: `Bearer ${this.pageAccessToken}` },
      });
      const j = (await res.json().catch(() => ({}))) as GraphError & {
        data?: { participants?: { data?: { id?: string; name?: string }[] } }[];
      };
      const name = j.data
        ?.flatMap((t) => t.participants?.data ?? [])
        .find((p) => p.id === psid)
        ?.name?.trim();
      if (!res.ok || j.error || !name) {
        const why = j.error?.message ?? (name ? `Graph HTTP ${res.status}` : "không có tên");
        this.lastError = {
          message: profileError ? `${profileError} | conversations: ${why}` : why,
          at: new Date().toISOString(),
        };
        return null;
      }
      return { displayName: name };
    } catch (err) {
      this.lastError = { message: (err as Error).message, at: new Date().toISOString() };
      return null;
    }
  }

  private async fetchProfile(
    psid: string,
    fields: string,
  ): Promise<Omit<Customer, "externalId"> | null> {
    try {
      const url = new URL(`${GRAPH}/${this.graphVersion}/${encodeURIComponent(psid)}`);
      url.searchParams.set("fields", fields);
      const res = await this.fetchImpl(url.toString(), {
        headers: { authorization: `Bearer ${this.pageAccessToken}` },
      });
      const j = (await res.json().catch(() => ({}))) as GraphError & {
        name?: string;
        first_name?: string;
        last_name?: string;
        profile_pic?: string;
      };
      // Vietnamese order: family name first.
      const name = ([j.last_name, j.first_name].filter(Boolean).join(" ") || j.name || "").trim();
      if (!res.ok || j.error || !name) {
        this.lastError = {
          message:
            j.error?.message ?? (name ? `Graph HTTP ${res.status}` : "Graph không trả về tên"),
          at: new Date().toISOString(),
        };
        return null;
      }
      return { displayName: name, ...(j.profile_pic ? { avatarUrl: j.profile_pic } : {}) };
    } catch (err) {
      this.lastError = { message: (err as Error).message, at: new Date().toISOString() };
      return null;
    }
  }
}
