import type { Channel } from "./channel";
import { DomainError } from "./errors";

export const FAQ_TOPICS = [
  "booking",
  "pricing",
  "services",
  "aftercare",
  "promotion",
  "location",
  "payment",
  "policy",
] as const;
export type FaqTopic = (typeof FAQ_TOPICS)[number];

export const FAQ_TOPIC_LABELS: Record<FaqTopic, string> = {
  booking: "Đặt lịch",
  pricing: "Giá",
  services: "Dịch vụ",
  aftercare: "Chăm sóc sau điều trị",
  promotion: "Ưu đãi",
  location: "Địa chỉ & giờ",
  payment: "Thanh toán",
  policy: "Chính sách",
};

export interface FaqEntryProps {
  id: string;
  topic: FaqTopic;
  /** The canonical question, shown to staff and as a follow-up suggestion. */
  question: string;
  /** Other ways customers ask the same thing (used for matching). */
  variants: string[];
  answer: string;
  /** Quick reply button title (Messenger allows at most 20 characters). */
  quickLabel: string;
  /** Ids of related questions the bot proactively offers after answering. */
  followUps: string[];
  /** Optional link button, e.g. "Xem bản đồ" → Google Maps (Messenger button title ≤ 20). */
  link?: FaqLink;
}

export interface FaqLink {
  title: string;
  url: string;
}

export const MAX_FAQ_ANSWER = 1000;
export const MAX_QUICK_LABEL = 20;
export const MAX_FOLLOW_UPS = 4;

/** `[[GIÁ]]`-style blanks the clinic owner still has to fill in. */
const PLACEHOLDER = /\[\[[^\]]+\]\]/;

/** Value object: one clinic-approved question/answer pair. */
export class FaqEntry {
  private constructor(private readonly props: FaqEntryProps) {}

  static create(input: FaqEntryProps): FaqEntry {
    const id = input.id.trim();
    const question = input.question.trim();
    const answer = input.answer.trim();
    const quickLabel = input.quickLabel.trim();
    if (!/^[a-z0-9-]{1,64}$/.test(id)) throw new DomainError(`Invalid FAQ id: ${input.id}`);
    if (!question) throw new DomainError(`FAQ ${id}: question must not be empty`);
    if (!answer) throw new DomainError(`FAQ ${id}: answer must not be empty`);
    if (answer.length > MAX_FAQ_ANSWER) {
      throw new DomainError(`FAQ ${id}: answer longer than ${MAX_FAQ_ANSWER} characters`);
    }
    if (!quickLabel || [...quickLabel].length > MAX_QUICK_LABEL) {
      throw new DomainError(`FAQ ${id}: quick label must be 1–${MAX_QUICK_LABEL} characters`);
    }
    if (input.followUps.includes(id)) throw new DomainError(`FAQ ${id}: cannot follow up itself`);
    if (input.followUps.length > MAX_FOLLOW_UPS) {
      throw new DomainError(`FAQ ${id}: at most ${MAX_FOLLOW_UPS} follow-up questions`);
    }
    const link = input.link ? FaqEntry.checkLink(id, input.link) : undefined;
    return new FaqEntry({
      ...(link ? { link } : {}),
      id,
      topic: input.topic,
      question,
      variants: input.variants.map((v) => v.trim()).filter(Boolean),
      answer,
      quickLabel,
      followUps: [...new Set(input.followUps)],
    });
  }

  private static checkLink(id: string, link: FaqLink): FaqLink {
    const title = link.title.trim();
    const url = link.url.trim();
    if (!title || [...title].length > MAX_QUICK_LABEL) {
      throw new DomainError(`FAQ ${id}: link title must be 1–${MAX_QUICK_LABEL} characters`);
    }
    if (!PLACEHOLDER.test(url) && !/^https:\/\/\S+$/.test(url)) {
      throw new DomainError(`FAQ ${id}: link must be an https:// URL`);
    }
    return { title, url };
  }

  get link(): FaqLink | undefined {
    return this.props.link;
  }

  get id() {
    return this.props.id;
  }
  get topic() {
    return this.props.topic;
  }
  get question() {
    return this.props.question;
  }
  get variants(): readonly string[] {
    return this.props.variants;
  }
  get answer() {
    return this.props.answer;
  }
  get quickLabel() {
    return this.props.quickLabel;
  }
  get followUps(): readonly string[] {
    return this.props.followUps;
  }

