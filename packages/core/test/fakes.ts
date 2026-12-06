import type {
  ChannelGateway,
  Clock,
  ConversationRepository,
  IdGenerator,
  Job,
  JobQueue,
  MessageClassifier,
  NewJob,
  ReplySuggester,
} from "../src/application/ports";
import { Classification } from "../src/domain/classification";
import type { Conversation } from "../src/domain/conversation";
import { ReplySuggestion } from "../src/domain/reply-suggestion";

export class InMemoryRepo implements ConversationRepository {
  readonly items = new Map<string, Conversation>();
  async findById(id: string) {
    return this.items.get(id) ?? null;
  }
  async findByChannelCustomer(channel: string, externalId: string) {
    for (const c of this.items.values()) {
      if (c.channel === channel && c.customer.externalId === externalId) return c;
    }
    return null;
  }
  async save(c: Conversation) {
    this.items.set(c.id, c);
  }
  async list() {
    return [...this.items.values()];
  }
}

export class FixedClock implements Clock {
  constructor(public current = new Date("2026-12-01T09:00:00Z")) {}
  now() {
    return this.current;
  }
}

export class SeqIds implements IdGenerator {
  private n = 0;
  next(prefix = "id") {
    this.n += 1;
    return `${prefix}-${this.n}`;
  }
}

export class StubClassifier implements MessageClassifier {
  calls: string[] = [];
  constructor(
    private readonly result = Classification.create({
      category: "order",
      priority: "high",
      sentiment: "positive",
      confidence: 0.9,
      source: "ai",
    }),
  ) {}
  async classify(input: { text: string }) {
    this.calls.push(input.text);
    return this.result;
  }
}

export class FailingClassifier implements MessageClassifier {
  async classify(): Promise<Classification> {
    throw new Error("AI down");
  }
}

export class StubSuggester implements ReplySuggester {
  lastHistoryLength = 0;
  async suggest(input: { history: readonly unknown[] }) {
    this.lastHistoryLength = input.history.length;
    return [
      ReplySuggestion.create({ text: "Dạ shop cảm ơn bạn ạ", tone: "friendly" }),
      ReplySuggestion.create({ text: "Cảm ơn quý khách.", tone: "formal" }),
    ];
  }
}

export class RecordingGateway implements ChannelGateway {
  sent: { channel: string; to: string; text: string }[] = [];
  async send(input: { channel: string; recipientExternalId: string; text: string }) {
    this.sent.push({ channel: input.channel, to: input.recipientExternalId, text: input.text });
    return { externalMessageId: `ext-${this.sent.length}` };
  }
}


/** Test double of the durable job queue (Postgres in production). */
export class FakeJobQueue implements JobQueue {
  jobs: (Job & {
    dedupeKey: string;
    status: "pending" | "running" | "done" | "dead";
    result?: string;
    error?: string;
  })[] = [];
  async enqueue(job: NewJob) {
    if (this.jobs.some((j) => j.dedupeKey === job.dedupeKey)) return false;
    this.jobs.push({ ...job, id: `job-${this.jobs.length + 1}`, attempts: 0, status: "pending" });
    return true;
  }
  async claimDue(now: Date, limit: number) {
    const due = this.jobs
      .filter((j) => j.status === "pending" && j.runAt.getTime() <= now.getTime())
      .slice(0, limit);
    for (const j of due) {
      j.status = "running";
      j.attempts += 1;
    }
    return due.map(({ id, type, payload, runAt, attempts }) => ({
      id,
      type,
      payload,
      runAt,
      attempts,
    }));
  }
  async complete(id: string, result: string) {
    const j = this.jobs.find((x) => x.id === id);
    if (j) Object.assign(j, { status: "done", result });
  }
  async fail(id: string, error: string, retryAt: Date | null) {
    const j = this.jobs.find((x) => x.id === id);
    if (!j) return;
    j.error = error;
    if (retryAt) Object.assign(j, { status: "pending", runAt: retryAt });
    else j.status = "dead";
  }
}
