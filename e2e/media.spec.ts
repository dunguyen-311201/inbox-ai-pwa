import { expect, test } from "@playwright/test";

// 1×1 PNG
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

const conv = (messages: unknown[]) => ({
  id: "conv-media",
  channel: "messenger",
  customer: { externalId: "P1", displayName: "Khách gửi ảnh" },
  status: "open",
  openedAt: "2026-12-02T04:00:00.000Z",
  unreadCount: 1,
  messages,
  classification: null,
  suggestions: [],
  urgent: false,
});

test("shows the customer's photo and sends a photo back", async ({ page }) => {
  const photo = {
    id: "m1",
    direction: "inbound",
    text: "[Hình ảnh]",
    sentAt: "2026-12-02T04:00:00.000Z",
    attachments: [{ type: "image", url: "https://cdn.example.test/in.png" }],
  };
  let uploaded = 0;
  await page.route("https://cdn.example.test/**", (r) =>
    r.fulfill({ body: PNG, contentType: "image/png" }),
  );
  await page.route("**/api/health", (r) =>
    r.fulfill({ json: { ok: true, ai: false, model: "rule-based", inbox: "redis", channels: {} } }),
  );
  await page.route("**/api/inbox/version", (r) => r.fulfill({ json: { version: "1" } }));
  await page.route("**/api/conversations", (r) =>
    r.fulfill({ json: { conversations: [conv([photo])] } }),
  );
  await page.route("**/api/conversations/conv-media/image", (r) => {
    uploaded++;
    return r.fulfill({
      json: conv([
        photo,
        {
          id: "out1",
          direction: "outbound",
          text: "[Hình ảnh]",
          sentAt: "2026-12-02T04:01:00.000Z",
          attachments: [{ type: "image", url: "https://cdn.example.test/out.png" }],
        },
      ]),
    });
  });

  await page.goto("/");
  await page.getByText("Khách gửi ảnh").click();
  await expect(page.getByRole("img", { name: "Ảnh khách gửi" }).first()).toBeVisible();

  await page.locator('input[type=file][aria-label="Gửi ảnh"]').setInputFiles({
    name: "a.png",
    mimeType: "image/png",
    buffer: PNG,
  });
  await expect.poll(() => uploaded).toBe(1);
  await expect(page.locator(".bubble.outbound img")).toBeVisible();
});
