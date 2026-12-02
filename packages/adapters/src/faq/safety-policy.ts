import type { HandoffReason, SafetyPolicy, SafetyVerdict } from "@inbox/core";
import { normalizeVi } from "../text";

interface Rule {
  reason: HandoffReason;
  /** Matched against lower-case text WITH accents (for words that collide without them). */
  accented?: RegExp;
  /** Matched against accent-free text (customers often type without diacritics). */
  plain?: RegExp;
}

/**
 * Handover rules for a skin clinic (from the clinic's design doc, Luồng 2): the bot never
 * answers complications, complaints, medical/drug questions, price bargaining or requests
 * for a person. Ordered by priority: a complication beats everything else.
 */
const RULES: Rule[] = [
  {
    reason: "complication",
    accented:
      /sưng|mưng mủ|chảy mủ|chảy máu|nhiễm trùng|dị ứng|bỏng|phỏng|rát|ngứa|nổi mẩn|mẩn đỏ|biến chứng|kích ứng|bị đau|đau quá|đau nhức|khiếu nại|phàn nàn|tệ quá|lừa đảo|hoàn tiền|bức xúc|thất vọng/,
    plain:
      /\b(sung do|sung tay|chay mu|mung mu|nhiem trung|di ung|bien chung|kich ung|khieu nai|phan nan|hoan tien|lua dao)\b/,
  },
  {
    reason: "medical",
    accented:
      /mang thai|có bầu|đang bầu|cho con bú|thuốc|kháng sinh|corticoid|bệnh|tiểu đường|huyết áp|chống chỉ định|tác dụng phụ|tiền sử|cơ địa sẹo lồi/,
    plain:
      /\b(mang thai|co bau|cho con bu|isotretinoin|roaccutane|acnotin|khang sinh|corticoid|tieu duong|huyet ap|chong chi dinh|tac dung phu)\b/,
  },
  {
    reason: "negotiation",
    accented: /bớt|giảm thêm|mặc cả|trả giá|\d+\s*(triệu|tr)\b/,
    plain: /\b(bot cho|bot gia|giam them|mac ca)\b/,
  },
  {
    reason: "human_requested",
    accented:
      /gặp (nhân viên|người|bác sĩ|quản lý|tư vấn viên)|người thật|gọi (lại )?cho (tôi|mình|em)/,
    plain:
      /\b(gap nhan vien|gap nguoi|nguoi that|nhan vien tu van|tu van vien|goi lai cho|goi cho (toi|minh|em)|noi chuyen voi nguoi)\b/,
  },
];

export class ClinicSafetyPolicy implements SafetyPolicy {
  assess(text: string): SafetyVerdict {
    const accented = text.toLowerCase().normalize("NFC");
    const plain = normalizeVi(text);
    for (const r of RULES) {
      if (r.accented?.test(accented) || r.plain?.test(plain)) {
        return { handoff: true, reason: r.reason };
      }
    }
    return { handoff: false };
  }
}
