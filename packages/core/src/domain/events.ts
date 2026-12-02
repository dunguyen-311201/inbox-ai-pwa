import type { ClassificationProps } from "./classification";
import type { HandoffReason } from "./faq";

export type DomainEvent =
  | { type: "MessageReceived"; conversationId: string; messageId: string; occurredAt: Date }
  | {
      type: "ConversationClassified";
      conversationId: string;
      classification: ClassificationProps;
      occurredAt: Date;
    }
  | { type: "ReplySent"; conversationId: string; messageId: string; occurredAt: Date }
  | { type: "ConversationArchived"; conversationId: string; occurredAt: Date }
  | { type: "HandoffRequested"; conversationId: string; reason: HandoffReason; occurredAt: Date };
