import {
  type Channel,
  Conversation,
  type ConversationRepository,
  type ConversationSnapshot,
} from "@inbox/core";
import type { OAuthStateStore, ZaloTokenStore, ZaloTokens } from "../channels/zalo";

/** The tiny slice of Redis the adapters need: send one command, get its result. */
export interface RedisLike {
  cmd<T = unknown>(...args: (string | number)[]): Promise<T>;
}

/**
 * Upstash Redis over its REST API (plain fetch, no SDK): works in Vercel functions without
 * keeping TCP connections. https://upstash.com/docs/redis/features/restapi
 */
export class UpstashRestRedis implements RedisLike {
  private readonly url: string;
  private readonly fetchImpl: typeof fetch;
  constructor(opts: { url: string; token: string; fetchImpl?: typeof fetch }) {
    this.url = opts.url.replace(/\/+$/, "");
    this.token = opts.token;
    this.fetchImpl = opts.fetchImpl ?? ((...a) => fetch(...a));
  }
  private readonly token: string;

  async cmd<T = unknown>(...args: (string | number)[]): Promise<T> {
    const res = await this.fetchImpl(this.url, {
      method: "POST",
      headers: { authorization: `Bearer ${this.token}`, "content-type": "application/json" },
      body: JSON.stringify(args.map(String)),
    });
    const json = (await res.json().catch(() => ({}))) as { result?: T; error?: string };
    if (!res.ok || json.error)
      throw new Error(`Redis ${args[0]} failed: ${json.error ?? res.status}`);
    return json.result as T;
  }
}

/** Conversation aggregate snapshots in a Redis hash + a channel/customer index (ADR-0014). */
export class RedisConversationRepository implements ConversationRepository {
  constructor(
    private readonly redis: RedisLike,
    private readonly prefix = "inbox:",
  ) {}

  private get hash() {
    return `${this.prefix}conversations`;
  }
  private index(channel: Channel, externalId: string) {
    return `${this.prefix}by-customer:${channel}:${externalId}`;
  }
  private parse(raw: string | null) {
    return raw ? Conversation.fromSnapshot(JSON.parse(raw) as ConversationSnapshot) : null;
  }

  async findById(id: string) {
    return this.parse(await this.redis.cmd<string | null>("HGET", this.hash, id));
  }

  async findByChannelCustomer(channel: Channel, externalId: string) {
    const id = await this.redis.cmd<string | null>("GET", this.index(channel, externalId));
    return id ? this.findById(id) : null;
  }

  async save(c: Conversation) {
    await this.redis.cmd("HSET", this.hash, c.id, JSON.stringify(c.toSnapshot()));
    await this.redis.cmd("SET", this.index(c.channel, c.customer.externalId), c.id);
  }

  async list() {
    const all = (await this.redis.cmd<string[] | null>("HVALS", this.hash)) ?? [];
    return all.map((raw) => Conversation.fromSnapshot(JSON.parse(raw) as ConversationSnapshot));
  }
}

export class RedisZaloTokenStore implements ZaloTokenStore {
  constructor(
    private readonly redis: RedisLike,
    private readonly key = "zalo:oa:tokens",
  ) {}
  async get() {
    const raw = await this.redis.cmd<string | null>("GET", this.key);
    return raw ? (JSON.parse(raw) as ZaloTokens) : null;
  }
  async set(tokens: ZaloTokens) {
    await this.redis.cmd("SET", this.key, JSON.stringify(tokens));
  }
}

export class RedisOAuthStateStore implements OAuthStateStore {
  constructor(
    private readonly redis: RedisLike,
    private readonly ttlSeconds = 600,
  ) {}
  async put(state: string, verifier: string) {
    await this.redis.cmd("SET", `zalo:oauth:${state}`, verifier, "EX", this.ttlSeconds);
  }
  async take(state: string) {
    return this.redis.cmd<string | null>("GETDEL", `zalo:oauth:${state}`);
  }
}

/** Monotonic "something changed" counter so clients can poll cheaply (one GET) for new messages. */
export interface InboxVersion {
  get(): Promise<string>;
  bump(): Promise<void>;
}

export class RedisInboxVersion implements InboxVersion {
  constructor(
    private readonly redis: RedisLike,
    private readonly key = "inbox:version",
  ) {}
  async get() {
    return String((await this.redis.cmd<string | number | null>("GET", this.key)) ?? 0);
  }
  async bump() {
    await this.redis.cmd("INCR", this.key);
  }
}

export class InMemoryInboxVersion implements InboxVersion {
  private n = 0;
  // Random base: a cold-started function never repeats a version a client already saw.
  private readonly base = Math.random().toString(36).slice(2, 8);
  async get() {
    return `${this.base}-${this.n}`;
  }
  async bump() {
    this.n++;
  }
}

/** One line per incoming message: what the FAQ bot decided, so staff can see why it stayed silent. */
export interface AutoReplyLogEntry {
  at: string;
  channel: Channel;
  customer: string;
  action: "replied" | "handoff" | "clarified" | "skipped" | "error";
  reason?: string;
  error?: string;
}

export interface AutoReplyLog {
  record(entry: AutoReplyLogEntry): Promise<void>;
  recent(): Promise<AutoReplyLogEntry[]>;
}

export class RedisAutoReplyLog implements AutoReplyLog {
  constructor(
    private readonly redis: RedisLike,
    private readonly size = 20,
    private readonly key = "chatbot:log",
  ) {}
  async record(entry: AutoReplyLogEntry) {
    await this.redis.cmd("LPUSH", this.key, JSON.stringify(entry));
    await this.redis.cmd("LTRIM", this.key, 0, this.size - 1);
  }
  async recent() {
    const raw = (await this.redis.cmd<string[] | null>("LRANGE", this.key, 0, this.size - 1)) ?? [];
    return raw.map((r) => JSON.parse(r) as AutoReplyLogEntry);
  }
}

export class InMemoryAutoReplyLog implements AutoReplyLog {
  private entries: AutoReplyLogEntry[] = [];
  constructor(private readonly size = 20) {}
  async record(entry: AutoReplyLogEntry) {
    this.entries = [entry, ...this.entries].slice(0, this.size);
  }
  async recent() {
    return [...this.entries];
  }
}
