export type Direction = "inbound" | "outbound";

export interface Message {
  readonly id: string;
  readonly direction: Direction;
  readonly text: string;
  readonly sentAt: Date;
  /** Set when the chatbot (not a person) sent this outbound message. */
  readonly sentBy?: "bot";
  /** The FAQ entry the bot answered with, if any. */
  readonly faqId?: string;
}
