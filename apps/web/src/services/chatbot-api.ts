import {
  type AutoReplySettings,
  type FaqEntryProps,
  HANDOFF_LABELS,
  type HandoffReason,
} from "@inbox/core";

export type FaqItem = FaqEntryProps & { needsOwnerInput?: boolean };

export interface TryResult {
  handoff: { handoff: true; reason: HandoffReason } | { handoff: false };
  match: {
    entryId: string;
    confidence: number;
    source: string;
    question: string;
    answer: string;
    needsOwnerInput: boolean;
    wouldAutoReply: boolean;
    followUps: { id: string; label: string }[];
  } | null;
}

export interface AutoReplyLogItem {
  at?: string;
  channel?: string;
  customer?: string;
  action: "replied" | "handoff" | "clarified" | "skipped" | "error";
  reason?: string;
  error?: string;
}

const SKIP_LABELS: Record<string, string> = {
  disabled: "Không trả lời: tự trả lời đang tắt",
  no_message: "Không trả lời: không có tin của khách",
  already_answered: "Không trả lời: tin này đã được trả lời",
  human_handling: "Không trả lời: nhân viên đang xử lý hội thoại này",
  outside_window: "Không trả lời: quá thời hạn trả lời của kênh",
  no_match: "Không trả lời: không tìm thấy câu FAQ phù hợp",
  low_confidence: "Chưa gửi: bot chưa đủ chắc, đã gợi ý sẵn cho nhân viên",
  needs_owner_input: "Chưa gửi: câu trả lời FAQ cần chủ shop điền",
  sticker: "Không trả lời: khách gửi sticker",
};

/** One line, in Vietnamese, explaining what the bot did with an incoming message. */
export function describeAutoReply(item: Pick<AutoReplyLogItem, "action" | "reason" | "error">) {
  switch (item.action) {
    case "replied":
      return "Bot đã tự trả lời";
    case "clarified":
      return "Bot đã hỏi lại khách để hiểu rõ";
    case "handoff":
      return `Chuyển nhân viên${item.reason ? ` (${HANDOFF_LABELS[item.reason as HandoffReason] ?? item.reason})` : ""}`;
    case "error":
      if (item.reason === "profile_lookup") {
        return `Không lấy được tên khách từ Facebook: ${item.error ?? "không rõ"}`;
      }
      if (item.reason === "invalid_signature") {
        return "Chữ ký webhook sai, tin bị từ chối: kiểm tra MESSENGER_APP_SECRET trên Vercel rồi Redeploy";
      }
      return `Lỗi khi tự trả lời: ${item.error ?? "không rõ"}`;
    default:
      if (item.reason === "send_failed") return `Gửi lỗi: ${item.error ?? "không rõ"}`;
      return SKIP_LABELS[item.reason ?? ""] ?? `Không trả lời (${item.reason ?? "không rõ"})`;
  }
}

export interface ChatbotStats {
  /** Newest first: what the bot did with each recent incoming message. */
  recent?: AutoReplyLogItem[];
  conversations: number;
  botReplies: number;
  handoffs: number;
  topFaqs: { faqId: string; count: number }[];
}

export interface StartersView {
  /** Whether the Messenger page is connected (so starters can be published). */
  messenger: boolean;
  starters: { id: string; question: string; needsOwnerInput: boolean }[];
}

const ERRORS: Record<string, string> = {
  messenger_not_connected:
    "Chưa kết nối Messenger (thiếu MESSENGER_PAGE_ACCESS_TOKEN trên server).",
  unauthorized: "Sai mã quản trị (ADMIN_TOKEN).",
  rate_limited: "Thử lại sau ít phút.",
};

/** Client for the FAQ chatbot admin endpoints of the API. */
export class ChatbotApi {
  constructor(
    private readonly baseUrl: string,
    private readonly fetchImpl: typeof fetch = (...a) => fetch(...a),
    private readonly adminToken: () => string = () => "",
  ) {}

  private async call<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
    const token = this.adminToken();
    const res = await this.fetchImpl(`${this.baseUrl.replace(/\/$/, "")}/api${path}`, {
      method: init.method ?? "GET",
      headers: {
        ...(init.body !== undefined ? { "content-type": "application/json" } : {}),
        ...(token ? { "x-admin-token": token } : {}),
      },
      ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
    });
    const json = (await res.json().catch(() => ({}))) as T & { error?: string; message?: string };
    if (!res.ok) {
      throw new Error(
        json.message || ERRORS[json.error ?? ""] || `API ${res.status}: ${json.error ?? ""}`,
      );
    }
    return json;
  }

  faq() {
    return this.call<{ version: string; entries: FaqItem[] }>("/faq");
  }
  saveFaq(entries: FaqEntryProps[]) {
    return this.call<{ version: string }>("/faq", { method: "PUT", body: { entries } });
  }
  settings() {
    return this.call<AutoReplySettings>("/chatbot/settings");
  }
  saveSettings(s: AutoReplySettings) {
    return this.call<AutoReplySettings>("/chatbot/settings", { method: "PUT", body: s });
  }
  stats() {
    return this.call<ChatbotStats>("/chatbot/stats");
  }
  starters() {
    return this.call<StartersView>("/chatbot/starters");
  }
  publishStarters() {
    return this.call<{ published: number }>("/chatbot/starters/publish", {
      method: "POST",
      body: {},
    });
  }
  tryQuestion(text: string) {
    return this.call<TryResult>("/faq/match", { method: "POST", body: { text } });
  }
}
