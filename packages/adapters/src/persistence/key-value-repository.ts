import {
  type Channel,
  Conversation,
  type ConversationRepository,
  type ConversationSnapshot,
} from "@inbox/core";

export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** Persists all conversations as JSON in a Storage-like store (e.g. localStorage in the PWA). */
export class KeyValueConversationRepository implements ConversationRepository {
  constructor(
    private readonly store: KeyValueStore,
    private readonly key = "inbox-ai:conversations",
  ) {}

  private read(): Record<string, ConversationSnapshot> {
    try {
      return JSON.parse(this.store.getItem(this.key) ?? "{}") as Record<
        string,
        ConversationSnapshot
      >;
    } catch {
      return {};
    }
  }

  async findById(id: string) {
    const s = this.read()[id];
    return s ? Conversation.fromSnapshot(s) : null;
  }

  async findByChannelCustomer(channel: Channel, externalId: string) {
    const s = Object.values(this.read()).find(
      (x) => x.channel === channel && x.customer.externalId === externalId,
    );
    return s ? Conversation.fromSnapshot(s) : null;
  }

  async save(c: Conversation) {
    const all = this.read();
    all[c.id] = c.toSnapshot();
    this.store.setItem(this.key, JSON.stringify(all));
  }

  async list() {
    return Object.values(this.read()).map((s) => Conversation.fromSnapshot(s));
  }

  remove(id: string) {
    const all = this.read();
    delete all[id];
    this.store.setItem(this.key, JSON.stringify(all));
  }

  clear() {
    this.store.setItem(this.key, "{}");
  }
}
