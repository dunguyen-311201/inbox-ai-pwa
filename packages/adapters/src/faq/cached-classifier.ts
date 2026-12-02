import {
  Classification,
  type ClassificationProps,
  type ClassifyInput,
  type MessageClassifier,
} from "@inbox/core";
import type { RedisLike } from "../persistence/redis";
import { normalizeQuestion } from "./keyword-matcher";

/**
 * Decorator: customers ask the same things over and over, so remember the AI's
 * classification of each (normalised) message text in Redis and skip the AI next time.
 * Only AI results are cached; rule-based fallbacks are free and should be retried by AI.
 */
export class CachedClassifier implements MessageClassifier {
  private readonly ttl: number;
  private readonly prefix: string;
  constructor(
    private readonly inner: MessageClassifier,
    private readonly redis: RedisLike,
    opts: { ttlSeconds?: number; namespace?: string } = {},
  ) {
    this.ttl = opts.ttlSeconds ?? 7 * 24 * 3600;
    this.prefix = `cls:${opts.namespace ?? "default"}:`;
  }

  async classify(input: ClassifyInput): Promise<Classification> {
    const text = normalizeQuestion(input.text).slice(0, 200);
    const key = `${this.prefix}${text}`;
    if (text) {
      try {
        const raw = await this.redis.cmd<string | null>("GET", key);
        if (raw) return Classification.create(JSON.parse(raw) as ClassificationProps);
      } catch {
        // Redis down: classify without the cache.
      }
    }
    const result = await this.inner.classify(input);
    if (text && result.source === "ai") {
      try {
        await this.redis.cmd("SET", key, JSON.stringify(result.toJSON()), "EX", this.ttl);
      } catch {
        // best effort
      }
    }
    return result;
  }
}
