import { createHmac } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import {
  MessengerGateway,
  MessengerPageSetup,
  MessengerProfileClient,
  parseMessengerWebhook,
  verifyMessengerSignature,
} from "../src";

const ok = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

describe("verifyMessengerSignature (X-Hub-Signature-256)", () => {
  const raw = JSON.stringify({ object: "page", entry: [] });
  const sig = `sha256=${createHmac("sha256", "APP_SECRET").update(raw).digest("hex")}`;

  it("accepts HMAC-SHA256(app secret, raw body)", async () => {
    expect(
      await verifyMessengerSignature({ appSecret: "APP_SECRET", rawBody: raw, signature: sig }),
    ).toBe(true);
  });

  it("rejects wrong secret, tampered body or missing header", async () => {
    expect(
      await verifyMessengerSignature({ appSecret: "OTHER", rawBody: raw, signature: sig }),
    ).toBe(false);
    expect(
      await verifyMessengerSignature({
        appSecret: "APP_SECRET",
        rawBody: `${raw} `,
        signature: sig,
      }),
    ).toBe(false);
    expect(
      await verifyMessengerSignature({ appSecret: "APP_SECRET", rawBody: raw, signature: "" }),
    ).toBe(false);
  });
});

describe("Messenger mapper attachments", () => {
  it("maps attachment-only messages to a placeholder", () => {
    const out = parseMessengerWebhook({
      object: "page",
      entry: [
        {
          messaging: [
            {
              sender: { id: "P1" },
              timestamp: 1,
              message: { mid: "m1", attachments: [{ type: "image", payload: { url: "u" } }] },
            },
          ],
        },
      ],
    });
    expect(out[0]).toMatchObject({ externalMessageId: "m1", text: "[Hình ảnh]" });
  });
});

describe("parseMessengerWebhook: media", () => {
  const event = (attachments: unknown[]) => ({
    object: "page",
    entry: [
      {
        messaging: [
          { sender: { id: "P1" }, timestamp: 1, message: { mid: "m.media", attachments } },
        ],
      },
    ],
  });

  it("carries photo and video URLs so the inbox can show them", () => {
    const [msg] = parseMessengerWebhook(
      event([
        { type: "image", payload: { url: "https://scontent.xx.fbcdn.net/a.jpg" } },
        { type: "video", payload: { url: "https://video.xx.fbcdn.net/b.mp4" } },
      ]),
    );
    expect(msg?.text).toBe("[Hình ảnh]");
    expect(msg?.attachments).toEqual([
      { type: "image", url: "https://scontent.xx.fbcdn.net/a.jpg" },
      { type: "video", url: "https://video.xx.fbcdn.net/b.mp4" },
    ]);
  });

  it("recognises stickers (including the like button)", () => {
    const [msg] = parseMessengerWebhook(
      event([
        {
          type: "image",
          payload: { url: "https://scontent.xx.fbcdn.net/like.png", sticker_id: 369239263222822 },
        },
      ]),
    );
    expect(msg?.text).toBe("[Sticker]");
    expect(msg?.attachments).toEqual([
      { type: "sticker", url: "https://scontent.xx.fbcdn.net/like.png" },
    ]);
  });
});

describe("parseMessengerWebhook: postbacks (ice breakers, menu)", () => {
  it("turns a tapped starter question into a message carrying its payload", () => {
    const out = parseMessengerWebhook({
      object: "page",
      entry: [
        {
          messaging: [
            {
              sender: { id: "PSID9" },
              timestamp: 1764650000000,
              postback: { mid: "pb.1", title: "Phòng khám ở đâu?", payload: "FAQ:address" },
            },
          ],
        },
      ],
    });
    expect(out).toEqual([
      expect.objectContaining({
        externalMessageId: "pb.1",
        text: "Phòng khám ở đâu?",
        quickReplyPayload: "FAQ:address",
        customer: expect.objectContaining({ externalId: "PSID9" }),
      }),
    ]);
  });
});

describe("MessengerPageSetup", () => {
  it("publishes starter questions as Messenger ice breakers", async () => {
    const fetchImpl = vi.fn(async () => ok({ result: "success" }));
    await new MessengerPageSetup("PAGE", fetchImpl).setIceBreakers([
      { question: "Phòng khám ở đâu?", payload: "FAQ:address" },
    ]);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain("/me/messenger_profile");
    expect(url).not.toContain("PAGE");
    expect(JSON.parse(init.body as string)).toEqual({
      ice_breakers: [
        {
          locale: "default",
          call_to_actions: [{ question: "Phòng khám ở đâu?", payload: "FAQ:address" }],
        },
      ],
    });
  });

  it("surfaces Graph API errors", async () => {
    const fetchImpl = vi.fn(async () => ok({ error: { message: "Invalid token" } }, 400));
    await expect(
      new MessengerPageSetup("T", fetchImpl).setIceBreakers([{ question: "a", payload: "b" }]),
    ).rejects.toThrow(/Invalid token/);
  });
});

