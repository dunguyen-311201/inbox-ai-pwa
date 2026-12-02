import { describe, expect, it } from "vitest";
import { parseMessengerWebhook } from "../src/channels/messenger";
import { parseTikTokWebhook } from "../src/channels/tiktok";
import { parseZaloWebhook } from "../src/channels/zalo";

describe("Messenger webhook mapper", () => {
  it("maps text messages and skips echoes / non-text", () => {
    const body = {
      object: "page",
      entry: [
        {
          id: "PAGE",
          time: 1764579600000,
          messaging: [
            {
              sender: { id: "PSID1" },
              recipient: { id: "PAGE" },
              timestamp: 1764579600000,
              message: { mid: "m_1", text: "Shop ơi còn size L không" },
            },
            {
              sender: { id: "PAGE" },
              recipient: { id: "PSID1" },
              timestamp: 1764579600001,
              message: { mid: "m_2", text: "echo", is_echo: true },
            },
            {
              sender: { id: "PSID1" },
              recipient: { id: "PAGE" },
              timestamp: 1,
              read: { watermark: 1 },
            },
          ],
        },
      ],
    };
    const out = parseMessengerWebhook(body);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({
      channel: "messenger",
      externalMessageId: "m_1",
      customer: { externalId: "PSID1" },
      text: "Shop ơi còn size L không",
    });
    expect(out[0]?.sentAt.toISOString()).toBe("2025-12-01T09:00:00.000Z");
  });

  it("returns [] for unrelated payloads", () => {
    expect(parseMessengerWebhook({ object: "instagram" })).toEqual([]);
    expect(parseMessengerWebhook(null)).toEqual([]);
  });
});

describe("Zalo OA webhook mapper", () => {
  it("maps user_send_text", () => {
    const out = parseZaloWebhook({
      event_name: "user_send_text",
      app_id: "1",
      sender: { id: "ZUSER" },
      recipient: { id: "OA" },
      message: { msg_id: "z1", text: "Tư vấn giúp mình với" },
      timestamp: "1764579600000",
    });
    expect(out).toEqual([
      {
        channel: "zalo",
        externalMessageId: "z1",
        customer: { externalId: "ZUSER", displayName: "Khách Zalo ZUSER" },
        text: "Tư vấn giúp mình với",
        sentAt: new Date(1764579600000),
      },
    ]);
  });

  it("ignores other events", () => {
    expect(parseZaloWebhook({ event_name: "follow" })).toEqual([]);
  });
});

describe("TikTok mapper (normalised relay format)", () => {
  it("maps a relayed message", () => {
    const out = parseTikTokWebhook({
      type: "message",
      conversation_id: "c1",
      message_id: "t1",
      sender: { user_id: "tt1", nickname: "bé Na" },
      text: "Link mua ở đâu ạ",
      create_time: 1764579600,
    });
    expect(out[0]).toMatchObject({
      channel: "tiktok",
      externalMessageId: "t1",
      customer: { externalId: "tt1", displayName: "bé Na" },
    });
    expect(out[0]?.sentAt.getTime()).toBe(1764579600000);
  });
});

describe("parseZaloWebhook: media", () => {
  it("carries the photo URL of user_send_image", () => {
    const [msg] = parseZaloWebhook({
      event_name: "user_send_image",
      sender: { id: "u1" },
      timestamp: "1764650000000",
      message: {
        msg_id: "z1",
        attachments: [
          {
            type: "image",
            payload: { thumbnail: "https://zalo.cdn/t.jpg", url: "https://zalo.cdn/a.jpg" },
          },
        ],
      },
    });
    expect(msg?.text).toBe("[Hình ảnh]");
    expect(msg?.attachments).toEqual([{ type: "image", url: "https://zalo.cdn/a.jpg" }]);
  });

  it("maps stickers and videos", () => {
    const sticker = parseZaloWebhook({
      event_name: "user_send_sticker",
      sender: { id: "u1" },
      message: {
        msg_id: "z2",
        attachments: [{ type: "sticker", payload: { url: "https://zalo.cdn/s.png" } }],
      },
    });
    expect(sticker[0]?.attachments).toEqual([{ type: "sticker", url: "https://zalo.cdn/s.png" }]);
    const video = parseZaloWebhook({
      event_name: "user_send_video",
      sender: { id: "u1" },
      message: {
        msg_id: "z3",
        attachments: [{ type: "video", payload: { url: "https://zalo.cdn/v.mp4" } }],
      },
    });
    expect(video[0]?.attachments).toEqual([{ type: "video", url: "https://zalo.cdn/v.mp4" }]);
  });
});
