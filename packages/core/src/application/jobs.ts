import type { Clock, JobHandler, JobQueue, JobType } from "./ports";

export interface RunDueJobsOptions {
  /** Runs per job before it is marked dead. */
  maxAttempts?: number;
  /** First retry delay; doubles on each attempt. */
  backoffMs?: number;
  batchSize?: number;
}

export interface JobRunSummary {
  done: number;
  retried: number;
  dead: number;
  results: { id: string; type: JobType; outcome: string }[];
}

/** Use case (worker): run every due job once, retrying failures with exponential backoff. */
export class RunDueJobs {
  private readonly maxAttempts: number;
  private readonly backoffMs: number;
  private readonly batchSize: number;

  constructor(
    private readonly queue: JobQueue,
    private readonly handlers: Partial<Record<JobType, JobHandler>>,
    private readonly clock: Clock,
    options: RunDueJobsOptions = {},
  ) {
    this.maxAttempts = options.maxAttempts ?? 3;
    this.backoffMs = options.backoffMs ?? 60_000;
    this.batchSize = options.batchSize ?? 20;
  }

  async execute(): Promise<JobRunSummary> {
    const summary: JobRunSummary = { done: 0, retried: 0, dead: 0, results: [] };
    const jobs = await this.queue.claimDue(this.clock.now(), this.batchSize);
    for (const job of jobs) {
      const handler = this.handlers[job.type];
      if (!handler) {
        await this.queue.fail(job.id, `no handler for ${job.type}`, null);
        summary.dead += 1;
        summary.results.push({ id: job.id, type: job.type, outcome: "dead:no_handler" });
        continue;
      }
      try {
        const outcome = await handler.handle(job);
        await this.queue.complete(job.id, outcome);
        summary.done += 1;
        summary.results.push({ id: job.id, type: job.type, outcome });
      } catch (err) {
        const error = (err instanceof Error ? err.message : String(err)).slice(0, 500);
        const retry = job.attempts < this.maxAttempts;
        const retryAt = retry
          ? new Date(this.clock.now().getTime() + this.backoffMs * 2 ** (job.attempts - 1))
          : null;
        await this.queue.fail(job.id, error, retryAt);
        if (retry) summary.retried += 1;
        else summary.dead += 1;
        summary.results.push({
          id: job.id,
          type: job.type,
          outcome: `${retry ? "retry" : "dead"}:${error}`,
        });
      }
    }
    return summary;
  }
}