describe("MessengerGateway", () => {
  it("sends with the page token in the Authorization header", async () => {
    const fetchImpl = vi.fn(async () => ok({ recipient_id: "P1", message_id: "mid.1" }));
    const gw = new MessengerGateway("PAGE_TOKEN", fetchImpl);
    expect(await gw.send({ recipientExternalId: "P1", text: "Chào bạn" })).toEqual({
      externalMessageId: "mid.1",
    });
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).not.toContain("PAGE_TOKEN");
    expect((init.headers as Record<string, string>).authorization).toBe("Bearer PAGE_TOKEN");
  });

  it("shows 'typing…' to the customer, waits a moment, then sends (bot replies)", async () => {
    const fetchImpl = vi.fn(async () => ok({ recipient_id: "P1", message_id: "mid.2" }));
    const sleep = vi.fn(async () => {});
    const gw = new MessengerGateway("PAGE", fetchImpl, "v21.0", { sleep });
    await gw.send({ recipientExternalId: "P1", text: "Dạ phòng khám mở cửa 8h ạ.", typing: true });

    const bodies = fetchImpl.mock.calls.map(
      (c) =>
        JSON.parse((c as unknown as [string, RequestInit])[1].body as string) as Record<
          string,
          unknown
        >,
    );
    expect(bodies.map((b) => b.sender_action ?? "message")).toEqual([
      "mark_seen",
      "typing_on",
      "message",
    ]);
    expect(bodies[1]).toMatchObject({ recipient: { id: "P1" }, sender_action: "typing_on" });
    expect(sleep).toHaveBeenCalledOnce();
    const ms = (sleep.mock.calls[0] as unknown as [number])[0];
    expect(ms).toBeGreaterThanOrEqual(500);
    expect(ms).toBeLessThanOrEqual(2000);
  });

  it("still sends the reply when the typing indicator fails", async () => {
    let n = 0;
    const fetchImpl = vi.fn(async () =>
      ++n <= 2 ? ok({ error: { message: "nope" } }, 400) : ok({ message_id: "mid.3" }),
    );
    const gw = new MessengerGateway("PAGE", fetchImpl, "v21.0", { sleep: async () => {} });
    expect(await gw.send({ recipientExternalId: "P1", text: "x", typing: true })).toEqual({
      externalMessageId: "mid.3",
    });
  });

  it("does not show typing for staff replies", async () => {
    const fetchImpl = vi.fn(async () => ok({ message_id: "mid.4" }));
    await new MessengerGateway("PAGE", fetchImpl).send({ recipientExternalId: "P1", text: "x" });
    expect(fetchImpl).toHaveBeenCalledOnce();
  });

  it("uploads a photo as multipart and looks up its URL for the inbox", async () => {
    const calls: { url: string; init?: RequestInit }[] = [];
    const fetchImpl = vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      return calls.length === 1
        ? ok({ recipient_id: "P1", message_id: "mid.img" })
        : ok({
            attachments: { data: [{ image_data: { url: "https://scontent.fbcdn.net/x.jpg" } }] },
          });
    });
    const gw = new MessengerGateway("PAGE", fetchImpl as unknown as typeof fetch);
    const out = await gw.sendImage({
      recipientExternalId: "P1",
      image: { bytes: new Uint8Array([255, 216, 255]), mimeType: "image/jpeg" },
    });
    expect(out).toEqual({ externalMessageId: "mid.img", url: "https://scontent.fbcdn.net/x.jpg" });
    const form = calls[0]?.init?.body as FormData;
    expect(form).toBeInstanceOf(FormData);
    expect(JSON.parse(String(form.get("recipient")))).toEqual({ id: "P1" });
    expect(JSON.parse(String(form.get("message")))).toEqual({
      attachment: { type: "image", payload: { is_reusable: false } },
    });
    expect((form.get("filedata") as Blob).type).toBe("image/jpeg");
    expect(calls[1]?.url).toContain("/mid.img?fields=attachments");
  });

  it("still reports the sent photo when its URL cannot be looked up", async () => {
    let n = 0;
    const fetchImpl = vi.fn(async () =>
      ++n === 1 ? ok({ message_id: "mid.2" }) : ok({ error: { message: "nope" } }, 400),
    );
    const out = await new MessengerGateway("PAGE", fetchImpl).sendImage({
      recipientExternalId: "P1",
      image: { bytes: new Uint8Array([1]), mimeType: "image/png" },
    });
    expect(out).toEqual({ externalMessageId: "mid.2" });
  });

  it("surfaces Graph API error messages", async () => {
    const gw = new MessengerGateway(
      "T",
      vi.fn(async () =>
        ok(
          { error: { message: "This message is sent outside of allowed window.", code: 10 } },
          400,
        ),
      ),
    );
    await expect(gw.send({ recipientExternalId: "P", text: "x" })).rejects.toThrow(
      /allowed window/,
    );
  });
});

