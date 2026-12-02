import type { Conversation } from "../domain/conversation";
import { NotFoundError } from "../domain/errors";
import {
  type FaqEntry,
  type FaqKnowledgeBase,
  type HandoffReason,
  isWithinReplyWindow,
  MENU_FAQ_ID,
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

/** Marks the bot's "which one do you mean?" message (FAQ ids cannot contain "_"). */
export const CLARIFY_MARKER = "__clarify";
export const CLARIFY_TEXT =
  "Dạ để tư vấn đúng, bạn đang muốn hỏi về nội dung nào dưới đây ạ? Bạn chọn giúp mình nhé.";
const MENU_ENTRY_ID = MENU_FAQ_ID;

export type SkipReason =
  | "disabled"
  | "no_message"
  | "already_answered"
  | "human_handling"
  | "outside_window"
  | "no_match"
  | "low_confidence"
  | "needs_owner_input"
  | "send_failed"
  | "sticker";

/** Sent when the customer's message is a photo, video or file: a person has to look at it. */
export const PHOTO_RECEIVED_MESSAGE =
  "Dạ Aura Clinic đã nhận được hình ảnh/tệp của bạn. Chuyên viên sẽ xem và phản hồi bạn sớm nhất ạ.";

/** Channel adapters turn attachments into a bracketed label such as "[Hình ảnh]". */
const isAttachmentLabel = (text: string) => /^\[[^\]]+\]$/.test(text.trim());

export type AutoReplyOutcome =
  | { action: "replied"; faqId: string; confidence: number; source: string }
  | { action: "handoff"; reason: HandoffReason }
  | { action: "clarified"; options: string[] }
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

    if (isAttachmentLabel(last.text)) {
      // A sticker is small talk; a photo (often of the skin) or file needs a person.
      if (last.text.trim() === "[Sticker]") return { action: "skipped", reason: "sticker" };
      return this.handOver(conversation, "attachment", PHOTO_RECEIVED_MESSAGE);
    }

    const verdict = this.safety.assess(last.text);
    if (verdict.handoff) {
      return this.handOver(conversation, verdict.reason, settings.handoffMessage);
    }

    const { version, kb } = await this.faq.load();
    const match = await this.findMatch(input.quickReplyPayload, last.text, kb, version);
    const entry = match ? kb.get(match.entryId) : undefined;
    const unsure =
      !match || !entry || (match.confidence < settings.threshold && !entry.needsOwnerInput());
    if (unsure && settings.clarify) {
      const asked = await this.askBack(conversation, match, kb, settings.handoffMessage);
      if (asked) return asked;
    }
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
    // Saying hi again is not a failed answer: greet again.
    if (
      match.source !== "quick_reply" &&
      entry.id !== MENU_ENTRY_ID &&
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

  /** Not sure what the customer means: offer the closest questions once, then hand over. */
  private async askBack(
    conversation: Conversation,
    match: FaqMatch | null,
    kb: FaqKnowledgeBase,
    handoffMessage: string,
  ): Promise<AutoReplyOutcome | null> {
    const since = new Date(this.clock.now().getTime() - REPEAT_WINDOW_MS);
    if (conversation.botAnsweredSince(CLARIFY_MARKER, since)) {
      return this.handOver(conversation, "unclear", handoffMessage);
    }
    const candidates = match?.alternatives ?? (match ? [match] : []);
    let options = [...new Set(candidates.map((c) => c.entryId))]
      .map((id) => kb.get(id))
      .filter((e): e is FaqEntry => Boolean(e) && e?.id !== MENU_ENTRY_ID)
      .slice(0, 3);
    if (!options.length) options = kb.followUpsOf(MENU_ENTRY_ID);
    if (!options.length) return null;

    const buttons = QUICK_REPLY_CHANNELS.includes(conversation.channel);
    const text = buttons
      ? CLARIFY_TEXT
      : `${CLARIFY_TEXT}\n${options.map((o) => `• ${o.question}`).join("\n")}`;
    try {
      const { externalMessageId } = await this.gateway.send({
        channel: conversation.channel,
        recipientExternalId: conversation.customer.externalId,
        typing: true,
        text,
        ...(buttons
          ? {
              quickReplies: options.map((o) => ({
                title: o.quickLabel,
                payload: `${FAQ_PAYLOAD_PREFIX}${o.id}`,
              })),
            }
          : {}),
      });
      conversation.reply(
        { id: externalMessageId || this.ids.next("bot"), text, sentAt: this.clock.now() },
        { by: "bot", faqId: CLARIFY_MARKER },
      );
      await this.repo.save(conversation);
    } catch {
      return null;
    }
    return { action: "clarified", options: options.map((o) => o.id) };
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
    let text = entry.answer;
    if (entry.link && !buttons) text += `\n${entry.link.title}: ${entry.link.url}`;
    if (followUps.length && !buttons) {
      text += `\n\n${FOLLOW_UP_INTRO}\n${followUps.map((f) => `• ${f.question}`).join("\n")}`;
    }
    const { externalMessageId } = await this.gateway.send({
      channel: conversation.channel,
      recipientExternalId: conversation.customer.externalId,
      typing: true,
      text,
      ...(followUps.length && buttons
        ? {
            quickReplies: followUps.map((f) => ({
              title: f.quickLabel,
              payload: `${FAQ_PAYLOAD_PREFIX}${f.id}`,
            })),
          }
        : {}),
      ...(entry.link && buttons ? { buttons: [{ ...entry.link }] } : {}),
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
          typing: true,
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
