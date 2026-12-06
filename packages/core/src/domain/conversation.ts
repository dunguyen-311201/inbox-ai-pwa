import type { Channel } from "./channel";
import { Classification, type ClassificationProps } from "./classification";
import { DomainError } from "./errors";
import type { DomainEvent } from "./events";
import type { HandoffReason } from "./faq";
import { cleanAttachments, type Message, type MessageAttachment } from "./message";
import { ReplySuggestion, type ReplySuggestionProps } from "./reply-suggestion";

export type ConversationStatus = "open" | "replied" | "archived";

export interface Customer {
  readonly externalId: string;
  readonly displayName: string;
  readonly avatarUrl?: string;
}

export interface ConversationSnapshot {
  id: string;
  channel: Channel;
  customer: Customer;
  status: ConversationStatus;
  openedAt: string;
  unreadCount: number;
  messages: {
    id: string;
    direction: Message["direction"];
    text: string;
    sentAt: string;
    sentBy?: "bot";
    faqId?: string;
    attachments?: readonly MessageAttachment[];
  }[];
  classification: ClassificationProps | null;
  suggestions: ReplySuggestionProps[];
  /** Present while the bot has handed this conversation to a person. */
  handoff?: Handoff;
  /** Every handover and when a person took over (response-time reports). */
  handoffHistory?: HandoffRecord[];
}

export interface Handoff {
  reason: HandoffReason;
  at: string;
}

export interface HandoffRecord extends Handoff {
  /** When a person first replied after the handover. */
  resolvedAt?: string;
}

interface NewMessage {
  id: string;
  text: string;
  sentAt: Date;
  attachments?: readonly MessageAttachment[];
}

/**
 * Aggregate root: one customer thread on one channel.
 * All state changes go through methods so invariants hold.
 */
export class Conversation {
  private _messages: Message[] = [];
  private _status: ConversationStatus = "open";
  private _unread = 0;
  private _classification: Classification | null = null;
  private _suggestions: ReplySuggestion[] = [];
  private _events: DomainEvent[] = [];
  private _handoff: Handoff | null = null;
  private _handoffHistory: HandoffRecord[] = [];

  private constructor(
    readonly id: string,
    readonly channel: Channel,
    private _customer: Customer,
    readonly openedAt: Date,
  ) {}

  static open(props: { id: string; channel: Channel; customer: Customer; openedAt: Date }) {
    if (!props.customer.externalId) throw new DomainError("Customer externalId is required");
    return new Conversation(props.id, props.channel, props.customer, props.openedAt);
  }

  get customer(): Customer {
    return this._customer;
  }

  /** The channel told us who the customer is (name/avatar); identity stays the same. */
  updateCustomerProfile(profile: { displayName: string; avatarUrl?: string }): void {
    const displayName = profile.displayName.trim();
    if (!displayName) throw new DomainError("Customer displayName must not be empty");
    this._customer = {
      externalId: this._customer.externalId,
      displayName,
      ...(profile.avatarUrl ? { avatarUrl: profile.avatarUrl } : {}),
    };
  }

  get messages(): readonly Message[] {
    return this._messages;
  }
  get status() {
    return this._status;
  }
  get unreadCount() {
    return this._unread;
  }
  get classification() {
    return this._classification;
  }
  get suggestions(): readonly ReplySuggestion[] {
    return this._suggestions;
  }
  /** Non-null while a person must take over (the bot stays quiet until a human replies). */
  get handoff(): Handoff | null {
    return this._handoff;
  }

  get handoffHistory(): readonly HandoffRecord[] {
    return this._handoffHistory;
  }

  requestHuman(reason: HandoffReason, at: Date): void {
    if (this._handoff) return;
    this._handoff = { reason, at: at.toISOString() };
    this._handoffHistory.push({ ...this._handoff });
    this._events.push({
      type: "HandoffRequested",
      conversationId: this.id,
      reason,
      occurredAt: at,
    });
  }

  /** Did the bot already answer this FAQ in this conversation? */
  botAnswered(faqId: string): boolean {
    return this._messages.some((m) => m.sentBy === "bot" && m.faqId === faqId);
  }

  /** Did the bot answer this FAQ at or after `since`? */
  botAnsweredSince(faqId: string, since: Date): boolean {
    return this._messages.some(
      (m) => m.sentBy === "bot" && m.faqId === faqId && m.sentAt.getTime() >= since.getTime(),
    );
  }

  get lastMessageAt(): Date {
    return this._messages.at(-1)?.sentAt ?? this.openedAt;
  }