  /** True while the answer still contains `[[...]]` blanks: never send it automatically. */
  needsOwnerInput(): boolean {
    return PLACEHOLDER.test(this.props.answer) || PLACEHOLDER.test(this.props.link?.url ?? "");
  }

  toJSON(): FaqEntryProps {
    return {
      ...this.props,
      variants: [...this.props.variants],
      followUps: [...this.props.followUps],
      ...(this.props.link ? { link: { ...this.props.link } } : {}),
    };
  }
}

/** The clinic's approved knowledge: unique ids, follow-ups that point at existing entries. */
export class FaqKnowledgeBase {
  private readonly byId: Map<string, FaqEntry>;
  private constructor(readonly entries: readonly FaqEntry[]) {
    this.byId = new Map(entries.map((e) => [e.id, e]));
  }

  static create(entries: readonly FaqEntry[]): FaqKnowledgeBase {
    const ids = new Set<string>();
    for (const e of entries) {
      if (ids.has(e.id)) throw new DomainError(`Duplicate FAQ id: ${e.id}`);
      ids.add(e.id);
    }
    for (const e of entries) {
      const missing = e.followUps.find((f) => !ids.has(f));
      if (missing) throw new DomainError(`FAQ ${e.id}: unknown follow-up ${missing}`);
    }
    return new FaqKnowledgeBase(entries);
  }

  get(id: string): FaqEntry | undefined {
    return this.byId.get(id);
  }

  followUpsOf(id: string): FaqEntry[] {
    return (this.byId.get(id)?.followUps ?? [])
      .map((f) => this.byId.get(f))
      .filter((e): e is FaqEntry => Boolean(e));
  }

  /**
   * Questions offered before the customer types anything (Messenger ice breakers: max 4).
   * Order: what customers asked most (`popularIds`), then the greeting menu, then the rest.
   */
  starters(popularIds: readonly string[] = [], max = MAX_STARTERS): FaqEntry[] {
    const ids = [
      ...popularIds,
      ...(this.byId.get(MENU_FAQ_ID)?.followUps ?? []),
      ...this.entries.map((e) => e.id),
    ];
    const picked: FaqEntry[] = [];
    for (const id of new Set(ids)) {
      const e = this.byId.get(id);
      if (!e || e.id === MENU_FAQ_ID) continue;
      picked.push(e);
      if (picked.length >= max) break;
    }
    return picked;
  }
}

/** The FAQ entry that greets the customer and lists the main topics. */
export const MENU_FAQ_ID = "greeting";
/** Messenger allows 4 ice breakers. */
export const MAX_STARTERS = 4;

/** Why the bot stopped and asked for a person (see the clinic's handover rules). */
export const HANDOFF_REASONS = [
  "complication",
  "medical",
  "negotiation",
  "human_requested",
  "repeated_question",
  "unclear",
  "attachment",
] as const;
export type HandoffReason = (typeof HANDOFF_REASONS)[number];

export const HANDOFF_LABELS: Record<HandoffReason, string> = {
  complication: "Biến chứng / phàn nàn",
  medical: "Câu hỏi chuyên môn y khoa",
  negotiation: "Thương lượng giá / gói lớn",
  human_requested: "Khách muốn gặp nhân viên",
  repeated_question: "Khách hỏi lại cùng ý",
  unclear: "Bot chưa hiểu câu hỏi",
  attachment: "Khách gửi ảnh / tệp",
};

/** Hours after the customer's last message during which a page may reply (platform policy). */
export const REPLY_WINDOW_HOURS: Record<Channel, number> = {
  messenger: 24,
  zalo: 48,
  tiktok: 48,
};

/** Channels that can show follow-up questions and links as tappable buttons. */
export const QUICK_REPLY_CHANNELS: readonly Channel[] = ["messenger"];

export function isWithinReplyWindow(channel: Channel, lastCustomerAt: Date, now: Date): boolean {
  return now.getTime() - lastCustomerAt.getTime() <= REPLY_WINDOW_HOURS[channel] * 3_600_000;
}
