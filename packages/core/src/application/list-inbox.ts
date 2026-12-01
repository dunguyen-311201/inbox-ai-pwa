import type { Channel } from "../domain/channel";
import type { Category } from "../domain/classification";
import type { Conversation, ConversationStatus } from "../domain/conversation";
import type { ConversationRepository } from "./ports";

export interface InboxFilter {
  channel?: Channel;
  category?: Category;
  status?: ConversationStatus;
  search?: string;
  urgentOnly?: boolean;
}

/** Query: inbox sorted urgent-first, then newest. */
export class ListInbox {
  constructor(private readonly repo: ConversationRepository) {}

  async execute(filter: InboxFilter): Promise<Conversation[]> {
    const q = filter.search?.trim().toLowerCase();
    const all = await this.repo.list();
    return all
      .filter((c) => !filter.channel || c.channel === filter.channel)
      .filter((c) => !filter.category || c.classification?.category === filter.category)
      .filter((c) => (filter.status ? c.status === filter.status : c.status !== "archived"))
      .filter((c) => !filter.urgentOnly || c.classification?.isUrgent())
      .filter(
        (c) =>
          !q ||
          c.customer.displayName.toLowerCase().includes(q) ||
          c.messages.some((m) => m.text.toLowerCase().includes(q)),
      )
      .sort((a, b) => {
        const ua = a.classification?.isUrgent() ? 1 : 0;
        const ub = b.classification?.isUrgent() ? 1 : 0;
        if (ua !== ub) return ub - ua;
        return b.lastMessageAt.getTime() - a.lastMessageAt.getTime();
      });
  }
}
