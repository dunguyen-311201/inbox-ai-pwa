import type { FaqEntry, FaqMatch, FaqMatcher } from "@inbox/core";
import type { RedisLike } from "../persistence/redis";
import { normalizeQuestion } from "./keyword-matcher";

type MatchInput = { text: string; entries: readonly FaqEntry[]; version: string };

/**
 * Decorator: remembers which FAQ a question maps to, in Redis, so a repeated question
 * (any case, accents or punctuation) is answered without calling the LLM again.
 * The FAQ version is part of the key: editing the FAQ invalidates every cached answer.
 */
export class CachedFaqMatcher implements FaqMatcher {
  private readonly ttl: number;
  private readonly missTtl: number;
  private readonly prefix: string;
  constructor(
    private readonly inner: FaqMatcher,
    private readonly redis: RedisLike,
    opts: { ttlSeconds?: number; missTtlSeconds?: number; prefix?: string } = {},
  ) {
    this.prefix = opts.prefix ?? "faq:match:";
    this.ttl = opts.ttlSeconds ?? 7 * 24 * 3600;
    this.missTtl = opts.missTtlSeconds ?? 3600;
  }

  private key(input: MatchInput) {
    return `${this.prefix}${input.version}:${normalizeQuestion(input.text).slice(0, 200)}`;
  }

  async match(input: MatchInput): Promise<FaqMatch | null> {
    const key = this.key(input);
    try {
      const raw = await this.redis.cmd<string | null>("GET", key);
      if (raw !== null && raw !== undefined) {
        const hit = JSON.parse(raw) as Omit<FaqMatch, "source"> | null;
        // The FAQ may have been replaced under the same text; only trust ids that still exist.
        if (hit === null) return null;
        if (input.entries.some((e) => e.id === hit.entryId)) return { ...hit, source: "cache" };
      }
    } catch {
      // Redis down: answer without the cache.
    }
    const result = await this.inner.match(input);
    try {
      const value = result
        ? {
            entryId: result.entryId,
            confidence: result.confidence,
            ...(result.alternatives ? { alternatives: result.alternatives } : {}),
          }
        : null;
      await this.redis.cmd(
        "SET",
        key,
        JSON.stringify(value),
        "EX",
        result ? this.ttl : this.missTtl,
      );
    } catch {
      // Caching is best effort.
    }
    return result;
  }
}

/**
 * Keywords first (free, instant); only when they are not confident ask the LLM, and fall
 * back to the keyword result if the LLM fails or finds nothing.
 */
export class HybridFaqMatcher implements FaqMatcher {
  constructor(
    private readonly keywords: FaqMatcher,
    private readonly ai?: FaqMatcher,
    private readonly opts: {
      acceptAt?: number;
      /** A webhook must answer fast: give up on the LLM after this long (default 6 s). */
      aiTimeoutMs?: number;
      onError?: (err: unknown) => void;
    } = {},
  ) {}

  async match(input: MatchInput): Promise<FaqMatch | null> {
    const kw = await this.keywords.match(input);
    if (!this.ai || (kw && kw.confidence >= (this.opts.acceptAt ?? 0.8))) return kw;
    try {
      const ai = await withTimeout(this.ai.match(input), this.opts.aiTimeoutMs ?? 6000);
      if (ai && ai.confidence >= (kw?.confidence ?? 0)) {
        return kw?.alternatives && !ai.alternatives ? { ...ai, alternatives: kw.alternatives } : ai;
      }
    } catch (err) {
      this.opts.onError?.(err);
    }
    return kw;
  }
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`FAQ AI match timed out after ${ms} ms`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}
