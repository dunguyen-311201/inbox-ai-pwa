import type { Customer, IncomingMessage, MessageAttachment } from "@inbox/core";
import { safeEqual, sha256, toBase64Url, toHex } from "./crypto";

/** Placeholder text for non-text user events so the agent still sees them in the inbox. */
const ATTACHMENT_TEXT: Record<string, string> = {
  user_send_image: "[Hình ảnh]",
  user_send_gif: "[GIF]",
  user_send_sticker: "[Sticker]",
  user_send_file: "[Tệp đính kèm]",
  user_send_audio: "[Tin nhắn thoại]",
  user_send_video: "[Video]",
  user_send_location: "[Vị trí]",
  user_send_link: "[Liên kết]",
  user_send_business_card: "[Danh thiếp]",
};

/**
 * Anti-corruption layer: Zalo Official Account webhook → IncomingMessage[].
 * Only user → OA events are mapped; OA echoes (oa_send_*) and follow/unfollow are ignored.
 * https://developers.zalo.me/docs/official-account/webhook
 */
export function parseZaloWebhook(body: unknown): IncomingMessage[] {
  const b = body as {
    event_name?: string;
    sender?: { id?: string };
    message?: {
      msg_id?: string;
      text?: string;
      attachments?: { type?: string; payload?: { url?: string; thumbnail?: string } }[];
    };
    timestamp?: string | number;
  } | null;
  const event = b?.event_name;
  if (!event || (event !== "user_send_text" && !(event in ATTACHMENT_TEXT))) return [];
  const id = b.sender?.id;
  const mid = b.message?.msg_id;
  const text = b.message?.text?.trim() || ATTACHMENT_TEXT[event];
  if (!id || !text || !mid) return [];
  const kind: Record<string, MessageAttachment["type"]> = {
    image: "image",
    gif: "image",
    sticker: "sticker",
    video: "video",
    audio: "audio",
    voice: "audio",
    file: "file",
  };
  const attachments = (b.message?.attachments ?? []).flatMap((a): MessageAttachment[] => {
    const url = a.payload?.url ?? a.payload?.thumbnail;
    const type = kind[a.type ?? ""];
    return url && type ? [{ type, url }] : [];
  });
  return [
    {
      channel: "zalo",
      externalMessageId: mid,
      customer: { externalId: id, displayName: `Khách Zalo ${id}` },
      text,
      sentAt: new Date(Number(b.timestamp ?? Date.now())),
      ...(attachments.length ? { attachments } : {}),
    },
  ];
}

// ---------------------------------------------------------------------------
// Webhook signature
// ---------------------------------------------------------------------------

/**
 * Zalo signs each webhook with header `X-ZEvent-Signature: mac=<hex>` where
 * mac = sha256(appId + rawBody + timestamp + OA secret key). Web Crypto keeps this browser/edge safe.
 */
export async function verifyZaloSignature(input: {
  appId: string;
  oaSecretKey: string;
  rawBody: string;
  timestamp: string;
  signature: string;
}): Promise<boolean> {
  const given = input.signature.trim().replace(/^mac=/i, "").toLowerCase();
  if (!given) return false;
  const expected = toHex(
    await sha256(`${input.appId}${input.rawBody}${input.timestamp}${input.oaSecretKey}`),
  );
  return safeEqual(given, expected);
}

/** PKCE (S256) pair for the OA permission flow. */
export async function createPkcePair() {
  const bytes = crypto.getRandomValues(new Uint8Array(48));
  const verifier = toBase64Url(bytes.buffer);
  return { verifier, challenge: toBase64Url(await sha256(verifier)) };
}

// ---------------------------------------------------------------------------
// OA access token (OAuth v4): ~25 h access token, single-use refresh token (~3 months)
// ---------------------------------------------------------------------------

export interface ZaloTokens {
  accessToken: string;
  refreshToken: string;
  /** Epoch ms. */
  expiresAt: number;
}

export interface ZaloTokenStore {
  get(): Promise<ZaloTokens | null>;
  set(tokens: ZaloTokens): Promise<void>;
}

export class InMemoryZaloTokenStore implements ZaloTokenStore {
  constructor(private tokens: ZaloTokens | null = null) {}
  async get() {
    return this.tokens;
  }
  async set(tokens: ZaloTokens) {
    this.tokens = tokens;
  }
}

/** What the gateway / profile client need: a token, and a way to force a refresh. */
export interface ZaloAccessTokenProvider {
  getAccessToken(): Promise<string>;
  refresh(): Promise<string>;
}

