import { describe, expect, it } from "vitest";
import { RuleBasedClassifier } from "../src/classifiers/rule-based-classifier";

const classifier = new RuleBasedClassifier();
const classify = (text: string) => classifier.classify({ text, channel: "zalo" });

describe("RuleBasedClassifier (Vietnamese keywords)", () => {
  it.each([
    ["Cho mình đặt 2 cái size M nhé", "order"],
    ["shop oi con hang mau do khong", "product_question"],
    ["Đơn hàng của mình giao tới đâu rồi shop?", "shipping"],
    ["Mình chuyển khoản rồi nhé, check giúp", "payment"],
    ["Hàng bị lỗi, rách hết rồi, quá thất vọng", "complaint"],
    ["Áo đẹp lắm, cảm ơn shop nhiều", "feedback"],
    ["Hello shop", "greeting"],
    ["Kiếm tiền online 10 triệu/ngày, click link bit.ly/abc", "spam"],
    ["hmm", "other"],
  ])("%s → %s", async (text, expected) => {
    expect((await classify(text)).category).toBe(expected);
  });

  it("works without diacritics", async () => {
    expect((await classify("hang bi loi, toi muon hoan tien")).category).toBe("complaint");
  });

  it("complaints are high priority and negative", async () => {
    const c = await classify("Giao sai hàng, tôi muốn trả hàng hoàn tiền ngay");
    expect(c.priority).toBe("high");
    expect(c.sentiment).toBe("negative");
    expect(c.source).toBe("rules");
  });
});
