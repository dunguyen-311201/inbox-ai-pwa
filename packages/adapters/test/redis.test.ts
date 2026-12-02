import { Conversation } from "@inbox/core";
import { describe, expect, it, vi } from "vitest";
import {
  InMemoryInboxVersion,
  RedisConversationRepository,
  RedisInboxVersion,
  type RedisLike,
  RedisOAuthStateStore,
  RedisZaloTokenStore,
  UpstashRestRedis,
} from "../src";

/** Minimal in-memory Redis covering the commands the adapters use. */
export class FakeRedis implements RedisLike {
  readonly kv = new Map<string, string>();
  readonly hashes = new Map<string, Map<string, string>>();
  async cmd<T>(...args: (string | number)[]): Promise<T> {
    const [op, key = "", ...rest] = args.map(String);
    const h = () => {
      const m = this.hashes.get(key) ?? new Map<string, string>();
      this.hashes.set(key, m);
      return m;
    };
    switch (op?.toUpperCase()) {
      case "GET":
        return (this.kv.get(key) ?? null) as T;
      case "SET":
        this.kv.set(key, rest[0] ?? "");
        return "OK" as T;
      case "INCR": {
        const n = Number(this.kv.get(key) ?? 0) + 1;
        this.kv.set(key, String(n));
        return n as T;
      }
      case "GETDEL": {
        const v = this.kv.get(key) ?? null;
        this.kv.delete(key);
        return v as T;
      }
      case "HSET":
        h().set(rest[0] ?? "", rest[1] ?? "");
        return 1 as T;
      case "HGET":
        return (h().get(rest[0] ?? "") ?? null) as T;
      case "HVALS":
        return [...h().values()] as T;
      default:
        throw new Error(`FakeRedis: unsupported ${op}`);
    }
  }
}

describe("UpstashRestRedis", () => {
  it("posts the command as a JSON array with the bearer token", async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ result: "v" })));
    const r = new UpstashRestRedis({ url: "https://eu1.upstash.io/", token: "TOK", fetchImpl });
    expect(await r.cmd("GET", "k")).toBe("v");
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://eu1.upstash.io");
    expect((init.headers as Record<string, string>).authorization).toBe("Bearer TOK");
    expect(JSON.parse(String(init.body))).toEqual(["GET", "k"]);
  });

  it("throws on Redis errors", async () => {
    const r = new UpstashRestRedis({
      url: "https://x",
      token: "t",
      fetchImpl: vi.fn(
        async () => new Response(JSON.stringify({ error: "WRONGPASS" }), { status: 401 }),
      ),
    });
    await expect(r.cmd("GET", "k")).rejects.toThrow(/WRONGPASS/);
  });
});

describe("RedisConversationRepository", () => {
  it("saves and finds conversations by id, by channel customer and lists them", async () => {
    const repo = new RedisConversationRepository(new FakeRedis());
    const c = Conversation.open({
      id: "conv1",
      channel: "zalo",
      customer: { externalId: "U1", displayName: "Lan" },
      openedAt: new Date("2026-12-01T00:00:00Z"),
    });
    c.receiveCustomerMessage({
      id: "m1",
      text: "Xin chào",
      sentAt: new Date("2026-12-01T00:00:00Z"),
    });
    await repo.save(c);
    expect((await repo.findById("conv1"))?.messages).toHaveLength(1);
    expect((await repo.findByChannelCustomer("zalo", "U1"))?.id).toBe("conv1");
    expect(await repo.findByChannelCustomer("messenger", "U1")).toBeNull();
    expect(await repo.findById("nope")).toBeNull();
    expect((await repo.list()).map((x) => x.id)).toEqual(["conv1"]);
  });
});

describe("Redis token and OAuth state stores", () => {
  it("round-trips Zalo tokens", async () => {
    const s = new RedisZaloTokenStore(new FakeRedis());
    expect(await s.get()).toBeNull();
    await s.set({ accessToken: "A", refreshToken: "R", expiresAt: 1 });
    expect(await s.get()).toEqual({ accessToken: "A", refreshToken: "R", expiresAt: 1 });
  });

  it("keeps OAuth state single-use", async () => {
    const s = new RedisOAuthStateStore(new FakeRedis());
    await s.put("st", "ver");
    expect(await s.take("st")).toBe("ver");
    expect(await s.take("st")).toBeNull();
  });
});

describe("Inbox version (cheap change detection for realtime refresh)", () => {
  it("Redis version starts at 0 and increases on bump", async () => {
    const v = new RedisInboxVersion(new FakeRedis());
    expect(await v.get()).toBe("0");
    await v.bump();
    await v.bump();
    expect(await v.get()).toBe("2");
  });

  it("in-memory version behaves the same", async () => {
    const v = new InMemoryInboxVersion();
    const before = await v.get();
    await v.bump();
    expect(await v.get()).not.toBe(before);
  });
});
