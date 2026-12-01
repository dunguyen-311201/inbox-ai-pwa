import type { Channel } from "../domain/channel";
import type { Classification } from "../domain/classification";
import type { Conversation, Customer } from "../domain/conversation";
import type { Message } from "../domain/message";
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
  }): Promise<{ externalMessageId: string }>;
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
}
