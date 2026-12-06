import {
  type ConversationRepository,
  computeDailyStats,
  type DailyReport,
  type Job,
  type JobQueue,
  type LeadQuery,
  type NewJob,
  type ReportQuery,
  type ReportRange,
  type ReportStore,
  toLead,
} from "@inbox/core";

type Status = "pending" | "running" | "done" | "dead";

/** Job queue in process memory: fine for local dev and one long-running server, lost on restart. */
export class InMemoryJobQueue implements JobQueue {
  private readonly jobs: (Job & { dedupeKey: string; status: Status })[] = [];
  private seq = 0;

  async enqueue(job: NewJob) {
    if (this.jobs.some((j) => j.dedupeKey === job.dedupeKey)) return false;
    this.seq += 1;
    this.jobs.push({ ...job, id: `job-${this.seq}`, attempts: 0, status: "pending" });
    return true;
  }

  async claimDue(now: Date, limit: number) {
    const due = this.jobs
      .filter((j) => j.status === "pending" && j.runAt.getTime() <= now.getTime())
      .sort((a, b) => a.runAt.getTime() - b.runAt.getTime())
      .slice(0, limit);
    return due.map((j) => {
      j.status = "running";
      j.attempts += 1;
      return {
        id: j.id,
        type: j.type,
        payload: { ...j.payload },
        runAt: j.runAt,
        attempts: j.attempts,
      };
    });
  }

  async complete(id: string) {
    const j = this.jobs.find((x) => x.id === id);
    if (j) j.status = "done";
  }

  async fail(id: string, _error: string, retryAt: Date | null) {
    const j = this.jobs.find((x) => x.id === id);
    if (!j) return;
    if (retryAt) {
      j.status = "pending";
      j.runAt = retryAt;
    } else j.status = "dead";
  }

  async counts(): Promise<Record<Status, number>> {
    const counts = { pending: 0, running: 0, done: 0, dead: 0 };
    for (const j of this.jobs) counts[j.status] += 1;
    return counts;
  }
}

/** Daily numbers computed from the repository (no SQL database configured). */
export class ConversationReportQuery implements ReportQuery {
  constructor(private readonly repo: ConversationRepository) {}
  async dailyStats(range: ReportRange) {
    return computeDailyStats(await this.repo.list(), range);
  }
}

export class ConversationLeadQuery implements LeadQuery {
  constructor(private readonly repo: ConversationRepository) {}
  async list(limit: number) {
    return (await this.repo.list())
      .map(toLead)
      .sort((a, b) => b.lastMessageAt.localeCompare(a.lastMessageAt))
      .slice(0, limit);
  }
}

export class InMemoryReportStore implements ReportStore {
  private reports: DailyReport[] = [];
  async save(report: DailyReport) {
    this.reports = [report, ...this.reports.filter((r) => r.day !== report.day)].sort((a, b) =>
      b.day.localeCompare(a.day),
    );
  }
  async list(limit: number) {
    return this.reports.slice(0, limit);
  }
}
