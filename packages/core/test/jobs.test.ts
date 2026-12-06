import { describe, expect, it } from "vitest";
import { RunDueJobs } from "../src/application/jobs";
import type { Job, JobHandler } from "../src/application/ports";
import { FakeJobQueue, FixedClock } from "./fakes";

const NOW = new Date("2026-12-05T02:00:00Z");

class Handler implements JobHandler {
  seen: Job[] = [];
  constructor(private readonly outcome: () => string) {}
  async handle(job: Job) {
    this.seen.push(job);
    return this.outcome();
  }
}

describe("RunDueJobs (worker)", () => {
  it("runs due jobs only and records each result", async () => {
    const queue = new FakeJobQueue();
    await queue.enqueue({ type: "follow_up", payload: { a: "1" }, runAt: NOW, dedupeKey: "a" });
    await queue.enqueue({
      type: "follow_up",
      payload: { a: "2" },
      runAt: new Date(NOW.getTime() + 60_000),
      dedupeKey: "b",
    });
    const handler = new Handler(() => "sent");
    const run = new RunDueJobs(queue, { follow_up: handler }, new FixedClock(NOW));
    expect(await run.execute()).toMatchObject({ done: 1, retried: 0, dead: 0 });
    expect(handler.seen.map((j) => j.payload.a)).toEqual(["1"]);
    expect(queue.jobs[0]).toMatchObject({ status: "done", result: "sent" });
    expect(queue.jobs[1]?.status).toBe("pending");
  });

  it("retries a failing job with exponential backoff, then gives up", async () => {
    const queue = new FakeJobQueue();
    await queue.enqueue({ type: "daily_report", payload: {}, runAt: NOW, dedupeKey: "r" });
    const clock = new FixedClock(NOW);
    const run = new RunDueJobs(
      queue,
      {
        daily_report: new Handler(() => {
          throw new Error("db down");
        }),
      },
      clock,
      { maxAttempts: 3, backoffMs: 60_000 },
    );
    expect(await run.execute()).toMatchObject({ retried: 1 });
    expect(queue.jobs[0]).toMatchObject({ status: "pending", error: "db down" });
    expect(queue.jobs[0]?.runAt).toEqual(new Date(NOW.getTime() + 60_000));

    clock.current = new Date(NOW.getTime() + 60_000);
    await run.execute();
    expect(queue.jobs[0]?.runAt).toEqual(new Date(clock.current.getTime() + 120_000));

    clock.current = new Date(NOW.getTime() + 10 * 60_000);
    expect(await run.execute()).toMatchObject({ dead: 1 });
    expect(queue.jobs[0]?.status).toBe("dead");
  });

  it("marks jobs without a handler as dead instead of looping forever", async () => {
    const queue = new FakeJobQueue();
    await queue.enqueue({ type: "follow_up", payload: {}, runAt: NOW, dedupeKey: "x" });
    const run = new RunDueJobs(queue, {}, new FixedClock(NOW));
    expect(await run.execute()).toMatchObject({ dead: 1 });
  });
});
