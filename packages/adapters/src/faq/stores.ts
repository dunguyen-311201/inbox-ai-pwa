import {
  type AutoReplySettings,
  type AutoReplySettingsStore,
  FaqEntry,
  type FaqEntryProps,
  FaqKnowledgeBase,
  type FaqStore,
} from "@inbox/core";
import type { RedisLike } from "../persistence/redis";

/** Short stable hash so a changed seed (new deploy) also changes the cache version. */
function hash(text: string): string {
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

const build = (props: readonly FaqEntryProps[]) =>
  FaqKnowledgeBase.create(props.map((p) => FaqEntry.create(p)));

/** FAQ in Redis (`faq:entries` + `faq:version`); falls back to the seed until first edit. */
export class RedisFaqStore implements FaqStore {
  constructor(
    private readonly redis: RedisLike,
    private readonly seed: readonly FaqEntryProps[],
    private readonly prefix = "faq:",
  ) {}

  async load() {
    const raw = await this.redis.cmd<string | null>("GET", `${this.prefix}entries`);
    if (!raw) return { version: `seed-${hash(JSON.stringify(this.seed))}`, kb: build(this.seed) };
    const version = await this.redis.cmd<string | number | null>("GET", `${this.prefix}version`);
    return { version: `v${version ?? 0}`, kb: build(JSON.parse(raw) as FaqEntryProps[]) };
  }

  async replace(entries: readonly FaqEntry[]) {
    FaqKnowledgeBase.create(entries);
    await this.redis.cmd(
      "SET",
      `${this.prefix}entries`,
      JSON.stringify(entries.map((e) => e.toJSON())),
    );
    const n = await this.redis.cmd<number>("INCR", `${this.prefix}version`);
    return { version: `v${n}` };
  }
}

export class InMemoryFaqStore implements FaqStore {
  private kb: FaqKnowledgeBase;
  private n = 0;
  private readonly base = Math.random().toString(36).slice(2, 8);
  constructor(seed: readonly FaqEntryProps[]) {
    this.kb = build(seed);
  }
  async load() {
    return { version: `${this.base}-${this.n}`, kb: this.kb };
  }
  async replace(entries: readonly FaqEntry[]) {
    this.kb = FaqKnowledgeBase.create(entries);
    this.n++;
    return { version: `${this.base}-${this.n}` };
  }
}

export class RedisAutoReplySettingsStore implements AutoReplySettingsStore {
  constructor(
    private readonly redis: RedisLike,
    private readonly defaults: AutoReplySettings,
    private readonly key = "chatbot:settings",
  ) {}
  async get(): Promise<AutoReplySettings> {
    const raw = await this.redis.cmd<string | null>("GET", this.key);
    return raw
      ? { ...this.defaults, ...(JSON.parse(raw) as Partial<AutoReplySettings>) }
      : this.defaults;
  }
  async save(settings: AutoReplySettings) {
    await this.redis.cmd("SET", this.key, JSON.stringify(settings));
  }
}

export class InMemoryAutoReplySettingsStore implements AutoReplySettingsStore {
  constructor(private value: AutoReplySettings) {}
  async get() {
    return this.value;
  }
  async save(settings: AutoReplySettings) {
    this.value = { ...settings };
  }
}

export const DEFAULT_HANDOFF_MESSAGE =
  "Dạ câu hỏi này cần chuyên viên tư vấn trực tiếp. Aura Clinic đã chuyển cho nhân viên và sẽ phản hồi bạn sớm nhất ạ.";
