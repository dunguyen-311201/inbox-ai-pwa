import { describe, expect, it } from "vitest";
import { Conversation } from "../src/domain/conversation";

const at = (min: number) => new Date(Date.UTC(2026, 11, 5, 2, min));

function conv() {
  const c = Conversation.open({
    id: "c1",
    channel: "messenger",
    customer: { externalId: "u1", displayName: "Lan" },
    openedAt: at(0),
  });
  c.receiveCustomerMessage({ id: "m1", text: "Da em bị sưng đỏ sau khi lăn kim", sentAt: at(0) });
  return c;
}

describe("Conversation handoff history (for SLA reports)", () => {
  it("records when a person takes over a handed-over conversation", () => {
    const c = conv();
    c.requestHuman("complication", at(1));
    c.reply(
      { id: "b1", text: "Dạ chuyên viên sẽ hỗ trợ bạn ngay ạ.", sentAt: at(1) },
      { by: "bot" },
    );
    expect(c.handoffHistory).toEqual([{ reason: "complication", at: at(1).toISOString() }]);

    c.reply({ id: "s1", text: "Chào bạn, mình là bác sĩ Hà.", sentAt: at(13) });
    expect(c.handoff).toBeNull();
    expect(c.handoffHistory).toEqual([
      { reason: "complication", at: at(1).toISOString(), resolvedAt: at(13).toISOString() },
    ]);
  });

  it("keeps every handover, and survives a snapshot round trip", () => {
    const c = conv();
    c.requestHuman("medical", at(1));
    c.reply({ id: "s1", text: "Dạ bạn gửi ảnh giúp mình nhé", sentAt: at(5) });
    c.receiveCustomerMessage({ id: "m2", text: "Mình muốn gặp người thật", sentAt: at(30) });
    c.requestHuman("human_requested", at(30));
    const copy = Conversation.fromSnapshot(JSON.parse(JSON.stringify(c.toSnapshot())));
    expect(copy.handoffHistory.map((h) => h.reason)).toEqual(["medical", "human_requested"]);
    expect(copy.handoffHistory[1]?.resolvedAt).toBeUndefined();
  });

  it("reads older snapshots that only stored the open handoff", () => {
    const snap = conv().toSnapshot();
    const copy = Conversation.fromSnapshot({
      ...snap,
      handoff: { reason: "negotiation", at: at(2).toISOString() },
    });
    expect(copy.handoffHistory).toEqual([{ reason: "negotiation", at: at(2).toISOString() }]);
  });
});
