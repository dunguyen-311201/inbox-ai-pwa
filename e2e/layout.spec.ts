import { expect, test } from "@playwright/test";

test("bottom navigation keeps every tab on one row", async ({ page }) => {
  await page.goto("/");
  const tabs = page.getByRole("navigation", { name: "Điều hướng" }).getByRole("button");
  await expect(tabs.last()).toBeVisible();
  const tops = await tabs.evaluateAll((els) =>
    els.map((e) => Math.round(e.getBoundingClientRect().top)),
  );
  expect(tops.length).toBe(5);
  expect(new Set(tops).size).toBe(1);
});

test("list header covers the full width while the list scrolls under it", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText("Phạm Thu Trang")).toBeVisible();
  const [header, list] = await Promise.all([
    page.locator(".pane-list .topbar").boundingBox(),
    page.locator(".pane-list").boundingBox(),
  ]);
  if (!header || !list) throw new Error("list pane or header not rendered");
  expect(Math.round(header.x)).toBe(Math.round(list.x));
  // The pane may have a 1px border on desktop.
  expect(Math.abs(header.width - list.width)).toBeLessThanOrEqual(1);
});

test("category filter chips sit in one horizontal row", async ({ page }) => {
  await page.goto("/");
  const chips = page.getByRole("group", { name: "Phân loại" }).getByRole("button");
  await expect(chips.first()).toBeVisible();
  const tops = await chips.evaluateAll((els) =>
    els.map((e) => Math.round(e.getBoundingClientRect().top)),
  );
  expect(tops.length).toBeGreaterThan(2);
  expect(new Set(tops).size).toBe(1);
});
