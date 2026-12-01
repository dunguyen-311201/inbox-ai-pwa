import { NotFoundError } from "../domain/errors";
import type { ReplySuggestion } from "../domain/reply-suggestion";
import type { ConversationRepository, ReplySuggester } from "./ports";

/** Use case: ask the AI (or fallback) for reply drafts for one conversation. */
export class GenerateReplySuggestions {
  constructor(
    private readonly repo: ConversationRepository,
    private readonly suggester: ReplySuggester,
    private readonly businessContext?: string,
  ) {}

  async execute(input: { conversationId: string }): Promise<ReplySuggestion[]> {
    const conversation = await this.repo.findById(input.conversationId);
    if (!conversation) throw new NotFoundError("Conversation", input.conversationId);
    const suggestions = await this.suggester.suggest({
      channel: conversation.channel,
      customer: conversation.customer,
      history: conversation.messages,
      classification: conversation.classification,
      ...(this.businessContext ? { businessContext: this.businessContext } : {}),
    });
    conversation.attachSuggestions(suggestions);
    await this.repo.save(conversation);
    return suggestions;
  }
}
