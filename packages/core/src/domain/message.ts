export type Direction = "inbound" | "outbound";

export const ATTACHMENT_TYPES = ["image", "video", "audio", "file", "sticker"] as const;
export type AttachmentType = (typeof ATTACHMENT_TYPES)[number];

/** A photo, video, sticker… the customer sent, hosted by the channel's CDN. */
export interface MessageAttachment {
  readonly type: AttachmentType;
  readonly url: string;
}

const MAX_ATTACHMENTS = 10;

/** Keeps only well-formed https attachments: the inbox renders these URLs directly. */
export function cleanAttachments(list: readonly MessageAttachment[] | undefined) {
  return (list ?? [])
    .filter(
      (a) =>
        (ATTACHMENT_TYPES as readonly string[]).includes(a.type) &&
        typeof a.url === "string" &&
        /^https:\/\/[^\s]+$/i.test(a.url),
    )
    .slice(0, MAX_ATTACHMENTS)
    .map((a) => ({ type: a.type, url: a.url }));
}

export interface Message {
  readonly id: string;
  readonly direction: Direction;
  readonly text: string;
  readonly sentAt: Date;
  /** Set when the chatbot (not a person) sent this outbound message. */
  readonly sentBy?: "bot";
  /** The FAQ entry the bot answered with, if any. */
  readonly faqId?: string;
  /** Photos, videos, stickers… sent with the message. */
  readonly attachments?: readonly MessageAttachment[];
}