const TOKEN_URL = "https://oauth.zaloapp.com/v4/oa/access_token";
const REFRESH_MARGIN_MS = 5 * 60_000;

export class ZaloTokenManager implements ZaloAccessTokenProvider {
  private inflight: Promise<string> | null = null;
  private readonly fetchImpl: typeof fetch;
  private readonly now: () => number;

  constructor(
    private readonly opts: {
      appId: string;
      appSecret: string;
      store: ZaloTokenStore;
      /** Tokens from env (e.g. copied from API Explorer) used until the store has its own. */
      seed?: { accessToken?: string; refreshToken?: string };
      fetchImpl?: typeof fetch;
      now?: () => number;
    },
  ) {
    this.fetchImpl = opts.fetchImpl ?? ((...a) => fetch(...a));
    this.now = opts.now ?? Date.now;
  }

  private async current(): Promise<ZaloTokens | null> {
    const stored = await this.opts.store.get();
    if (stored) return stored;
    const s = this.opts.seed;
    if (!s?.accessToken && !s?.refreshToken) return null;
    // An env access token has unknown expiry: use it until Zalo rejects it (-216), then refresh.
    return {
      accessToken: s.accessToken ?? "",
      refreshToken: s.refreshToken ?? "",
      expiresAt: s.accessToken ? Number.MAX_SAFE_INTEGER : 0,
    };
  }

  async status(): Promise<"connected" | "needs_auth"> {
    const t = await this.current();
    return t && (t.accessToken || t.refreshToken) ? "connected" : "needs_auth";
  }

  async getAccessToken(): Promise<string> {
    const t = await this.current();
    if (!t || (!t.accessToken && !t.refreshToken)) {
      throw new Error("Zalo OA chưa kết nối: mở /api/zalo/connect để cấp quyền");
    }
    if (t.accessToken && t.expiresAt - this.now() > REFRESH_MARGIN_MS) return t.accessToken;
    return this.refresh();
  }

  /** Single-flight refresh; refresh tokens are single-use so never run two at once. */
  refresh(): Promise<string> {
    this.inflight ??= this.doRefresh().finally(() => {
      this.inflight = null;
    });
    return this.inflight;
  }

  private async doRefresh(): Promise<string> {
    const before = await this.current();
    if (!before?.refreshToken) {
      throw new Error("Zalo OA: thiếu refresh token, hãy kết nối lại qua /api/zalo/connect");
    }
    try {
      return await this.requestTokens({
        grant_type: "refresh_token",
        refresh_token: before.refreshToken,
      });
    } catch (err) {
      // Another instance may have rotated the token first: use its result if it is fresh.
      const after = await this.opts.store.get();
      if (after && after.refreshToken !== before.refreshToken && after.expiresAt > this.now()) {
        return after.accessToken;
      }
      throw err;
    }
  }

  async exchangeCode(code: string, codeVerifier: string): Promise<void> {
    await this.requestTokens({
      grant_type: "authorization_code",
      code,
      code_verifier: codeVerifier,
    });
  }

  private async requestTokens(params: Record<string, string>): Promise<string> {
    const res = await this.fetchImpl(TOKEN_URL, {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        secret_key: this.opts.appSecret,
      },
      body: new URLSearchParams({ app_id: this.opts.appId, ...params }).toString(),
    });
    const json = (await res.json().catch(() => ({}))) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: string | number;
      error?: number;
      error_name?: string;
      error_description?: string;
    };
    if (!json.access_token) {
      throw new Error(
        `Zalo OAuth failed: ${json.error_description ?? json.error_name ?? json.error ?? res.status}`,
      );
    }
    const tokens: ZaloTokens = {
      accessToken: json.access_token,
      refreshToken: json.refresh_token ?? "",
      expiresAt: this.now() + Number(json.expires_in ?? 90_000) * 1000,
    };
    await this.opts.store.set(tokens);
    return tokens.accessToken;
  }
}

// ---------------------------------------------------------------------------
// OAuth connect flow (PKCE + single-use state)
// ---------------------------------------------------------------------------

export interface OAuthStateStore {
  put(state: string, verifier: string): Promise<void>;
  /** Returns and deletes the verifier (single use). */
  take(state: string): Promise<string | null>;
}

export class InMemoryOAuthStateStore implements OAuthStateStore {
  private readonly m = new Map<string, string>();
  async put(state: string, verifier: string) {
    this.m.set(state, verifier);
  }
  async take(state: string) {
    const v = this.m.get(state) ?? null;
    this.m.delete(state);
    return v;
  }
}

