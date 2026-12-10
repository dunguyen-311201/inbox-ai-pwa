import { expect, test } from "@playwright/test";

// Meta App Review / Live mode needs a public privacy policy and data deletion instructions.
for (const [path, heading] of [
  ["/privacy.html", "Chính sách quyền riêng tư"],
  ["/data-deletion.html", "Hướng dẫn xoá dữ liệu"],
] as const) {
  test(`${path} is a public page with a heading`, async ({ page }) => {
    const res = await page.goto(path);
    expect(res?.ok()).toBeTruthy();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(heading);
    await expect(page.locator("html")).toHaveAttribute("lang", "vi");
  });
}

test("a 1024×1024 app icon is served for the Meta app settings", async ({ request }) => {
  const res = await request.get("/icon-1024.png");
  expect(res.ok()).toBeTruthy();
  const png = await res.body();
  // PNG IHDR: width and height are big-endian uint32 at bytes 16 and 20.
  expect(png.readUInt32BE(16)).toBe(1024);
  expect(png.readUInt32BE(20)).toBe(1024);
});
