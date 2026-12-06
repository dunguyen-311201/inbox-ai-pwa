import { Conversation, FOLLOW_UP_MARKER } from "@inbox/core";

/** Vietnam time (UTC+7) on 2026-12-05. */
export const vn = (hh: number, mm = 0) => new Date(Date.UTC(2026, 11, 5, hh - 7, mm));

/** One busy clinic day: answered prices, a follow-up that converts, handovers. */
export function sampleConversations() {
  const lan = Conversation.open({
    id: "c-lan",
    channel: "messenger",
    customer: { externalId: "u-lan", displayName: "Lan" },
    openedAt: vn(9),
  });
  lan.receiveCustomerMessage({ id: "l1", text: "Bảng giá trị mụn?", sentAt: vn(9) });
  lan.reply({ id: "l2", text: "Giá…", sentAt: vn(9, 1) }, { by: "bot", faqId: "price-list" });
  lan.reply(
    { id: "l3", text: "Hỏi thăm", sentAt: vn(12, 1) },
    { by: "bot", faqId: FOLLOW_UP_MARKER },
  );
  lan.receiveCustomerMessage({ id: "l4", text: "Cho mình đặt lịch", sentAt: vn(12, 30) });
  lan.reply(
    { id: "l5", text: "Đặt lịch…", sentAt: vn(12, 31) },
    { by: "bot", faqId: "book-appointment" },
  );

  const minh = Conversation.open({
    id: "c-minh",
    channel: "zalo",
    customer: { externalId: "u-minh", displayName: "Minh" },
    openedAt: vn(10),
  });
  minh.receiveCustomerMessage({ id: "m1", text: "Da bị sưng sau laser", sentAt: vn(10) });
  minh.requestHuman("complication", vn(10));
  minh.reply({ id: "m2", text: "Dạ chuyên viên…", sentAt: vn(10) }, { by: "bot" });
  minh.reply({ id: "m3", text: "Bác sĩ đây ạ", sentAt: vn(10, 12) });

  const hoa = Conversation.open({
    id: "c-hoa",
    channel: "messenger",
    customer: { externalId: "u-hoa", displayName: "Hoa" },
    openedAt: vn(-5),
  });
  hoa.receiveCustomerMessage({ id: "h1", text: "Giá triệt lông?", sentAt: vn(-5) });
  hoa.reply({ id: "h2", text: "Giá…", sentAt: vn(-5, 1) }, { by: "bot", faqId: "price-list" });
  hoa.receiveCustomerMessage({ id: "h3", text: "Bớt cho mình 30% nhé", sentAt: vn(20) });
  hoa.requestHuman("negotiation", vn(20));

  const quiet = Conversation.open({
    id: "c-quiet",
    channel: "messenger",
    customer: { externalId: "u-q", displayName: "Quiet" },
    openedAt: vn(8),
  });
  quiet.receiveCustomerMessage({ id: "q1", text: "Có trị nám không?", sentAt: vn(8) });
  quiet.reply({ id: "q2", text: "Có ạ", sentAt: vn(8, 1) }, { by: "bot", faqId: "melasma" });
  quiet.reply(
    { id: "q3", text: "Hỏi thăm", sentAt: vn(11, 1) },
    { by: "bot", faqId: FOLLOW_UP_MARKER },
  );
  return [lan, minh, hoa, quiet];
}
