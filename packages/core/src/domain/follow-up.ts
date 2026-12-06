import type { FaqTopic } from "./faq";

/** `faqId` of the bot's follow-up message ("still interested?"). */
export const FOLLOW_UP_MARKER = "__follow_up";

/** Answers that signal buying intent: worth a gentle follow-up if the customer goes quiet. */
export const FOLLOW_UP_TOPICS: readonly FaqTopic[] = [
  "pricing",
  "services",
  "promotion",
  "booking",
];

/** Next steps offered as buttons in the follow-up (only those present in the FAQ are shown). */
export const FOLLOW_UP_OFFERS = ["book-appointment", "free-skin-check", "current-promotion"];

export const FOLLOW_UP_TEXT =
  "Dạ Aura Clinic xin phép hỏi thăm ạ: bạn còn băn khoăn gì cần tư vấn thêm không? Nếu bạn muốn, mình đặt lịch để bác sĩ soi da và tư vấn trực tiếp cho bạn nhé.";

/** Markers such as `__clarify` and `__follow_up` are bot moves, not FAQ answers. */
export const isBotMarker = (faqId: string) => faqId.startsWith("__");
