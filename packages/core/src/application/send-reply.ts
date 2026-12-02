import { DomainError, NotFoundError } from "../domain/errors";
import type {
  ChannelGateway,
  Clock,
  ConversationRepository,
  IdGenerator,
  OutgoingImage,
} from "./ports";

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

/** Label stored as the text of a photo message (previews, search, classification). */
export const IMAGE_MESSAGE_LABEL = "[Hình ảnh]";

/** Use case: the agent sends a photo to the customer. */
export class SendImageReply {
  constructor(
    private readonly repo: ConversationRepository,
    private readonly gateway: ChannelGateway,
    private readonly clock: Clock,
    private readonly ids: IdGenerator,
  ) {}

  async execute(input: { conversationId: string; image: OutgoingImage }) {
    const conversation = await this.repo.findById(input.conversationId);
    if (!conversation) throw new NotFoundError("Conversation", input.conversationId);
    if (!this.gateway.sendImage) throw new DomainError("Kênh này chưa hỗ trợ gửi ảnh");
    const { externalMessageId, url } = await this.gateway.sendImage({
      channel: conversation.channel,
      recipientExternalId: conversation.customer.externalId,
      image: input.image,
    });
    conversation.reply({
      id: externalMessageId || this.ids.next("out"),
      text: IMAGE_MESSAGE_LABEL,
      sentAt: this.clock.now(),
      ...(url ? { attachments: [{ type: "image" as const, url }] } : {}),
    });
    await this.repo.save(conversation);
    return conversation;
  }
}