export type ZaloOAuthResult =
  | { ok: true }
  | { ok: false; reason: "invalid_state" | "wrong_oa" | "already_connected" };

export class ZaloOAuth {
  constructor(
    private readonly opts: {
      appId: string;
      tokens: ZaloTokenManager;
      states: OAuthStateStore;
      /** ZALO_OA_ID: only this OA may be connected. Without it, only the first connection wins. */
      expectedOaId?: string;
    },
  ) {}

  async start(redirectUri: string): Promise<string> {
    const { verifier, challenge } = await createPkcePair();
    const state = toBase64Url(crypto.getRandomValues(new Uint8Array(24)).buffer);
    await this.opts.states.put(state, verifier);
    const url = new URL("https://oauth.zaloapp.com/v4/oa/permission");
    url.searchParams.set("app_id", this.opts.appId);
    url.searchParams.set("redirect_uri", redirectUri);
    url.searchParams.set("code_challenge", challenge);
    url.searchParams.set("state", state);
    return url.toString();
  }

  async complete(input: { code: string; state: string; oaId: string }): Promise<ZaloOAuthResult> {
    const verifier = input.state ? await this.opts.states.take(input.state) : null;
    if (!verifier) return { ok: false, reason: "invalid_state" };
    if (this.opts.expectedOaId) {
      if (input.oaId !== this.opts.expectedOaId) return { ok: false, reason: "wrong_oa" };
    } else if ((await this.opts.tokens.status()) === "connected") {
      return { ok: false, reason: "already_connected" };
    }
    await this.opts.tokens.exchangeCode(input.code, verifier);
    return { ok: true };
  }
}

// ---------------------------------------------------------------------------
// OpenAPI v3 clients
// ---------------------------------------------------------------------------

const INVALID_TOKEN = -216;

type TokenSource = string | ZaloAccessTokenProvider;

async function callWithToken(
  source: TokenSource,
  call: (token: string) => Promise<Response>,
): Promise<{ res: Response; json: { error?: number; message?: string; data?: unknown } }> {
  const provider = typeof source === "string" ? null : source;
  let token = provider ? await provider.getAccessToken() : (source as string);
  for (let attempt = 0; ; attempt++) {
    const res = await call(token);
    const json = (await res.json().catch(() => ({}))) as {
      error?: number;
      message?: string;
      data?: unknown;
    };
    if (json.error === INVALID_TOKEN && provider && attempt === 0) {
      token = await provider.refresh();
      continue;
    }
    return { res, json };
  }
}

/** Zalo OA "customer service" message API (v3). */
export class ZaloGateway {
  constructor(
    private readonly tokens: TokenSource,
    private readonly fetchImpl: typeof fetch = (...a) => fetch(...a),
  ) {}

  async send({ recipientExternalId, text }: { recipientExternalId: string; text: string }) {
    const { res, json } = await callWithToken(this.tokens, (token) =>
      this.fetchImpl("https://openapi.zalo.me/v3.0/oa/message/cs", {
        method: "POST",
        headers: { "content-type": "application/json", access_token: token },
        body: JSON.stringify({ recipient: { user_id: recipientExternalId }, message: { text } }),
      }),
    );
    if (!res.ok || (json.error && json.error !== 0)) {
      throw new Error(`Zalo send failed: ${json.message ?? res.status}`);
    }
    return { externalMessageId: (json.data as { message_id?: string })?.message_id ?? "" };
  }
}

/** Looks up a follower's display name/avatar so the inbox shows real names. */
export class ZaloProfileClient {
  constructor(
    private readonly tokens: TokenSource,
    private readonly fetchImpl: typeof fetch = (...a) => fetch(...a),
  ) {}

  async lookup(userId: string): Promise<Omit<Customer, "externalId"> | null> {
    try {
      const url = new URL("https://openapi.zalo.me/v3.0/oa/user/detail");
      url.searchParams.set("data", JSON.stringify({ user_id: userId }));
      const { json } = await callWithToken(this.tokens, (token) =>
        this.fetchImpl(url.toString(), { headers: { access_token: token } }),
      );
      const d = json.data as
        | { display_name?: string; avatar?: string; avatars?: Record<string, string> }
        | undefined;
      if (json.error || !d?.display_name) return null;
      const avatarUrl = d.avatars?.["240"] ?? d.avatar;
      return { displayName: d.display_name, ...(avatarUrl ? { avatarUrl } : {}) };
    } catch {
      return null;
    }
  }
}
