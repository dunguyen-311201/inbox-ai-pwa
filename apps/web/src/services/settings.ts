import { DEFAULT_CLAUDE_MODEL } from "@inbox/adapters";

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

export const DEFAULT_BUSINESS_CONTEXT =
  "Shop thời trang nữ online. Giao hàng toàn quốc 2–4 ngày, phí ship 30k, miễn phí đơn từ 500k. Đổi trả trong 7 ngày nếu lỗi do shop. Thanh toán COD, chuyển khoản, MoMo.";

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
    return raw ? { ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<Settings>) } : null;
  } catch {
    return null;
  }
}

export function saveSettings(s: Settings) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* private mode: settings live for this session only */
  }
}

/** Detect whether a backend with a server-side Claude key is reachable. */
export async function detectServer(baseUrl: string, fetchImpl: typeof fetch = fetch) {
  try {
    const res = await fetchImpl(`${baseUrl.replace(/\/$/, "")}/api/health`, {
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) return null;
    const body = (await res.json()) as { ok?: boolean; ai?: boolean; model?: string };
    return body.ok ? { ai: Boolean(body.ai), model: body.model ?? "" } : null;
  } catch {
    return null;
  }
}
