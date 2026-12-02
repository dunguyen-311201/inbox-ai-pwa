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
  // The customer's message lands first; the bot reply shows after a "typing…" bubble.
  await expect(page.getByRole("status", { name: "Bot đang soạn tin" })).toBeVisible({
    timeout: 8000,
  });
  await expect(last(30)).toBeInViewport();
  await expect(last(31)).toBeInViewport({ timeout: 8000 });
  await expect(page.getByRole("status", { name: "Bot đang soạn tin" })).toBeHidden();
});

test("reading older messages is not interrupted; a button jumps to the new ones", async ({
  page,
}) => {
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
  const bubble = (i: number) => page.locator(".bubble").filter({ hasText: `Tin nhắn số ${i} ` });
  await expect(bubble(29)).toBeInViewport();
  await page.locator(".messages").evaluate((el) => el.scrollTo({ top: 0 }));
  await expect(bubble(0)).toBeInViewport();

  messages = [...messages, msg(30)];
  version = 2;
  const pill = page.getByRole("button", { name: /1 tin mới/ });
  await expect(pill).toBeVisible({ timeout: 8000 });
  await expect(bubble(0)).toBeInViewport();

  await pill.click();
  await expect(bubble(30)).toBeInViewport();
  await expect(pill).toBeHidden();
});
