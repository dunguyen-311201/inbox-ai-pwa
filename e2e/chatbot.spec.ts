import { expect, test } from "@playwright/test";

// The clinic owner turns on auto-reply, tries a question and fills in a placeholder answer.
test("chatbot FAQ: toggle auto-reply, try a question and save an edited answer", async ({
  page,
}) => {
  let savedSettings: { enabled?: boolean } | null = null;
  let savedFaq: { entries: { id: string; answer: string }[] } | null = null;
  const entries = [
    {
      id: "opening-hours",
      topic: "location",
      question: "Phòng khám mở cửa mấy giờ?",
      variants: ["mấy giờ mở cửa"],
      answer: "Dạ mở cửa [[GIỜ MỞ CỬA]] ạ.",
      quickLabel: "Giờ mở cửa",
      followUps: [],
      needsOwnerInput: true,
    },
  ];
  await page.route("**/api/chatbot/settings", async (r) => {
    if (r.request().method() === "PUT") {
      savedSettings = r.request().postDataJSON();
      return r.fulfill({ json: savedSettings });
    }
    return r.fulfill({ json: { enabled: false, threshold: 0.75, handoffMessage: "Chờ chút ạ" } });
  });
  await page.route("**/api/chatbot/stats", (r) =>
    r.fulfill({ json: { conversations: 3, botReplies: 2, handoffs: 1, topFaqs: [] } }),
  );
  await page.route("**/api/faq", async (r) => {
    if (r.request().method() === "PUT") {
      savedFaq = r.request().postDataJSON();
      return r.fulfill({ json: { version: "v2" } });
    }
    return r.fulfill({ json: { version: "v1", entries } });
  });
  await page.route("**/api/faq/match", (r) =>
    r.fulfill({
      json: {
        handoff: { handoff: false },
        match: {
          entryId: "opening-hours",
          confidence: 0.97,
          source: "cache",
          question: "Phòng khám mở cửa mấy giờ?",
          answer: "Dạ mở cửa 9:00–20:00 ạ.",
          needsOwnerInput: false,
          wouldAutoReply: true,
          followUps: [{ id: "address", label: "Địa chỉ" }],
        },
      },
    }),
  );

  await page.goto("/");
  await page.getByRole("button", { name: "Chatbot" }).click();
  await expect(page.getByText("1 câu cần điền")).toBeVisible();

  await page.getByLabel("Tự động trả lời").check();
  await page.getByRole("button", { name: "Lưu cài đặt bot" }).click();
  await expect.poll(() => savedSettings?.enabled).toBe(true);

  await page.getByLabel("Thử một câu hỏi của khách").fill("may gio mo cua");
  await page.getByRole("button", { name: "Thử", exact: true }).click();
  await expect(page.getByText(/cache Redis · bot sẽ tự trả lời/)).toBeVisible();

  await page.getByRole("button", { name: "Phòng khám mở cửa mấy giờ?" }).click();
  await page
    .getByRole("textbox", { name: "Câu trả lời" })
    .fill("Dạ mở cửa 9:00–20:00 hằng ngày ạ.");
  await page.getByRole("button", { name: "Lưu FAQ" }).click();
  await expect.poll(() => savedFaq?.entries[0]?.answer).toBe("Dạ mở cửa 9:00–20:00 hằng ngày ạ.");
});

test("admin publishes the starter questions to Messenger", async ({ page }) => {
  let published = 0;
  await page.route("**/api/chatbot/settings", (r) =>
    r.fulfill({ json: { enabled: true, threshold: 0.75, handoffMessage: "Chờ chút ạ" } }),
  );
  await page.route("**/api/chatbot/stats", (r) =>
    r.fulfill({ json: { conversations: 0, botReplies: 0, handoffs: 0, topFaqs: [] } }),
  );
  await page.route("**/api/faq", (r) => r.fulfill({ json: { version: "v1", entries: [] } }));
  await page.route("**/api/chatbot/starters", (r) =>
    r.fulfill({
      json: {
        messenger: true,
        starters: [
          { id: "address", question: "Phòng khám ở đâu?", needsOwnerInput: true },
          { id: "price-list", question: "Bảng giá dịch vụ?", needsOwnerInput: false },
        ],
      },
    }),
  );
  await page.route("**/api/chatbot/starters/publish", (r) => {
    published++;
    return r.fulfill({ json: { published: 2 } });
  });

  await page.goto("/");
  await page.getByRole("button", { name: "Chatbot" }).click();
  const card = page.getByRole("region", { name: "Câu hỏi gợi ý sẵn" });
  await expect(card.getByText("Phòng khám ở đâu?")).toBeVisible();
  await expect(card.getByText("Cần điền")).toBeVisible();
  await card.getByRole("button", { name: "Đưa lên Messenger" }).click();
  await expect.poll(() => published).toBe(1);
  await expect(page.getByText("Đã lưu ✓")).toBeVisible();
});
