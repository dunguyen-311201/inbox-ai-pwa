import { DomainError } from "./errors";

export const TONES = ["friendly", "formal", "concise"] as const;
export type Tone = (typeof TONES)[number];

export const TONE_LABELS: Record<Tone, string> = {
  friendly: "Thân thiện",
  formal: "Lịch sự",
  concise: "Ngắn gọn",
};

export interface ReplySuggestionProps {
  text: string;
  tone: Tone;
}

export const MAX_REPLY_LENGTH = 1000;

/** Value object: one reply the agent can pick, edit and send. */
export class ReplySuggestion {
  private constructor(
    readonly text: string,
    readonly tone: Tone,
  ) {}

  static create({ text, tone }: ReplySuggestionProps): ReplySuggestion {
    const trimmed = text.trim();
    if (!trimmed) throw new DomainError("Suggestion text must not be empty");
    if (trimmed.length > MAX_REPLY_LENGTH) {
      throw new DomainError(`Suggestion longer than ${MAX_REPLY_LENGTH} characters`);
    }
    if (!TONES.includes(tone)) throw new DomainError(`Unknown tone: ${String(tone)}`);
    return new ReplySuggestion(trimmed, tone);
  }

  toJSON(): ReplySuggestionProps {
    return { text: this.text, tone: this.tone };
  }
}