describe("MessengerProfileClient", () => {
  it("returns the customer's name and picture, or null when Graph refuses", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(
        ok({ first_name: "Lan", last_name: "Nguyễn", profile_pic: "p.jpg", id: "P1" }),
      )
      .mockResolvedValueOnce(ok({ error: { message: "no permission" } }, 400));
    const p = new MessengerProfileClient("T", fetchImpl);
    expect(await p.lookup("P1")).toEqual({ displayName: "Nguyễn Lan", avatarUrl: "p.jpg" });
    const url = new URL((fetchImpl.mock.calls[0] as unknown as [string])[0]);
    expect(url.pathname).toMatch(/\/P1$/);
    expect(url.searchParams.get("fields")).toBe("first_name,last_name,profile_pic");
    expect(await p.lookup("P2")).toBeNull();
  });
});

describe("MessengerProfileClient fallbacks", () => {
  it("falls back to the plain name field when first/last name are not allowed", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(
        ok({ error: { message: "(#100) Tried accessing nonexisting field (first_name)" } }, 400),
      )
      .mockResolvedValueOnce(ok({ name: "Lan Nguyễn", id: "P1" }));
    const p = new MessengerProfileClient("T", fetchImpl);
    expect(await p.lookup("P1")).toEqual({ displayName: "Lan Nguyễn" });
    const url = new URL((fetchImpl.mock.calls[1] as unknown as [string])[0]);
    expect(url.searchParams.get("fields")).toBe("name,profile_pic");
    expect(p.lastError).toBeUndefined();
  });

  it("falls back to the Page's conversation participants when the profile API is blocked", async () => {
    const blocked = ok({ error: { message: "(#100) Unsupported get request" } }, 400);
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(blocked)
      .mockResolvedValueOnce(ok({ error: { message: "(#100) Unsupported get request" } }, 400))
      .mockResolvedValueOnce(
        ok({
          data: [
            {
              id: "t_1",
              participants: {
                data: [
                  { id: "PAGE1", name: "Aura Clinic" },
                  { id: "P7", name: "Trần Thu Hà" },
                ],
              },
            },
          ],
        }),
      );
    const p = new MessengerProfileClient("T", fetchImpl);
    expect(await p.lookup("P7")).toEqual({ displayName: "Trần Thu Hà" });
    const url = new URL((fetchImpl.mock.calls[2] as unknown as [string])[0]);
    expect(url.pathname).toMatch(/\/me\/conversations$/);
    expect(url.searchParams.get("user_id")).toBe("P7");
    expect(url.searchParams.get("platform")).toBe("messenger");
    expect(url.searchParams.get("fields")).toBe("participants");
    expect(p.lastError).toBeUndefined();
  });

  it("remembers the Graph error so /api/health can explain a missing name", async () => {
    const fetchImpl = vi.fn(async () =>
      ok({ error: { message: "(#230) Requires pages_messaging permission", code: 230 } }, 400),
    );
    const p = new MessengerProfileClient("T", fetchImpl);
    expect(await p.lookup("P9")).toBeNull();
    expect(p.lastError?.message).toContain("#230");
    expect(p.lastError?.at).toMatch(/^\d{4}-/);
  });
});

describe("Messenger quick replies (chatbot follow-up questions)", () => {
  it("sends follow-up questions as quick reply buttons", async () => {
    const fetchImpl = vi.fn(async () => ok({ message_id: "m.1" }));
    const gw = new MessengerGateway("PAGE", fetchImpl);
    await gw.send({
      recipientExternalId: "psid",
      text: "Dạ phòng khám mở cửa 9h ạ",
      quickReplies: [{ title: "Địa chỉ", payload: "FAQ:address" }],
    });
    const [, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(JSON.parse(String(init.body)).message).toEqual({
      text: "Dạ phòng khám mở cửa 9h ạ",
      quick_replies: [{ content_type: "text", title: "Địa chỉ", payload: "FAQ:address" }],
    });
  });

  it("maps a tapped quick reply's payload", () => {
    const [m] = parseMessengerWebhook({
      object: "page",
      entry: [
        {
          messaging: [
            {
              sender: { id: "P1" },
              timestamp: 1,
              message: { mid: "m1", text: "Địa chỉ", quick_reply: { payload: "FAQ:address" } },
            },
          ],
        },
      ],
    });
    expect(m?.quickReplyPayload).toBe("FAQ:address");
  });
});

describe("Messenger URL buttons (map)", () => {
  it("sends a button template with quick replies", async () => {
    const fetchImpl = vi.fn(async () => ok({ message_id: "m.2" }));
    await new MessengerGateway("PAGE", fetchImpl).send({
      recipientExternalId: "psid",
      text: "Dạ phòng khám ở 1 Đường A ạ",
      buttons: [{ title: "Xem bản đồ", url: "https://maps.app.goo.gl/abc" }],
      quickReplies: [{ title: "Gửi xe", payload: "FAQ:parking" }],
    });
    const [, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(JSON.parse(String(init.body)).message).toEqual({
      attachment: {
        type: "template",
        payload: {
          template_type: "button",
          text: "Dạ phòng khám ở 1 Đường A ạ",
          buttons: [{ type: "web_url", title: "Xem bản đồ", url: "https://maps.app.goo.gl/abc" }],
        },
      },
      quick_replies: [{ content_type: "text", title: "Gửi xe", payload: "FAQ:parking" }],
    });
  });
});
