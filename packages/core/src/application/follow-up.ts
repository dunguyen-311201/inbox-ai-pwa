import {
  type FaqEntry,
  isWithinReplyWindow,
  MENU_FAQ_ID,
  QUICK_REPLY_CHANNELS,
} from "../domain/faq";
import {
  FOLLOW_UP_MARKER,
  FOLLOW_UP_OFFERS,
  FOLLOW_UP_TEXT,
  FOLLOW_UP_TOPICS,
} from "../domain/follow-up";
import { FAQ_PAYLOAD_PREFIX } from "./auto-reply";
import type {
  ChannelGateway,
  Clock,
  ConversationRepository,
  FaqStore,
  IdGenerator,
  Job,
  JobHandler,
  JobQueue,
} from "./ports";

export interface FollowUpPolicy {
  enabled: boolean;
  /** Wait this long after the bot's answer before nudging. */
  delayMinutes: number;
}

export type ScheduleFollowUpResult =
  | { scheduled: true; runAt: Date }
  | {
      scheduled: false;
      reason: "disabled" | "not_a_lead_signal" | "not_found" | "outside_window" | "duplicate";
    };

/**
 * Use case: after the bot answers a buying-intent question (price, service, promotion, booking),
 * queue one follow-up for later. The job re-checks everything before sending.
 */
export class ScheduleFollowUp {
  constructor(
    private readonly repo: ConversationRepository,
    private readonly faq: FaqStore,
    private readonly queue: JobQueue,
    private readonly clock: Clock,
    private readonly policy: FollowUpPolicy,
  ) {}

  async execute(input: { conversationId: string; faqId: string }): Promise<ScheduleFollowUpResult> {
    if (!this.policy.enabled) return { scheduled: false, reason: "disabled" };
    const { kb } = await this.faq.load();
    const entry = kb.get(input.faqId);
    if (!entry || entry.id === MENU_FAQ_ID || !FOLLOW_UP_TOPICS.includes(entry.topic)) {
      return { scheduled: false, reason: "not_a_lead_signal" };
    }
    const conversation = await this.repo.findById(input.conversationId);
    const answer = conversation?.messages.at(-1);
    const customer = conversation?.latestCustomerMessage();
    if (!conversation || !answer || !customer) return { scheduled: false, reason: "not_found" };

    const runAt = new Date(this.clock.now().getTime() + this.policy.delayMinutes * 60_000);
    if (!isWithinReplyWindow(conversation.channel, customer.sentAt, runAt)) {
      return { scheduled: false, reason: "outside_window" };
    }
    const enqueued = await this.queue.enqueue({
      type: "follow_up",
      payload: { conversationId: conversation.id, afterMessageId: answer.id },
      runAt,
      dedupeKey: `follow_up:${conversation.id}:${answer.id}`,
    });
    return enqueued ? { scheduled: true, runAt } : { scheduled: false, reason: "duplicate" };
  }
}

const DAY_MS = 86_400_000;

/** Job handler: send the follow-up only if the customer is still quiet and reachable. */
export class SendFollowUp implements JobHandler {
  constructor(
    private readonly repo: ConversationRepository,
    private readonly faq: FaqStore,
    private readonly gateway: ChannelGateway,
    private readonly clock: Clock,
    private readonly ids: IdGenerator,
  ) {}

  async handle(job: Job): Promise<string> {
    const conversation = await this.repo.findById(job.payload.conversationId ?? "");
    if (!conversation) return "skipped:not_found";
    if (conversation.handoff || conversation.status === "archived") {
      return "skipped:human_handling";
    }
    if (conversation.messages.at(-1)?.id !== job.payload.afterMessageId) {
      return "skipped:conversation_moved_on";
    }
    const now = this.clock.now();
    const customer = conversation.latestCustomerMessage();
    if (!customer || !isWithinReplyWindow(conversation.channel, customer.sentAt, now)) {
      return "skipped:outside_window";
    }
    if (conversation.botAnsweredSince(FOLLOW_UP_MARKER, new Date(now.getTime() - DAY_MS))) {
      return "skipped:already_followed_up";
    }

    const { kb } = await this.faq.load();
    // Only buttons the bot can answer on its own (no `[[...]]` blanks left in the answer).
    const offers = FOLLOW_UP_OFFERS.map((id) => kb.get(id)).filter(
      (e): e is FaqEntry => e !== undefined && !e.needsOwnerInput(),
    );
    const buttons = QUICK_REPLY_CHANNELS.includes(conversation.channel);
    const text =
      buttons || !offers.length
        ? FOLLOW_UP_TEXT
        : `${FOLLOW_UP_TEXT}\n${offers.map((o) => `• ${o.question}`).join("\n")}`;
    const { externalMessageId } = await this.gateway.send({
      channel: conversation.channel,
      recipientExternalId: conversation.customer.externalId,
      typing: true,
      text,
      ...(buttons && offers.length
        ? {
            quickReplies: offers.map((o) => ({
              title: o.quickLabel,
              payload: `${FAQ_PAYLOAD_PREFIX}${o.id}`,
            })),
          }
        : {}),
    });
    conversation.reply(
      { id: externalMessageId || this.ids.next("bot"), text, sentAt: now },
      { by: "bot", faqId: FOLLOW_UP_MARKER },
    );
    await this.repo.save(conversation);
    return "sent";
  }
}
