import { NotFoundError } from "../domain/errors";
import type { ChannelGateway, Clock, ConversationRepository, IdGenerator } from "./ports";

/** Use case: the agent sends (possibly edited) reply back to the customer's channel. */
export class SendReply {
  constructor(
    private readonly repo: ConversationRepository,
    private readonly gateway: ChannelGateway,
    private readonly clock: Clock,
    private readonly ids: IdGenerator,
  ) {}

  async execute(input: { conversationId: string; text: string }) {
    const conversation = await this.repo.findById(input.conversationId);
    if (!conversation) throw new NotFoundError("Conversation", input.conversationId);
    const { externalMessageId } = await this.gateway.send({
      channel: conversation.channel,
      recipientExternalId: conversation.customer.externalId,
      text: input.text,
    });
    conversation.reply({
      id: externalMessageId || this.ids.next("out"),
      text: input.text,
      sentAt: this.clock.now(),
    });
    await this.repo.save(conversation);
    return conversation;
  }
}
