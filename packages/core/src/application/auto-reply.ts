import type { Conversation } from "../domain/conversation";
import { NotFoundError } from "../domain/errors";
import {
  type FaqEntry,
  type FaqKnowledgeBase,
  type HandoffReason,
  isWithinReplyWindow,
  QUICK_REPLY_CHANNELS,
} from "../domain/faq";
import { ReplySuggestion } from "../domain/reply-suggestion";
import type {
  AutoReplySettingsStore,
  ChannelGateway,
  Clock,
  ConversationRepository,
  FaqMatch,
  FaqMatcher,
  FaqStore,
  IdGenerator,
  SafetyPolicy,
} from "./ports";

export const FAQ_PAYLOAD_PREFIX = "FAQ:";

/** Asking the same FAQ again within this window means the bot's answer did not help. */
export const REPEAT_WINDOW_MS = 30 * 60_000;

export type SkipReason =
  | "disabled"
  | "no_message"
  | "already_answered"
  | "human_handling"
  | "outside_window"
  | "no_match"
  | "low_confidence"
  | "needs_owner_input"
  | "send_failed";

export type AutoReplyOutcome =
  | { action: "replied"; faqId: string; confidence: number; source: string }
  | { action: "handoff"; reason: HandoffReason }
  | { action: "skipped"; reason: SkipReason; faqId?: string; error?: string };

const FOLLOW_UP_INTRO = "Bạn có thể hỏi thêm:";

/**
 * Use case: the FAQ chatbot answers the customer's latest message on its own when it is
 * safe and confident, offers related questions, and otherwise leaves it to a person.
 * Never throws for AI or channel failures: the human inbox is always the fallback.
 */
export class AutoReplyToCustomer {
  constructor(
    private readonly repo: ConversationRepository,
    private readonly faq: FaqStore,
    private readonly matcher: FaqMatcher,
    private readonly safety: SafetyPolicy,
    private readonly settings: AutoReplySettingsStore,
    private readonly gateway: ChannelGateway,
    private readonly clock: Clock,
    private readonly ids: IdGenerator,
  ) {}

  async execute(input: {
    conversationId: string;
    quickReplyPayload?: string;
  }): Promise<AutoReplyOutcome> {
    const settings = await this.settings.get();
    if (!settings.enabled) return { action: "skipped", reason: "disabled" };

    const conversation = await this.repo.findById(input.conversationId);
    if (!conversation) throw new NotFoundError("Conversation", input.conversationId);
    const last = conversation.latestCustomerMessage();
    if (!last || conversation.status === "archived") {
      return { action: "skipped", reason: "no_message" };
    }
    if (conversation.handoff) return { action: "skipped", reason: "human_handling" };
    // Webhooks can be delivered twice: answer each customer message at most once.
    if (conversation.messages.at(-1)?.direction === "outbound") {
      return { action: "skipped", reason: "already_answered" };
    }
    if (!isWithinReplyWindow(conversation.channel, last.sentAt, this.clock.now())) {
      return { action: "skipped", reason: "outside_window" };
    }

    const verdict = this.safety.assess(last.text);
    if (verdict.handoff) {
      return this.handOver(conversation, verdict.reason, settings.handoffMessage);
    }

    const { version, kb } = await this.faq.load();
    const match = await this.findMatch(input.quickReplyPayload, last.text, kb, version);
    const entry = match ? kb.get(match.entryId) : undefined;
    if (!match || !entry) return { action: "skipped", reason: "no_match" };

    if (match.confidence < settings.threshold || entry.needsOwnerInput()) {
      // Pre-fill the FAQ answer so the agent can check, edit and send it in one tap.
      conversation.attachSuggestions([
        ReplySuggestion.create({ text: entry.answer, tone: "friendly" }),
      ]);
      await this.repo.save(conversation);
      return {
        action: "skipped",
        reason: entry.needsOwnerInput() ? "needs_owner_input" : "low_confidence",
        faqId: entry.id,
      };
    }

    // Asking the same thing again after the bot answered means the answer did not help.
    if (
      match.source !== "quick_reply" &&
      conversation.botAnsweredSince(
        entry.id,
        new Date(this.clock.now().getTime() - REPEAT_WINDOW_MS),
      )
    ) {
      return this.handOver(conversation, "repeated_question", settings.handoffMessage);
    }

    try {
      await this.send(conversation, entry, kb);
    } catch (err) {
      return {
        action: "skipped",
        reason: "send_failed",
        faqId: entry.id,
        error: err instanceof Error ? err.message : String(err),
      };
    }
    return {
      action: "replied",
      faqId: entry.id,
      confidence: match.confidence,
      source: match.source,
    };
  }

  private async findMatch(
    payload: string | undefined,
    text: string,
    kb: FaqKnowledgeBase,
    version: string,
  ): Promise<FaqMatch | null> {
    if (payload?.startsWith(FAQ_PAYLOAD_PREFIX)) {
      const id = payload.slice(FAQ_PAYLOAD_PREFIX.length);
      if (kb.get(id)) return { entryId: id, confidence: 1, source: "quick_reply" };
    }
    try {
      return await this.matcher.match({ text, entries: kb.entries, version });
    } catch {
      return null;
    }
  }

  private async send(conversation: Conversation, entry: FaqEntry, kb: FaqKnowledgeBase) {
    const followUps = kb.followUpsOf(entry.id);
    const buttons = QUICK_REPLY_CHANNELS.includes(conversation.channel);
    const text =
      followUps.length && !buttons
        ? `${entry.answer}\n\n${FOLLOW_UP_INTRO}\n${followUps.map((f) => `• ${f.question}`).join("\n")}`
        : entry.answer;
    const { externalMessageId } = await this.gateway.send({
      channel: conversation.channel,
      recipientExternalId: conversation.customer.externalId,
      text,
      ...(followUps.length && buttons
        ? {
            quickReplies: followUps.map((f) => ({
              title: f.quickLabel,
              payload: `${FAQ_PAYLOAD_PREFIX}${f.id}`,
            })),
          }
        : {}),
    });
    conversation.reply(
      { id: externalMessageId || this.ids.next("bot"), text, sentAt: this.clock.now() },
      { by: "bot", faqId: entry.id },
    );
    await this.repo.save(conversation);
  }

  private async handOver(
    conversation: Conversation,
    reason: HandoffReason,
    message: string,
  ): Promise<AutoReplyOutcome> {
    conversation.requestHuman(reason, this.clock.now());
    if (message.trim()) {
      try {
        const { externalMessageId } = await this.gateway.send({
          channel: conversation.channel,
          recipientExternalId: conversation.customer.externalId,
          text: message.trim(),
        });
        conversation.reply(
          {
            id: externalMessageId || this.ids.next("bot"),
            text: message,
            sentAt: this.clock.now(),
          },
          { by: "bot" },
        );
      } catch {
        // The handover itself matters more than the holding message.
      }
    }
    await this.repo.save(conversation);
    return { action: "handoff", reason };
  }
}
