import {
  type Category,
  type ReplySuggester,
  ReplySuggestion,
  type SuggestInput,
  type Tone,
} from "@inbox/core";

type Templates = Record<Tone, (name: string) => string>;

const TEMPLATES: Record<Category, Templates> = {
  order: {
    friendly: (n) =>
      `Dạ shop cảm ơn ${n} nhiều ạ! ${n} gửi giúp shop tên, SĐT và địa chỉ nhận hàng để shop lên đơn liền nha 💕`,
    formal: (n) =>
      `Cảm ơn ${n} đã đặt hàng. Quý khách vui lòng cung cấp họ tên, số điện thoại và địa chỉ nhận hàng để chúng tôi xác nhận đơn.`,
    concise: () => "Dạ bạn gửi tên + SĐT + địa chỉ để shop chốt đơn nhé!",
  },
  product_question: {
    friendly: (n) =>
      `Dạ chào ${n} ạ! Mẫu này shop còn hàng đủ size nha. ${n} cho shop xin chiều cao cân nặng để shop tư vấn size chuẩn nhất nhé 😊`,
    formal: (n) =>
      `Chào ${n}, sản phẩm hiện vẫn còn hàng. Quý khách vui lòng cho biết thêm nhu cầu để chúng tôi tư vấn chính xác.`,
    concise: () => "Dạ mẫu này còn hàng ạ, bạn cần size/màu nào ạ?",
  },
  shipping: {
    friendly: (n) =>
      `Dạ ${n} ơi, shop kiểm tra đơn ngay đây ạ! ${n} đợi shop xíu, shop báo tình trạng giao hàng liền nha 🚚`,
    formal: (n) =>
      `Chào ${n}, chúng tôi đang kiểm tra tình trạng vận chuyển đơn hàng và sẽ phản hồi trong thời gian sớm nhất.`,
    concise: () => "Dạ shop check mã vận đơn và báo bạn ngay ạ!",
  },
  payment: {
    friendly: (n) =>
      `Dạ shop cảm ơn ${n} ạ! Shop kiểm tra giao dịch và xác nhận cho ${n} trong ít phút nữa nha 💳`,
    formal: (n) =>
      `Cảm ơn ${n}. Chúng tôi sẽ đối soát giao dịch và xác nhận thanh toán trong thời gian sớm nhất.`,
    concise: () => "Dạ shop nhận được thông tin, đang kiểm tra giao dịch ạ!",
  },
  complaint: {
    friendly: (n) =>
      `Dạ shop thành thật xin lỗi ${n} vì trải nghiệm chưa tốt ạ 🙏 ${n} gửi giúp shop vài hình ảnh sản phẩm, shop xử lý đổi trả/hoàn tiền ngay cho mình nha.`,
    formal: (n) =>
      `Chúng tôi chân thành xin lỗi ${n} về sự cố này. Quý khách vui lòng gửi hình ảnh và mã đơn hàng, bộ phận CSKH sẽ xử lý đổi trả hoặc hoàn tiền trong 24 giờ.`,
    concise: () => "Shop xin lỗi bạn ạ. Bạn gửi ảnh + mã đơn, shop đổi/hoàn tiền ngay nhé.",
  },
  feedback: {
    friendly: (n) =>
      `Huhu shop cảm ơn ${n} nhiều lắm luôn ạ 🥰 Lần sau ${n} ghé shop, shop gửi tặng mã giảm giá nha!`,
    formal: (n) =>
      `Cảm ơn ${n} đã tin tưởng và phản hồi tích cực. Chúng tôi rất vui được phục vụ quý khách.`,
    concise: () => "Dạ shop cảm ơn bạn nhiều ạ ❤️",
  },
  greeting: {
    friendly: (n) => `Dạ shop chào ${n} ạ! ${n} cần shop hỗ trợ gì nè? 😊`,
    formal: (n) => `Xin chào ${n}, chúng tôi có thể hỗ trợ gì cho quý khách?`,
    concise: () => "Dạ chào bạn, shop hỗ trợ gì được ạ?",
  },
  spam: {
    friendly: () => "Dạ shop cảm ơn, hiện shop chưa có nhu cầu ạ.",
    formal: () => "Cảm ơn, chúng tôi hiện không có nhu cầu.",
    concise: () => "Shop không có nhu cầu ạ.",
  },
  other: {
    friendly: (n) =>
      `Dạ shop chào ${n} ạ! ${n} nói rõ hơn giúp shop để shop hỗ trợ tốt nhất nha 😊`,
    formal: (n) => `Chào ${n}, quý khách vui lòng cung cấp thêm thông tin để chúng tôi hỗ trợ.`,
    concise: () => "Dạ bạn cần shop hỗ trợ gì ạ?",
  },
};

/** Offline reply drafts. Demo mode and fallback when Claude is unavailable. */
export class TemplateReplySuggester implements ReplySuggester {
  async suggest({ customer, classification }: SuggestInput): Promise<ReplySuggestion[]> {
    const templates = TEMPLATES[classification?.category ?? "other"];
    const name = customer.displayName.split(" ").at(-1) || "bạn";
    return (["friendly", "formal", "concise"] as const).map((tone) =>
      ReplySuggestion.create({ text: templates[tone](name), tone }),
    );
  }
}
