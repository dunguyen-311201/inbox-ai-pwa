import { Conversation } from "../domain/conversation";
import type {
  Clock,
  ConversationRepository,
  IdGenerator,
  IncomingMessage,
  MessageClassifier,
} from "./ports";

export interface ReceiveResult {
  conversation: Conversation;
  classificationError?: string;
}

/** Use case: a customer message arrives from any channel → store it → classify it. */
export class ReceiveIncomingMessage {
  constructor(
    private readonly repo: ConversationRepository,
    private readonly classifier: MessageClassifier,
    private readonly clock: Clock,
    private readonly ids: IdGenerator,
  ) {}

  async execute(input: IncomingMessage): Promise<ReceiveResult> {
    let conversation = await this.repo.findByChannelCustomer(
      input.channel,
      input.customer.externalId,
    );
    if (!conversation) {
      conversation = Conversation.open({
        id: this.ids.next("conv"),
        channel: input.channel,
        customer: input.customer,
        openedAt: input.sentAt ?? this.clock.now(),
      });
    }
    conversation.receiveCustomerMessage({
      id: input.externalMessageId,
      text: input.text,
      sentAt: input.sentAt,
    });

    let classificationError: string | undefined;
    try {
      const classification = await this.classifier.classify({
        text: input.text,
        channel: input.channel,
        history: conversation.messages,
      });
      conversation.classify(classification);
    } catch (err) {
      classificationError = err instanceof Error ? err.message : String(err);
    }

    await this.repo.save(conversation);
    return classificationError ? { conversation, classificationError } : { conversation };
  }
}
