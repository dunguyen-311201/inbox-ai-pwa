import { AURA_CLINIC_CONTEXT, DEFAULT_CLAUDE_MODEL } from "@inbox/adapters";

export type AiMode = "demo" | "server" | "claude-direct";

export interface Settings {
  mode: AiMode;
  /** Only used in "claude-direct" mode. Stored on this device only. */
  apiKey: string;
  model: string;
  /** Base URL of apps/api. Empty = same origin. */
  apiBaseUrl: string;
  businessContext: string;
}

export const DEFAULT_BUSINESS_CONTEXT = AURA_CLINIC_CONTEXT;

/** Earlier built-in samples: replaced by the current default when found in saved settings. */
export const LEGACY_BUSINESS_CONTEXTS = [
  "Shop thời trang nữ online. Giao hàng toàn quốc 2–4 ngày, phí ship 30k, miễn phí đơn từ 500k. Đổi trả trong 7 ngày nếu lỗi do shop. Thanh toán COD, chuyển khoản, MoMo.",
  'Aura Clinic, phòng khám da liễu – thẩm mỹ tại [ĐỊA CHỈ], Quận 7, TP.HCM. Mở cửa [GIỜ MỞ CỬA]. Dịch vụ: trị mụn, trị nám/tàn nhang, triệt lông, [DỊCH VỤ KHÁC]. Liệu trình do bác sĩ chỉ định sau buổi soi da [MIỄN PHÍ / GIÁ]. Không chẩn đoán, không hứa hẹn kết quả qua tin nhắn; câu hỏi về triệu chứng, thuốc, biến chứng thì mời khách gặp bác sĩ. Thanh toán: [TIỀN MẶT, CHUYỂN KHOẢN, THẺ, TRẢ GÓP]. Xưng "Aura Clinic", gọi khách là "bạn", lịch sự, có "dạ/ạ".',
];

export const DEFAULT_SETTINGS: Settings = {
  mode: "demo",
  apiKey: "",
  model: DEFAULT_CLAUDE_MODEL,
  apiBaseUrl: "",
  businessContext: DEFAULT_BUSINESS_CONTEXT,
};

const KEY = "inbox-ai:settings";

export function loadSettings(): Settings | null {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? withDefaults(JSON.parse(raw) as Partial<Settings>) : null;
  } catch {
    return null;
  }
}

export function withDefaults(saved: Partial<Settings>): Settings {
  const s = { ...DEFAULT_SETTINGS, ...saved };
  const ctx = s.businessContext.trim();
  return LEGACY_BUSINESS_CONTEXTS.includes(ctx)
    ? { ...s, businessContext: DEFAULT_BUSINESS_CONTEXT }
    : s;
}

export function saveSettings(s: Settings) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* private mode: settings live for this session only */
  }
}

/** Detect a backend: whether it has an AI key and a persistent inbox (channel webhooks). */
export async function detectServer(baseUrl: string, fetchImpl: typeof fetch = fetch) {
  try {
    const res = await fetchImpl(`${baseUrl.replace(/\/$/, "")}/api/health`, {
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) return null;
    const body = (await res.json()) as {
      ok?: boolean;
      ai?: boolean;
      model?: string;
      inbox?: string;
    };
    if (!body.ok) return null;
    const inbox: "redis" | "memory" = body.inbox === "redis" ? "redis" : "memory";
    return { ai: Boolean(body.ai), model: body.model ?? "", inbox };
  } catch {
    return null;
  }
}
