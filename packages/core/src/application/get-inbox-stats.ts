import { CHANNELS, type Channel } from "../domain/channel";
import { CATEGORIES, type Category } from "../domain/classification";
import type { ConversationRepository } from "./ports";

export interface InboxStats {
  total: number;
  unread: number;
  urgent: number;
  replied: number;
  byChannel: Record<Channel, number>;
  byCategory: Record<Category, number>;
}

/** Query: numbers for the dashboard header. */
export class GetInboxStats {
  constructor(private readonly repo: ConversationRepository) {}

  async execute(): Promise<InboxStats> {
    const all = (await this.repo.list()).filter((c) => c.status !== "archived");
    const byChannel = Object.fromEntries(CHANNELS.map((c) => [c, 0])) as Record<Channel, number>;
    const byCategory = Object.fromEntries(CATEGORIES.map((c) => [c, 0])) as Record<
      Category,
      number
    >;
    let unread = 0;
    let urgent = 0;
    let replied = 0;
    for (const c of all) {
      byChannel[c.channel] += 1;
      if (c.classification) byCategory[c.classification.category] += 1;
      if (c.unreadCount > 0) unread += 1;
      if (c.classification?.isUrgent()) urgent += 1;
      if (c.status === "replied") replied += 1;
    }
    return { total: all.length, unread, urgent, replied, byChannel, byCategory };
  }
}
