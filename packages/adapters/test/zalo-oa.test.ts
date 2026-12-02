import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import {
  createPkcePair,
  InMemoryOAuthStateStore,
  InMemoryZaloTokenStore,
  parseZaloWebhook,
  verifyZaloSignature,
  ZaloGateway,
  ZaloOAuth,
  ZaloProfileClient,
  ZaloTokenManager,
} from "../src";

const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });

describe("Zalo webhook mapper (non-text events)", () => {
  it("maps attachments to a readable placeholder and skips OA echoes", () => {
    const image = parseZaloWebhook({
      event_name: "user_send_image",
      sender: { id: "U1" },
      message: { msg_id: "i1", attachments: [{ type: "image", payload: { url: "x" } }] },
      timestamp: "1764579600000",
    });
    expect(image[0]).toMatchObject({ externalMessageId: "i1", text: "[Hình ảnh]" });
    const sticker = parseZaloWebhook({
      event_name: "user_send_sticker",
      sender: { id: "U1" },
      message: { msg_id: "s1" },
      timestamp: "1764579600000",
    });
    expect(sticker[0]?.text).toBe("[Sticker]");
    expect(
      parseZaloWebhook({
        event_name: "oa_send_text",
        sender: { id: "OA" },
        recipient: { id: "U1" },
        message: { msg_id: "o1", text: "hi" },
      }),
    ).toEqual([]);
  });
});

describe("verifyZaloSignature", () => {
  const appId = "APP";
  const secret = "OA_SECRET";
  const raw = JSON.stringify({ event_name: "user_send_text", timestamp: "1764579600000" });
  const mac = createHash("sha256").update(`${appId}${raw}1764579600000${secret}`).digest("hex");

  it("accepts sha256(appId + body + timestamp + OA secret key), with or without mac= prefix", async () => {
    const base = { appId, oaSecretKey: secret, rawBody: raw, timestamp: "1764579600000" };
    expect(await verifyZaloSignature({ ...base, signature: `mac=${mac}` })).toBe(true);
    expect(await verifyZaloSignature({ ...base, signature: mac })).toBe(true);
  });

  it("rejects a wrong or missing signature", async () => {
    const base = { appId, oaSecretKey: secret, rawBody: raw, timestamp: "1764579600000" };
    expect(await verifyZaloSignature({ ...base, signature: "mac=deadbeef" })).toBe(false);
    expect(await verifyZaloSignature({ ...base, signature: "" })).toBe(false);
    expect(
      await verifyZaloSignature({ ...base, rawBody: `${raw} `, signature: `mac=${mac}` }),
    ).toBe(false);
  });
});

describe("createPkcePair", () => {
  it("derives an S256 code challenge (base64url, no padding)", async () => {
    const { verifier, challenge } = await createPkcePair();
    expect(verifier).toMatch(/^[A-Za-z0-9_-]{43,128}$/);
    const expected = createHash("sha256").update(verifier).digest("base64url");
    expect(challenge).toBe(expected);
  });
});

