import { describe, expect, it } from "vitest";
import { DomainError } from "../src/domain/errors";
import { FaqEntry, FaqKnowledgeBase, isWithinReplyWindow } from "../src/domain/faq";

const entry = (over: Partial<Parameters<typeof FaqEntry.create>[0]> = {}) =>
  FaqEntry.create({
    id: "hours",
    topic: "location",
    question: "Phòng khám mở cửa mấy giờ?",
    variants: ["mấy giờ mở cửa", "giờ làm việc"],
    answer: "Dạ phòng khám mở cửa 9:00–20:00 hằng ngày ạ.",
    quickLabel: "Giờ mở cửa",
    followUps: [],
    ...over,
  });

describe("FaqEntry", () => {
  it("keeps a validated question/answer pair", () => {
    const e = entry();
    expect(e.id).toBe("hours");
    expect(e.variants).toEqual(["mấy giờ mở cửa", "giờ làm việc"]);
    expect(e.toJSON()).toMatchObject({ id: "hours", quickLabel: "Giờ mở cửa" });
  });

  it("rejects empty answers, long quick-reply labels and self follow-ups", () => {
    expect(() => entry({ answer: "  " })).toThrow(DomainError);
    // Messenger quick reply titles are limited to 20 characters.
    expect(() => entry({ quickLabel: "Một nhãn rất là dài quá hai mươi ký tự" })).toThrow(
      DomainError,
    );
    expect(() => entry({ followUps: ["hours"] })).toThrow(DomainError);
    expect(() => entry({ answer: "x".repeat(1001) })).toThrow(DomainError);
    expect(() => entry({ followUps: ["a", "b", "c", "d", "e"] })).toThrow(DomainError);
  });

  it("knows when the answer still has [[placeholders]] the owner must fill in", () => {
    expect(entry().needsOwnerInput()).toBe(false);
    expect(entry({ answer: "Giá từ [[GIÁ LIỆU TRÌNH]] ạ." }).needsOwnerInput()).toBe(true);
  });
});

describe("FaqKnowledgeBase", () => {
  it("resolves follow-up questions of an entry", () => {
    const kb = FaqKnowledgeBase.create([
      entry({ followUps: ["address"] }),
      entry({ id: "address", quickLabel: "Địa chỉ", followUps: [] }),
    ]);
    expect(kb.get("hours")?.id).toBe("hours");
    expect(kb.followUpsOf("hours").map((e) => e.id)).toEqual(["address"]);
  });

  it("picks up to 4 starter questions: most asked first, then the greeting menu, then the rest", () => {
    const kb = FaqKnowledgeBase.create([
      entry({ id: "greeting", quickLabel: "Chào", followUps: ["price", "address"] }),
      entry({ id: "hours", followUps: [] }),
      entry({ id: "address", quickLabel: "Địa chỉ", followUps: [] }),
      entry({ id: "price", quickLabel: "Giá", followUps: [] }),
      entry({ id: "parking", quickLabel: "Gửi xe", followUps: [] }),
      entry({ id: "booking", quickLabel: "Đặt lịch", followUps: [] }),
    ]);
    expect(kb.starters().map((e) => e.id)).toEqual(["price", "address", "hours", "parking"]);
    // Asked most often → first; unknown ids and the greeting itself are skipped.
    expect(kb.starters(["booking", "greeting", "gone", "address"]).map((e) => e.id)).toEqual([
      "booking",
      "address",
      "price",
      "hours",
    ]);
    expect(kb.starters([], 2)).toHaveLength(2);
  });

  it("rejects duplicate ids and dangling follow-ups", () => {
    expect(() => FaqKnowledgeBase.create([entry(), entry()])).toThrow(DomainError);
    expect(() => FaqKnowledgeBase.create([entry({ followUps: ["nope"] })])).toThrow(DomainError);
  });
});

describe("isWithinReplyWindow", () => {
  const at = new Date("2026-12-01T10:00:00Z");
  it("allows Messenger replies only within 24 hours of the customer's last message", () => {
    expect(isWithinReplyWindow("messenger", new Date("2026-11-30T10:30:00Z"), at)).toBe(true);
    expect(isWithinReplyWindow("messenger", new Date("2026-11-30T09:30:00Z"), at)).toBe(false);
  });
  it("uses Zalo's 48 hour window", () => {
    expect(isWithinReplyWindow("zalo", new Date("2026-11-29T11:00:00Z"), at)).toBe(true);
  });
});
