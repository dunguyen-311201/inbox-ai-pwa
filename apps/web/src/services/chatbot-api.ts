import type {
  AutoReplySettings,
  DailyReport,
  FaqEntryProps,
  HandoffReason,
  Lead,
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

export interface ChatbotStats {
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
  /** Daily chatbot/staff reports built by the cron job, newest first. */
  async dailyReports(limit = 7) {
    return (await this.call<{ reports: DailyReport[] }>(`/reports/daily?limit=${limit}`)).reports;
  }
  async leads(limit = 100) {
    return (await this.call<{ leads: Lead[] }>(`/leads?limit=${limit}`)).leads;
  }
  tryQuestion(text: string) {
    return this.call<TryResult>("/faq/match", { method: "POST", body: { text } });
  }
}
