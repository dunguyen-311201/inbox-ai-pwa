import { expect, test } from "@playwright/test";

// A deployed API with Redis + Zalo OA: real Zalo conversations show up and replies go via the server.
const conversation = {
  id: "conv-zalo-1",
  channel: "zalo",
  customer: { externalId: "ZU1", displayName: "Lan Anh (Zalo)" },
  status: "open",
  openedAt: "2026-12-01T08:00:00.000Z",
  unreadCount: 1,
  messages: [
    {
      id: "zmsg-1",
      direction: "inbound",
      text: "Áo khoác nâu còn size M không shop?",
      sentAt: "2026-12-01T08:00:00.000Z",
    },
  ],
  classification: {
    category: "product_question",
    priority: "medium",
    sentiment: "neutral",
    confidence: 0.8,
    source: "rules",
  },
  suggestions: [],
  urgent: false,
};

test("server inbox: Zalo message from the API is listed and the reply is sent through the API", async ({
  page,
}) => {
  let replied: unknown = null;
  await page.route("**/api/health", (r) =>
    r.fulfill({
      json: {
        ok: true,
        ai: false,
        model: "rule-based",
        inbox: "redis",
        channels: { zalo: "connected" },
      },
    }),
  );
  await page.route("**/api/conversations", (r) =>
    r.fulfill({ json: { conversations: [conversation] } }),
  );
  await page.route("**/api/conversations/conv-zalo-1/reply", async (r) => {
    replied = r.request().postDataJSON();
    await r.fulfill({
      json: {
        ...conversation,
        status: "replied",
        unreadCount: 0,
        messages: [
          ...conversation.messages,
          {
            id: "zmsg-out-1",
            direction: "outbound",
            text: "Dạ còn size M ạ",
            sentAt: "2026-12-01T08:01:00.000Z",
          },
        ],
      },
    });
  });

  await page.goto("/");
  await page.getByText("Lan Anh (Zalo)").click();
  await page.getByLabel("Câu trả lời").fill("Dạ còn size M ạ");
  await page.getByRole("button", { name: "Gửi", exact: true }).click();
  await expect(page.locator(".bubble.outbound")).toHaveText(/Dạ còn size M ạ/);
  expect(replied).toEqual({ text: "Dạ còn size M ạ" });
});
