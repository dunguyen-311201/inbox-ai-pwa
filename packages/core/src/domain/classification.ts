import { DomainError } from "./errors";

export const CATEGORIES = [
  "order",
  "product_question",
  "shipping",
  "payment",
  "complaint",
  "feedback",
  "greeting",
  "spam",
  "other",
] as const;
export type Category = (typeof CATEGORIES)[number];

export const CATEGORY_LABELS: Record<Category, string> = {
  order: "Đặt hàng",
  product_question: "Hỏi sản phẩm",
  shipping: "Vận chuyển",
  payment: "Thanh toán",
  complaint: "Khiếu nại",
  feedback: "Góp ý / Khen",
  greeting: "Chào hỏi",
  spam: "Spam",
  other: "Khác",
};

export const PRIORITIES = ["high", "medium", "low"] as const;
export type Priority = (typeof PRIORITIES)[number];

export const SENTIMENTS = ["positive", "neutral", "negative"] as const;
export type Sentiment = (typeof SENTIMENTS)[number];

export type ClassificationSource = "ai" | "rules";

export interface ClassificationProps {
  category: Category;
  priority: Priority;
  sentiment: Sentiment;
  confidence: number;
  source: ClassificationSource;
  reason?: string;
}

/** Value object: the result of classifying a customer message. Immutable. */
export class Classification {
  private constructor(private readonly props: Readonly<ClassificationProps>) {}

  static create(props: ClassificationProps): Classification {
    if (!CATEGORIES.includes(props.category)) {
      throw new DomainError(`Unknown category: ${String(props.category)}`);
    }
    if (!PRIORITIES.includes(props.priority)) {
      throw new DomainError(`Unknown priority: ${String(props.priority)}`);
    }
    if (!SENTIMENTS.includes(props.sentiment)) {
      throw new DomainError(`Unknown sentiment: ${String(props.sentiment)}`);
    }
    if (!(props.confidence >= 0 && props.confidence <= 1)) {
      throw new DomainError(`Confidence must be within [0,1], got ${props.confidence}`);
    }
    return new Classification(Object.freeze({ ...props }));
  }

  get category() {
    return this.props.category;
  }
  get priority() {
    return this.props.priority;
  }
  get sentiment() {
    return this.props.sentiment;
  }
  get confidence() {
    return this.props.confidence;
  }
  get source() {
    return this.props.source;
  }
  get reason() {
    return this.props.reason;
  }

  /** Business rule: what needs attention first in the inbox. */
  isUrgent(): boolean {
    if (this.props.category === "spam") return false;
    if (this.props.priority === "high") return true;
    return this.props.category === "complaint" && this.props.sentiment === "negative";
  }

  toJSON(): ClassificationProps {
    return { ...this.props };
  }
}
