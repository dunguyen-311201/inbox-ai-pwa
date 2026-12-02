import type { Channel } from "../domain/channel";
import type { Classification } from "../domain/classification";
import type { Conversation, Customer } from "../domain/conversation";
import type { FaqEntry, FaqKnowledgeBase, HandoffReason } from "../domain/faq";
import type { Message, MessageAttachment } from "../domain/message";
import type { ReplySuggestion } from "../domain/reply-suggestion";

/** Driven port: persistence of the Conversation aggregate. */
export interface ConversationRepository {
  findById(id: string): Promise<Conversation | null>;
  findByChannelCustomer(channel: Channel, externalId: string): Promise<Conversation | null>;
  save(conversation: Conversation): Promise<void>;
  list(): Promise<Conversation[]>;
}

export interface ClassifyInput {
  text: string;
  channel: Channel;
  history?: readonly Message[];
}

/** Driven port: anything that can classify a message (Claude, rules, ...). */
export interface MessageClassifier {
  classify(input: ClassifyInput): Promise<Classification>;
}

export interface SuggestInput {
  channel: Channel;
  customer: Customer;
  history: readonly Message[];
  classification: Classification | null;
  businessContext?: string;
}

/** Driven port: anything that can draft replies (Claude, templates, ...). */
export interface ReplySuggester {
  suggest(input: SuggestInput): Promise<ReplySuggestion[]>;
}

/** Driven port: outbound messaging per channel (Messenger Send API, Zalo OA API, ...). */
export interface ChannelGateway {
  send(input: {
    channel: Channel;
    recipientExternalId: string;
    text: string;
    /** Tappable follow-up questions, on channels that support them (Messenger). */
    quickReplies?: QuickReply[];
    /** URL buttons (e.g. "Xem bản đồ"), on channels that support them (Messenger). */
    buttons?: LinkButton[];
    /** Show "typing…" to the customer before the message lands (bot replies), where supported. */
    typing?: boolean;
  }): Promise<{ externalMessageId: string }>;
  /** Sends a photo, where the channel supports it. `url` lets the inbox show what was sent. */
  sendImage?(input: {
    channel: Channel;
    recipientExternalId: string;
    image: OutgoingImage;
  }): Promise<{ externalMessageId: string; url?: string }>;
}

export interface OutgoingImage {
  bytes: Uint8Array;
  mimeType: string;
}

export interface LinkButton {
  title: string;
  url: string;
}

export interface QuickReply {
  title: string;
  payload: string;
}

export interface Clock {
  now(): Date;
}

export interface IdGenerator {
  next(prefix?: string): string;
}

/** Normalised inbound message produced by channel adapters (anti-corruption layer). */
export interface IncomingMessage {
  channel: Channel;
  externalMessageId: string;
  customer: Customer;
  text: string;
  sentAt: Date;
  /** Payload of a tapped quick reply button (e.g. `FAQ:address`). */
  quickReplyPayload?: string;
  /** Photos, videos, stickers… (the text then holds a label such as "[Hình ảnh]"). */
  attachments?: MessageAttachment[];
}

// ---- FAQ chatbot ----

/** Driven port: the clinic-approved FAQ. Every edit yields a new version (cache key). */
export interface FaqStore {
  load(): Promise<{ version: string; kb: FaqKnowledgeBase }>;
  replace(entries: readonly FaqEntry[]): Promise<{ version: string }>;
}

export interface FaqMatch {
  entryId: string;
  /** 0..1 */
  confidence: number;
  /** keyword, ai, cache, quick_reply… (for diagnostics and stats). */
  source: string;
  /** Closest candidates (best first), so the bot can ask the customer which one they mean. */
  alternatives?: { entryId: string; confidence: number }[];
}

/** Driven port: find the FAQ entry a customer message asks about (keywords, LLM, cache…). */
export interface FaqMatcher {
  match(input: {
    text: string;
    entries: readonly FaqEntry[];
    version: string;
  }): Promise<FaqMatch | null>;
}

export type SafetyVerdict = { handoff: true; reason: HandoffReason } | { handoff: false };

/** Driven port: decides when a message must go to a person instead of the bot. */
export interface SafetyPolicy {
  assess(text: string): SafetyVerdict;
}

export interface AutoReplySettings {
  enabled: boolean;
  /** Minimum match confidence (0..1) to answer without a person. */
  threshold: number;
  /** Sent once when handing over to a person; empty = send nothing. */
  handoffMessage: string;
  /** When unsure, ask the customer which question they mean (buttons) instead of staying quiet. */
  clarify?: boolean;
}

export interface AutoReplySettingsStore {
  get(): Promise<AutoReplySettings>;
  save(settings: AutoReplySettings): Promise<void>;
}
