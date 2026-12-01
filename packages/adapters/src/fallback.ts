import type {
  Classification,
  ClassifyInput,
  MessageClassifier,
  ReplySuggester,
  ReplySuggestion,
  SuggestInput,
} from "@inbox/core";

type OnError = (err: unknown) => void;

/** Decorator: try the AI first, degrade gracefully to the deterministic adapter. */
export class FallbackClassifier implements MessageClassifier {
  constructor(
    private readonly primary: MessageClassifier,
    private readonly secondary: MessageClassifier,
    private readonly onError: OnError = () => {},
  ) {}

  async classify(input: ClassifyInput): Promise<Classification> {
    try {
      return await this.primary.classify(input);
    } catch (err) {
      this.onError(err);
      return this.secondary.classify(input);
    }
  }
}

export class FallbackSuggester implements ReplySuggester {
  constructor(
    private readonly primary: ReplySuggester,
    private readonly secondary: ReplySuggester,
    private readonly onError: OnError = () => {},
  ) {}

  async suggest(input: SuggestInput): Promise<ReplySuggestion[]> {
    try {
      return await this.primary.suggest(input);
    } catch (err) {
      this.onError(err);
      return this.secondary.suggest(input);
    }
  }
}
