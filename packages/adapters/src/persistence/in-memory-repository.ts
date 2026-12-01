import {
  type Channel,
  Conversation,
  type ConversationRepository,
  type ConversationSnapshot,
} from "@inbox/core";

/** Stores snapshots (not live objects) so callers can't mutate stored state by accident. */
export class InMemoryConversationRepository implements ConversationRepository {
  private readonly items = new Map<string, ConversationSnapshot>();

  async findById(id: string) {
    const s = this.items.get(id);
    return s ? Conversation.fromSnapshot(structuredClone(s)) : null;
  }

  async findByChannelCustomer(channel: Channel, externalId: string) {
    for (const s of this.items.values()) {
      if (s.channel === channel && s.customer.externalId === externalId) {
        return Conversation.fromSnapshot(structuredClone(s));
      }
    }
    return null;
  }

  async save(c: Conversation) {
    this.items.set(c.id, c.toSnapshot());
  }

  async list() {
    return [...this.items.values()].map((s) => Conversation.fromSnapshot(structuredClone(s)));
  }
}
