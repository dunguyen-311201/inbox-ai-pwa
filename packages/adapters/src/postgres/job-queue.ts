import type { Job, JobQueue, JobType, NewJob } from "@inbox/core";
import type { SqlClient } from "./sql";

interface JobRow {
  id: string;
  type: JobType;
  payload: Record<string, string>;
  run_at: Date;
  attempts: number;
}

export type JobCounts = Record<"pending" | "running" | "done" | "dead", number>;

/**
 * Job queue on a Postgres table. `FOR UPDATE SKIP LOCKED` lets several workers (cron ticks,
 * Railway worker) poll at once without running a job twice; a claimed job carries a lock
 * deadline so that a crashed worker's job is picked up again.
 */
export class PostgresJobQueue implements JobQueue {
  private readonly lockSeconds: number;

  constructor(
    private readonly db: SqlClient,
    options: { lockSeconds?: number } = {},
  ) {
    this.lockSeconds = options.lockSeconds ?? 300;
  }

  async enqueue(job: NewJob) {
    const rows = await this.db.query(
      `insert into jobs (type, payload, run_at, dedupe_key) values ($1, $2::jsonb, $3, $4)
       on conflict (dedupe_key) do nothing returning id`,
      [job.type, JSON.stringify(job.payload), job.runAt.toISOString(), job.dedupeKey],
    );
    return rows.length > 0;
  }

  async claimDue(now: Date, limit: number): Promise<Job[]> {
    const rows = await this.db.query<JobRow>(
      `with due as (
         select id from jobs
         where (status = 'pending' and run_at <= $1)
            or (status = 'running' and locked_until <= $1)
         order by run_at, created_at
         limit $2
         for update skip locked
       )
       update jobs j set
         status = 'running',
         attempts = j.attempts + 1,
         locked_until = $1::timestamptz + make_interval(secs => $3),
         updated_at = now()
       from due where j.id = due.id
       returning j.id, j.type, j.payload, j.run_at, j.attempts`,
      [now.toISOString(), limit, this.lockSeconds],
    );
    return rows
      .sort((a, b) => a.run_at.getTime() - b.run_at.getTime())
      .map((r) => ({
        id: r.id,
        type: r.type,
        payload: r.payload,
        runAt: r.run_at,
        attempts: r.attempts,
      }));
  }

  async complete(id: string, result: string) {
    await this.db.query(
      `update jobs set status = 'done', result = $2, locked_until = null, updated_at = now()
       where id = $1`,
      [id, result],
    );
  }

  async fail(id: string, error: string, retryAt: Date | null) {
    await this.db.query(
      `update jobs set
         status = case when $3::timestamptz is null then 'dead' else 'pending' end,
         run_at = coalesce($3::timestamptz, run_at),
         last_error = $2, locked_until = null, updated_at = now()
       where id = $1`,
      [id, error, retryAt?.toISOString() ?? null],
    );
  }

  async counts(): Promise<JobCounts> {
    const rows = await this.db.query<{ status: keyof JobCounts; n: number }>(
      "select status, count(*)::int as n from jobs group by status",
    );
    const counts: JobCounts = { pending: 0, running: 0, done: 0, dead: 0 };
    for (const r of rows) counts[r.status] = r.n;
    return counts;
  }
}
