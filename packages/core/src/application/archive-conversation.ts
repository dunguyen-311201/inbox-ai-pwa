import { NotFoundError } from "../domain/errors";
import type { ConversationRepository } from "./ports";

/** Use case: hide a handled / spam conversation from the inbox. */
export class ArchiveConversation {
  constructor(private readonly repo: ConversationRepository) {}

  async execute(input: { conversationId: string }) {
    const conversation = await this.repo.findById(input.conversationId);
    if (!conversation) throw new NotFoundError("Conversation", input.conversationId);
    conversation.archive();
    await this.repo.save(conversation);
    return conversation;
  }
}