  latestCustomerMessage(): Message | undefined {
    for (let i = this._messages.length - 1; i >= 0; i--) {
      const m = this._messages[i];
      if (m && m.direction === "inbound") return m;
    }
    return undefined;
  }

  hasMessage(id: string) {
    return this._messages.some((m) => m.id === id);
  }

  receiveCustomerMessage(msg: NewMessage): void {
    const text = msg.text.trim();
    if (!text) throw new DomainError("Message text must not be empty");
    if (this.hasMessage(msg.id)) return; // idempotent: webhooks may be delivered twice
    const attachments = cleanAttachments(msg.attachments);
    this._messages.push({
      id: msg.id,
      direction: "inbound",
      text,
      sentAt: msg.sentAt,
      ...(attachments.length ? { attachments } : {}),
    });
    this._unread += 1;
    if (this._status !== "open") this._status = "open";
    this._suggestions = [];
    this._events.push({
      type: "MessageReceived",
      conversationId: this.id,
      messageId: msg.id,
      occurredAt: msg.sentAt,
    });
  }

  classify(classification: Classification): void {
    this._classification = classification;
    this._events.push({
      type: "ConversationClassified",
      conversationId: this.id,
      classification: classification.toJSON(),
      occurredAt: new Date(),
    });
  }

  attachSuggestions(suggestions: ReplySuggestion[]): void {
    this._suggestions = [...suggestions];
  }

  markRead(): void {
    this._unread = 0;
  }

  reply(msg: NewMessage, by: { by: "bot"; faqId?: string } | null = null): void {
    if (this._status === "archived")
      throw new DomainError("Cannot reply to an archived conversation");
    const text = msg.text.trim();
    if (!text) throw new DomainError("Reply text must not be empty");
    const attachments = cleanAttachments(msg.attachments);
    this._messages.push({
      id: msg.id,
      direction: "outbound",
      text,
      sentAt: msg.sentAt,
      ...(attachments.length ? { attachments } : {}),
      ...(by ? { sentBy: "bot" as const } : {}),
      ...(by?.faqId ? { faqId: by.faqId } : {}),
    });
    // A person answering takes the conversation back from the handover queue.
    if (!by && this._handoff) {
      const open = [...this._handoffHistory].reverse().find((h) => !h.resolvedAt);
      if (open) open.resolvedAt = msg.sentAt.toISOString();
      this._handoff = null;
    }
    // The bot's holding message must not hide a handed-over conversation from staff.
    if (!(by && this._handoff)) {
      this._status = "replied";
      this._unread = 0;
    }
    this._suggestions = [];
    this._events.push({
      type: "ReplySent",
      conversationId: this.id,
      messageId: msg.id,
      occurredAt: msg.sentAt,
    });
  }

  archive(): void {
    this._status = "archived";
    this._events.push({
      type: "ConversationArchived",
      conversationId: this.id,
      occurredAt: new Date(),
    });
  }

  pullEvents(): DomainEvent[] {
    const events = this._events;
    this._events = [];
    return events;
  }

  toSnapshot(): ConversationSnapshot {
    return {
      id: this.id,
      channel: this.channel,
      customer: { ...this.customer },
      status: this._status,
      openedAt: this.openedAt.toISOString(),
      unreadCount: this._unread,
      messages: this._messages.map((m) => ({ ...m, sentAt: m.sentAt.toISOString() })),
      classification: this._classification?.toJSON() ?? null,
      suggestions: this._suggestions.map((s) => s.toJSON()),
      ...(this._handoff ? { handoff: { ...this._handoff } } : {}),
      ...(this._handoffHistory.length
        ? { handoffHistory: this._handoffHistory.map((h) => ({ ...h })) }
        : {}),
    };
  }

  static fromSnapshot(s: ConversationSnapshot): Conversation {
    const c = new Conversation(s.id, s.channel, s.customer, new Date(s.openedAt));
    c._status = s.status;
    c._unread = s.unreadCount;
    c._messages = s.messages.map((m) => {
      const { attachments, ...rest } = m;
      const clean = cleanAttachments(attachments);
      return {
        ...rest,
        sentAt: new Date(m.sentAt),
        ...(clean.length ? { attachments: clean } : {}),
      };
    });
    c._classification = s.classification ? Classification.create(s.classification) : null;
    c._suggestions = s.suggestions.map((x) => ReplySuggestion.create(x));
    c._handoff = s.handoff ? { ...s.handoff } : null;
    // Snapshots saved before the history existed only know the open handover.
    c._handoffHistory =
      s.handoffHistory?.map((h) => ({ ...h })) ?? (s.handoff ? [{ ...s.handoff }] : []);
    return c;
  }
}
