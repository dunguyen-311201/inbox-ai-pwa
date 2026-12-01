import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.route("**/api/health", (r) => r.fulfill({ status: 404, body: "" }));
  await page.goto("/");
});

test("shows the seeded unified inbox with stats", async ({ page }) => {
  await expect(page.getByText("Trần Minh Quân")).toBeVisible();
  await expect(page.getByText("Cần xử lý gấp")).toBeVisible();
});

test("agent triages a complaint and replies with a suggestion", async ({ page }) => {
  await page.getByText("Trần Minh Quân").click();
  await expect(page.locator(".detail .ai-card")).toContainText("Khiếu nại");
  await page.getByRole("button", { name: "Gợi ý trả lời" }).click();
  await page
    .getByRole("button", { name: /xin lỗi/ })
    .first()
    .click();
  await page.getByRole("button", { name: "Gửi", exact: true }).click();
  await expect(page.locator(".bubble.outbound")).toHaveCount(1);
});

test("focus mode: one-tap reply then next message", async ({ page }) => {
  await page.getByRole("button", { name: /Lướt \d+ tin/ }).click();
  await expect(page.getByText("1/")).toBeVisible();
  await page.getByRole("button", { name: /Gửi qua/ }).click();
  await expect(page.getByRole("status")).toContainText("Đã gửi");
  await expect(page.getByText("2/")).toBeVisible();
});

test("simulated incoming message gets classified", async ({ page }) => {
  await page.getByRole("button", { name: /Mô phỏng/ }).click();
  await expect(page.getByRole("status")).toContainText("Tin mới từ");
});

test("is installable: manifest and service worker are served", async ({ page, request }) => {
  const manifest = await request.get("/manifest.webmanifest");
  expect(manifest.ok()).toBeTruthy();
  expect((await manifest.json()).display).toBe("standalone");
  expect((await request.get("/sw.js")).ok()).toBeTruthy();
  await expect(page.locator('link[rel="manifest"]')).toHaveCount(1);
});
