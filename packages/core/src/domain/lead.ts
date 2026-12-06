import type { Channel } from "./channel";
import type { Conversation } from "./conversation";
import { isBotMarker } from "./follow-up";

/**
 * - `needs_staff`: handed over and waiting for a person
 * - `engaged`: a real back-and-forth (2+ customer messages, or staff talked to them)
 * - `new`: one question so far
 */
export type LeadStage = "needs_staff" | "engaged" | "new";

/** Read model for marketing: who wrote, what they were interested in, where they are. */
export interface Lead {
  conversationId: string;
  channel: Channel;
  customerName: string;
  firstContactAt: string;
  lastMessageAt: string;
  /** FAQ ids the bot answered for them, sorted. */
  interests: string[];
  stage: LeadStage;
}

export function toLead(c: Conversation): Lead {
  const interests = new Set<string>();
  let inbound = 0;
  let staff = false;
  for (const m of c.messages) {
    if (m.direction === "inbound") inbound += 1;
    else if (m.sentBy !== "bot") staff = true;
    else if (m.faqId && !isBotMarker(m.faqId)) interests.add(m.faqId);
  }
  return {
    conversationId: c.id,
    channel: c.channel,
    customerName: c.customer.displayName,
    firstContactAt: c.openedAt.toISOString(),
    lastMessageAt: c.lastMessageAt.toISOString(),
    interests: [...interests].sort(),
    stage: c.handoff ? "needs_staff" : inbound >= 2 || staff ? "engaged" : "new",
  };
}