describe("ZaloTokenManager", () => {
  const NOW = 1_800_000_000_000;

  it("returns the stored access token while it is fresh", async () => {
    const store = new InMemoryZaloTokenStore({
      accessToken: "A1",
      refreshToken: "R1",
      expiresAt: NOW + 3_600_000,
    });
    const fetchImpl = vi.fn();
    const m = new ZaloTokenManager({
      appId: "APP",
      appSecret: "S",
      store,
      fetchImpl,
      now: () => NOW,
    });
    expect(await m.getAccessToken()).toBe("A1");
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("refreshes an expiring token with the v4 OA endpoint and stores the rotated pair", async () => {
    const store = new InMemoryZaloTokenStore({
      accessToken: "A1",
      refreshToken: "R1",
      expiresAt: NOW + 60_000,
    });
    const fetchImpl = vi.fn(async () =>
      ok({ access_token: "A2", refresh_token: "R2", expires_in: "90000" }),
    );
    const m = new ZaloTokenManager({
      appId: "APP",
      appSecret: "S",
      store,
      fetchImpl,
      now: () => NOW,
    });
    const [a, b] = await Promise.all([m.getAccessToken(), m.getAccessToken()]);
    expect(a).toBe("A2");
    expect(b).toBe("A2");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://oauth.zaloapp.com/v4/oa/access_token");
    expect((init.headers as Record<string, string>).secret_key).toBe("S");
    const form = new URLSearchParams(String(init.body));
    expect(Object.fromEntries(form)).toEqual({
      app_id: "APP",
      grant_type: "refresh_token",
      refresh_token: "R1",
    });
    expect(await store.get()).toEqual({
      accessToken: "A2",
      refreshToken: "R2",
      expiresAt: NOW + 90_000_000,
    });
  });

  it("uses the env seed when the store is empty", async () => {
    const m = new ZaloTokenManager({
      appId: "APP",
      appSecret: "S",
      store: new InMemoryZaloTokenStore(),
      seed: { accessToken: "ENV", refreshToken: "" },
      fetchImpl: vi.fn(),
      now: () => NOW,
    });
    expect(await m.getAccessToken()).toBe("ENV");
    expect(await m.status()).toBe("connected");
  });

  it("reports needs_auth and throws a clear error when nothing is configured", async () => {
    const m = new ZaloTokenManager({
      appId: "APP",
      appSecret: "S",
      store: new InMemoryZaloTokenStore(),
      fetchImpl: vi.fn(),
    });
    expect(await m.status()).toBe("needs_auth");
    await expect(m.getAccessToken()).rejects.toThrow(/chưa kết nối/);
  });

  it("surfaces Zalo OAuth errors", async () => {
    const m = new ZaloTokenManager({
      appId: "APP",
      appSecret: "S",
      store: new InMemoryZaloTokenStore({ accessToken: "", refreshToken: "R", expiresAt: 0 }),
      fetchImpl: vi.fn(async () =>
        ok({ error: -14014, error_description: "Invalid refresh token" }),
      ),
      now: () => NOW,
    });
    await expect(m.getAccessToken()).rejects.toThrow(/Invalid refresh token/);
  });

  it("exchanges an authorization code with the PKCE verifier", async () => {
    const store = new InMemoryZaloTokenStore();
    const fetchImpl = vi.fn(async () =>
      ok({ access_token: "A", refresh_token: "R", expires_in: 90000 }),
    );
    const m = new ZaloTokenManager({
      appId: "APP",
      appSecret: "S",
      store,
      fetchImpl,
      now: () => NOW,
    });
    await m.exchangeCode("CODE", "VERIFIER");
    const init = (fetchImpl.mock.calls[0] as unknown as [string, RequestInit])[1];
    expect(Object.fromEntries(new URLSearchParams(String(init.body)))).toEqual({
      app_id: "APP",
      grant_type: "authorization_code",
      code: "CODE",
      code_verifier: "VERIFIER",
    });
    expect((await store.get())?.accessToken).toBe("A");
  });
});

describe("ZaloGateway", () => {
  it("sends a CS message with the current token", async () => {
    const fetchImpl = vi.fn(async () => ok({ error: 0, data: { message_id: "mid1" } }));
    const gw = new ZaloGateway("TOKEN", fetchImpl);
    expect(await gw.send({ recipientExternalId: "U1", text: "Chào bạn" })).toEqual({
      externalMessageId: "mid1",
    });
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://openapi.zalo.me/v3.0/oa/message/cs");
    expect((init.headers as Record<string, string>).access_token).toBe("TOKEN");
    expect(JSON.parse(String(init.body))).toEqual({
      recipient: { user_id: "U1" },
      message: { text: "Chào bạn" },
    });
  });

  it("refreshes once and retries when Zalo says the token is invalid (-216)", async () => {
    const tokens = { getAccessToken: vi.fn(async () => "OLD"), refresh: vi.fn(async () => "NEW") };
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(ok({ error: -216, message: "Access token is invalid" }))
      .mockResolvedValueOnce(ok({ error: 0, data: { message_id: "m2" } }));
    const gw = new ZaloGateway(tokens, fetchImpl);
    expect(await gw.send({ recipientExternalId: "U1", text: "x" })).toEqual({
      externalMessageId: "m2",
    });
    expect(tokens.refresh).toHaveBeenCalledTimes(1);
    const second = fetchImpl.mock.calls[1] as unknown as [string, RequestInit];
    expect((second[1].headers as Record<string, string>).access_token).toBe("NEW");
  });

  it("throws with Zalo's message on other errors", async () => {
    const gw = new ZaloGateway(
      "T",
      vi.fn(async () => ok({ error: -230, message: "User has not interacted with OA in 7 days" })),
    );
    await expect(gw.send({ recipientExternalId: "U", text: "x" })).rejects.toThrow(/7 days/);
  });
});

describe("ZaloProfileClient", () => {
  it("looks up display name and avatar, returning null on errors", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(
        ok({
          error: 0,
          data: { display_name: "Lan Anh", avatar: "a.jpg", avatars: { "240": "a240.jpg" } },
        }),
      )
      .mockResolvedValueOnce(ok({ error: -213, message: "User has not followed OA" }));
    const p = new ZaloProfileClient(
      { getAccessToken: async () => "T", refresh: async () => "T" },
      fetchImpl,
    );
    expect(await p.lookup("U1")).toEqual({ displayName: "Lan Anh", avatarUrl: "a240.jpg" });
    const url = new URL((fetchImpl.mock.calls[0] as unknown as [string])[0]);
    expect(url.pathname).toBe("/v3.0/oa/user/detail");
    expect(JSON.parse(url.searchParams.get("data") ?? "{}")).toEqual({ user_id: "U1" });
    expect(await p.lookup("U2")).toBeNull();
  });
});

describe("ZaloOAuth (connect flow)", () => {
  const make = (expectedOaId?: string) => {
    const store = new InMemoryZaloTokenStore();
    const fetchImpl = vi.fn(async () =>
      ok({ access_token: "A", refresh_token: "R", expires_in: "90000" }),
    );
    const tokens = new ZaloTokenManager({ appId: "APP", appSecret: "S", store, fetchImpl });
    const oauth = new ZaloOAuth({
      appId: "APP",
      tokens,
      states: new InMemoryOAuthStateStore(),
      ...(expectedOaId ? { expectedOaId } : {}),
    });
    return { oauth, store, fetchImpl };
  };

  it("builds the permission URL with PKCE and completes with the stored verifier", async () => {
    const { oauth, store, fetchImpl } = make("OA1");
    const url = new URL(await oauth.start("https://shop.vercel.app/api/zalo/oauth/callback"));
    expect(url.origin + url.pathname).toBe("https://oauth.zaloapp.com/v4/oa/permission");
    expect(url.searchParams.get("app_id")).toBe("APP");
    expect(url.searchParams.get("redirect_uri")).toBe(
      "https://shop.vercel.app/api/zalo/oauth/callback",
    );
    expect(url.searchParams.get("code_challenge")).toBeTruthy();
    const state = url.searchParams.get("state") ?? "";
    expect(await oauth.complete({ code: "C", state, oaId: "OA1" })).toEqual({ ok: true });
    expect((await store.get())?.accessToken).toBe("A");
    const body = new URLSearchParams(
      String((fetchImpl.mock.calls[0] as unknown as [string, RequestInit])[1].body),
    );
    expect(body.get("code_verifier")).toMatch(/^[A-Za-z0-9_-]{43,}$/);
    // state is single-use
    expect(await oauth.complete({ code: "C", state, oaId: "OA1" })).toEqual({
      ok: false,
      reason: "invalid_state",
    });
  });

  it("refuses a different OA than the configured one", async () => {
    const { oauth, store } = make("OA1");
    const state = new URL(await oauth.start("https://x/cb")).searchParams.get("state") ?? "";
    expect(await oauth.complete({ code: "C", state, oaId: "EVIL" })).toEqual({
      ok: false,
      reason: "wrong_oa",
    });
    expect(await store.get()).toBeNull();
  });

  it("without ZALO_OA_ID only the first connection is accepted", async () => {
    const { oauth } = make();
    const s1 = new URL(await oauth.start("https://x/cb")).searchParams.get("state") ?? "";
    expect(await oauth.complete({ code: "C", state: s1, oaId: "OA1" })).toEqual({ ok: true });
    const s2 = new URL(await oauth.start("https://x/cb")).searchParams.get("state") ?? "";
    expect(await oauth.complete({ code: "C", state: s2, oaId: "OA2" })).toEqual({
      ok: false,
      reason: "already_connected",
    });
  });
});
