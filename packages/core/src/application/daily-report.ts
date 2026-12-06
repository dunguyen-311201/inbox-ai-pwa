import { type DailyReport, previousReportDay, reportRange } from "../domain/report";
import type { Clock, Job, JobHandler, JobQueue, ReportQuery, ReportStore } from "./ports";

/** Use case (cron): queue yesterday's report; safe to call every minute. */
export class ScheduleDailyReport {
  constructor(
    private readonly queue: JobQueue,
    private readonly clock: Clock,
  ) {}

  async execute(): Promise<{ day: string; enqueued: boolean }> {
    const now = this.clock.now();
    const day = previousReportDay(now);
    const enqueued = await this.queue.enqueue({
      type: "daily_report",
      payload: { day },
      runAt: now,
      dedupeKey: `daily_report:${day}`,
    });
    return { day, enqueued };
  }
}

/** Use case (job): compute one day's chatbot and staff numbers and keep them. */
export class GenerateDailyReport implements JobHandler {
  constructor(
    private readonly query: ReportQuery,
    private readonly store: ReportStore,
    private readonly clock: Clock,
  ) {}

  async execute(input: { day: string }): Promise<DailyReport> {
    const range = reportRange(input.day);
    const stats = await this.query.dailyStats(range);
    const report: DailyReport = {
      day: range.day,
      generatedAt: this.clock.now().toISOString(),
      ...stats,
    };
    await this.store.save(report);
    return report;
  }

  async handle(job: Job): Promise<string> {
    const { day } = await this.execute({ day: job.payload.day ?? "" });
    return `generated:${day}`;
  }
}
