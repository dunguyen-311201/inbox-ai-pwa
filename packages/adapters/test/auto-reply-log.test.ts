import { describe, expect, it } from "vitest";
import { InMemoryAutoReplyLog, RedisAutoReplyLog } from "../src";
import { FakeRedis } from "./fake-redis";

const entry = (n: number) => ({
  at: new Date(n * 1000).toISOString(),
  channel: "messenger" as const,
  customer: `Khách ${n}`,
  action: "skipped" as const,
  reason: "disabled",
});

describe.each([
  ["Redis", () => new RedisAutoReplyLog(new FakeRedis(), 3)],
  ["in-memory", () => new InMemoryAutoReplyLog(3)],
])("%s auto-reply log", (_name, make) => {
  it("returns the newest entries first and keeps only the last N", async () => {
    const log = make();
    expect(await log.recent()).toEqual([]);
    for (const n of [1, 2, 3, 4]) await log.record(entry(n));
    expect((await log.recent()).map((e) => e.customer)).toEqual(["Khách 4", "Khách 3", "Khách 2"]);
  });
});
