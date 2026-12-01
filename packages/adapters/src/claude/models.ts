export const DEFAULT_CLAUDE_MODEL = "claude-opus-5-5";

export const CLAUDE_MODELS = [
  { id: "claude-opus-5-5", label: "Claude Opus 5.5 (chất lượng cao nhất)" },
  { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5 (cân bằng)" },
  { id: "claude-haiku-5-5", label: "Claude Haiku 5.5 (nhanh, rẻ)" },
] as const;
