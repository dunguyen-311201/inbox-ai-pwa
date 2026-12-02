import { expect, test } from "@playwright/test";

const msg = (i: number, direction = "inbound", sentBy?: "bot") => ({
  id: `m-${i}`,
  direction,
  text: `Tin nhắn số ${i} — ${"nội dung dài ".repeat(6)}`,
  sentAt: new Date(Date.UTC(2026, 11, 2, 4, 0, i)).toISOString(),
  ...(sentBy ? { sentBy } : {}),
});

const conv = (messages: unknown[]) => ({
  id: "conv-scroll",
  channel: "messenger",
  customer: { externalId: "P1", displayName: "Khách cuộn" },
  status: "open",
  openedAt: "2026-12-02T04:00:00.000Z",
  unreadCount: 1,
  messages,
  classification: null,
  suggestions: [],
  urgent: false,
});

test("conversation view follows new messages to the bottom", async ({ page }) => {
  let messages = Array.from({ length: 30 }, (_, i) => msg(i));
  let version = 1;
  await page.route("**/api/health", (r) =>
    r.fulfill({
      json: { ok: true, ai: false, model: "rule-based", inbox: "redis", channels: {} },
    }),
  );
  await page.route("**/api/inbox/version", (r) =>
    r.fulfill({ json: { version: String(version) } }),
  );
  await page.route("**/api/conversations", (r) =>
    r.fulfill({ json: { conversations: [conv(messages)] } }),
  );

  await page.goto("/");
  await page.getByText("Khách cuộn").click();
  const last = (i: number) => page.locator(".bubble").filter({ hasText: `Tin nhắn số ${i} ` });
  await expect(last(29)).toBeInViewport();

  // The bot answers on the server; the 3 s poll brings it in and the view follows it.
  messages = [...messages, msg(30), msg(31, "outbound", "bot")];
  version = 2;
  await expect(last(31)).toBeInViewport({ timeout: 8000 });
});
