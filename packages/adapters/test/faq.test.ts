import { FaqEntry, FaqKnowledgeBase } from "@inbox/core";
import { describe, expect, it, vi } from "vitest";
import {
  AURA_CLINIC_CONTEXT,
  AURA_CLINIC_FAQ,
  CachedFaqMatcher,
  ClinicSafetyPolicy,
  HybridFaqMatcher,
  InMemoryFaqStore,
  KeywordFaqMatcher,
  RedisAutoReplySettingsStore,
  RedisFaqStore,
  type RedisLike,
} from "../src";
import { LlmFaqMatcher } from "../src/llm";
import { FakeRedis } from "./fake-redis";

const entries = AURA_CLINIC_FAQ.map((p) => FaqEntry.create(p));
const byId = (id: string) => entries.find((e) => e.id === id);

describe("Aura Clinic sample FAQ", () => {
  it("is a valid knowledge base covering the topics customers ask about", () => {
    const kb = FaqKnowledgeBase.create(entries);
    expect(kb.entries.length).toBeGreaterThanOrEqual(20);
    const topics = new Set(entries.map((e) => e.topic));
    for (const t of ["booking", "pricing", "services", "aftercare", "promotion", "location"]) {
      expect(topics).toContain(t);
    }
  });

  it("ships mock clinic facts so every answer can be auto-sent in the demo", () => {
    const pending = entries.filter((e) => e.needsOwnerInput()).map((e) => e.id);
    expect(pending).toEqual([]);
    expect(AURA_CLINIC_CONTEXT).not.toMatch(/\[[A-ZĐ]/);
    expect(byId("address")?.link?.url).toMatch(/^https:\/\/www\.google\.com\/maps/);
  });
});

describe("KeywordFaqMatcher", () => {
  const m = new KeywordFaqMatcher();
  const match = (text: string) => m.match({ text, entries, version: "v1" });

  it("matches Vietnamese questions with or without diacritics", async () => {
    expect((await match("Phòng khám mở cửa mấy giờ vậy ạ?"))?.entryId).toBe("opening-hours");
    expect((await match("may gio mo cua vay shop"))?.entryId).toBe("opening-hours");
    expect((await match("phong kham o dau the"))?.entryId).toBe("address");
    expect((await match("có chỗ đậu xe máy không"))?.entryId).toBe("parking");
    expect((await match("muốn đổi lịch hẹn sang thứ 7"))?.entryId).toBe("reschedule");
  });

  it("is confident on a close paraphrase and not on chit-chat", async () => {
    expect((await match("mấy giờ mở cửa"))?.confidence ?? 0).toBeGreaterThanOrEqual(0.8);
    const chat = await match("hôm nay trời đẹp quá");
    expect(chat === null || chat.confidence < 0.4).toBe(true);
  });
});

class CountingMatcher {
  calls = 0;
  constructor(
    private readonly out: { entryId: string; confidence: number; source: string } | null,
  ) {}
  async match() {
    this.calls++;
    return this.out;
  }
}

class RecordingRedis extends FakeRedis {
  log: string[][] = [];
  override async cmd<T>(...args: (string | number)[]): Promise<T> {
    this.log.push(args.map(String));
    return super.cmd<T>(...args);
  }
}

describe("CachedFaqMatcher (Redis answer cache)", () => {
  it("answers a repeated question from cache, ignoring case, accents and punctuation", async () => {
    const inner = new CountingMatcher({ entryId: "address", confidence: 0.82, source: "ai" });
    const redis = new RecordingRedis();
    const m = new CachedFaqMatcher(inner, redis, { ttlSeconds: 3600 });
    const first = await m.match({ text: "Phòng khám ở đâu ạ?", entries, version: "v1" });
    const again = await m.match({ text: "  phong kham o DAU a ", entries, version: "v1" });
    expect(first).toEqual({ entryId: "address", confidence: 0.82, source: "ai" });
    expect(again).toEqual({ entryId: "address", confidence: 0.82, source: "cache" });
    expect(inner.calls).toBe(1);
    expect(redis.log.find((c) => c[0] === "SET")).toContain("EX");
  });

  it("misses after the FAQ changes (new version) and caches 'no match' briefly", async () => {
    const inner = new CountingMatcher(null);
    const redis = new RecordingRedis();
    const m = new CachedFaqMatcher(inner, redis, { ttlSeconds: 3600, missTtlSeconds: 300 });
    await m.match({ text: "abc", entries, version: "v1" });
    await m.match({ text: "abc", entries, version: "v1" });
    expect(inner.calls).toBe(1);
    await m.match({ text: "abc", entries, version: "v2" });
    expect(inner.calls).toBe(2);
    expect(redis.log.filter((c) => c[0] === "SET").at(-1)).toContain("300");
  });

  it("still answers when Redis is down", async () => {
    const broken: RedisLike = { cmd: async () => Promise.reject(new Error("redis down")) };
    const inner = new CountingMatcher({ entryId: "address", confidence: 0.9, source: "keyword" });
    const m = new CachedFaqMatcher(inner, broken);
    expect(await m.match({ text: "x", entries, version: "v1" })).toMatchObject({
      entryId: "address",
    });
  });
});

describe("Address script", () => {
  it("answers 'chỉ đường' / 'google map' with the address entry and a map button", async () => {
    const m = new KeywordFaqMatcher();
    for (const text of ["chỉ đường tới phòng khám", "gửi mình google map", "đường đi tới clinic"]) {
      expect((await m.match({ text, entries, version: "v1" }))?.entryId, text).toBe("address");
    }
    expect(byId("address")?.link?.title).toBe("Xem bản đồ");
  });

  it("returns the closest alternatives so the bot can ask back", async () => {
    const r = await new KeywordFaqMatcher().match({
      text: "giá dịch vụ",
      entries,
      version: "v1",
    });
    expect(r?.alternatives?.length ?? 0).toBeGreaterThanOrEqual(2);
    expect(new Set(r?.alternatives?.map((a) => a.entryId)).size).toBe(r?.alternatives?.length);
  });
});

describe("Greeting / menu", () => {
  it("greets 'Hi' and 'có ai hỗ trợ không' with a ready-to-send menu of common questions", async () => {
    const m = new KeywordFaqMatcher();
    for (const text of ["Hi", "xin chào ạ", "Có ai hỗ trợ tôi không", "alo shop"]) {
      const r = await m.match({ text, entries, version: "v1" });
      expect(r?.entryId, text).toBe("greeting");
      expect(r?.confidence ?? 0, text).toBeGreaterThanOrEqual(0.75);
    }
    expect(byId("greeting")?.needsOwnerInput()).toBe(false);
    expect(byId("greeting")?.followUps.length).toBeGreaterThanOrEqual(3);
  });
});

describe("HybridFaqMatcher", () => {
  it("gives up on a slow LLM and answers from keywords", async () => {
    const slow = { match: () => new Promise<never>(() => {}) };
    const onError = vi.fn();
    const m = new HybridFaqMatcher(new KeywordFaqMatcher(), slow, { aiTimeoutMs: 50, onError });
    const started = Date.now();
    await m.match({ text: "quẹt thẻ visa được hông", entries, version: "v1" });
    expect(Date.now() - started).toBeLessThan(1000);
    expect(onError).toHaveBeenCalled();
  });

  it("skips the LLM when keywords are already confident", async () => {
    const ai = new CountingMatcher({ entryId: "parking", confidence: 0.9, source: "ai" });
    const m = new HybridFaqMatcher(new KeywordFaqMatcher(), ai);
    expect((await m.match({ text: "mấy giờ mở cửa", entries, version: "v1" }))?.entryId).toBe(
      "opening-hours",
    );
    expect(ai.calls).toBe(0);
  });

  it("asks the LLM for paraphrases and falls back to keywords if it fails", async () => {
    const ai = new CountingMatcher({ entryId: "payment", confidence: 0.88, source: "ai" });
    const m = new HybridFaqMatcher(new KeywordFaqMatcher(), ai);
    const r = await m.match({ text: "quẹt thẻ visa được hông", entries, version: "v1" });
    expect(r).toMatchObject({ entryId: "payment", source: "ai" });
    expect(ai.calls).toBe(1);

    const onError = vi.fn();
    const failing = new HybridFaqMatcher(
      new KeywordFaqMatcher(),
      { match: async () => Promise.reject(new Error("429")) },
      { onError },
    );
    const kw = await failing.match({ text: "phong kham o dau", entries, version: "v1" });
    expect(kw?.entryId).toBe("address");
  });
});

describe("LlmFaqMatcher", () => {
  it("lets the model pick an FAQ id from the list, rejecting unknown ids", async () => {
    const llm = { generateJson: vi.fn(async () => ({ faqId: "payment", confidence: 0.9 })) };
    const m = new LlmFaqMatcher(llm);
    expect(await m.match({ text: "trả góp được không", entries, version: "v1" })).toEqual({
      entryId: "payment",
      confidence: 0.9,
      source: "ai",
    });
    const req = llm.generateJson.mock.calls[0] as unknown as [{ user: string; system: string }];
    expect(req[0].user).toContain("payment");
    expect(req[0].system).toMatch(/không chẩn đoán|không trả lời/i);

    llm.generateJson.mockResolvedValueOnce({ faqId: "made-up", confidence: 1 });
    expect(await m.match({ text: "x", entries, version: "v1" })).toBeNull();
    llm.generateJson.mockResolvedValueOnce({ faqId: "none", confidence: 0.2 });
    expect(await m.match({ text: "x", entries, version: "v1" })).toBeNull();
  });
});

describe("ClinicSafetyPolicy (handover rules)", () => {
  const p = new ClinicSafetyPolicy();
  it.each([
    ["Sau khi laser mặt em bị sưng đỏ và chảy mủ", "complication"],
    ["dịch vụ tệ quá, tôi muốn khiếu nại", "complication"],
    ["Em đang mang thai có làm peel được không", "medical"],
    ["đang uống isotretinoin thì có trị mụn được không", "medical"],
    ["gói 30 triệu bớt cho em 5 triệu nha", "negotiation"],
    ["cho mình gặp nhân viên tư vấn", "human_requested"],
  ])("hands over %s", (text, reason) => {
    expect(p.assess(text)).toEqual({ handoff: true, reason });
  });

  it("lets ordinary questions through", () => {
    expect(p.assess("mấy giờ mở cửa ạ")).toEqual({ handoff: false });
    expect(p.assess("giá trị mụn bao nhiêu")).toEqual({ handoff: false });
  });
});

describe("FAQ stores", () => {
  it("seeds Redis from the sample FAQ, and bumps the version on every edit", async () => {
    const store = new RedisFaqStore(new FakeRedis(), AURA_CLINIC_FAQ);
    const first = await store.load();
    expect(first.kb.entries.length).toBe(AURA_CLINIC_FAQ.length);
    const one = entries.slice(0, 1).map((e) => FaqEntry.create({ ...e.toJSON(), followUps: [] }));
    const { version } = await store.replace(one);
    expect(version).not.toBe(first.version);
    const after = await store.load();
    expect(after.kb.entries.map((e) => e.id)).toEqual([one[0]?.id]);
    expect(after.version).toBe(version);
  });

  it("works in memory too", async () => {
    const store = new InMemoryFaqStore(AURA_CLINIC_FAQ);
    const v1 = (await store.load()).version;
    await store.replace(
      entries.slice(0, 2).map((e) => FaqEntry.create({ ...e.toJSON(), followUps: [] })),
    );
    expect((await store.load()).version).not.toBe(v1);
  });
});

describe("RedisAutoReplySettingsStore", () => {
  it("falls back to defaults and persists changes", async () => {
    const s = new RedisAutoReplySettingsStore(new FakeRedis(), {
      enabled: false,
      threshold: 0.75,
      handoffMessage: "Dạ chờ chút ạ",
    });
    expect(await s.get()).toEqual({
      enabled: false,
      threshold: 0.75,
      handoffMessage: "Dạ chờ chút ạ",
    });
    await s.save({ enabled: true, threshold: 0.8, handoffMessage: "" });
    expect((await s.get()).enabled).toBe(true);
  });
});
