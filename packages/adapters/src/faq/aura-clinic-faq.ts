import type { FaqEntryProps } from "@inbox/core";

/**
 * Sample FAQ for a dermatology / aesthetic clinic ("Aura Clinic"), following the clinic's
 * design doc (Luồng 2: AI answers only from clinic-approved content, never diagnoses).
 *
 * Every clinic-specific fact (prices, address, hours, promotions, doctors) is a `[[...]]`
 * placeholder: the bot never auto-sends an answer that still has one, it only offers it to
 * staff as a suggestion. Fill them in from the app (Chatbot FAQ) or with PUT /api/faq.
 */
/** Default business context for AI reply suggestions (BUSINESS_CONTEXT / app settings). */
export const AURA_CLINIC_CONTEXT =
  'Aura Clinic, phòng khám da liễu – thẩm mỹ tại [ĐỊA CHỈ], Quận 7, TP.HCM. Mở cửa [GIỜ MỞ CỬA]. Dịch vụ: trị mụn, trị nám/tàn nhang, triệt lông, [DỊCH VỤ KHÁC]. Liệu trình do bác sĩ chỉ định sau buổi soi da [MIỄN PHÍ / GIÁ]. Không chẩn đoán, không hứa hẹn kết quả qua tin nhắn; câu hỏi về triệu chứng, thuốc, biến chứng thì mời khách gặp bác sĩ. Thanh toán: [TIỀN MẶT, CHUYỂN KHOẢN, THẺ, TRẢ GÓP]. Xưng "Aura Clinic", gọi khách là "bạn", lịch sự, có "dạ/ạ".';

export const AURA_CLINIC_FAQ: FaqEntryProps[] = [
  // ---- Chào / menu ----
  {
    id: "greeting",
    topic: "booking",
    question: "Xin chào, có ai hỗ trợ không?",
    variants: [
      "hi",
      "hello",
      "chào",
      "xin chào",
      "chào shop",
      "alo",
      "có ai không",
      "có ai hỗ trợ",
      "hỗ trợ tôi",
      "cần tư vấn",
      "tư vấn giúp",
      "shop ơi",
      "ad ơi",
    ],
    answer:
      "Dạ Aura Clinic xin chào bạn ạ! Bạn cần tư vấn về đặt lịch, bảng giá, dịch vụ hay địa chỉ phòng khám? Bạn chọn nhanh bên dưới hoặc nhắn câu hỏi, bên mình hỗ trợ ngay ạ.",
    quickLabel: "Bắt đầu",
    followUps: ["book-appointment", "price-list", "services-list", "address"],
  },
  // ---- Đặt lịch ----
  {
    id: "book-appointment",
    topic: "booking",
    question: "Làm sao để đặt lịch?",
    variants: ["đặt lịch", "đặt hẹn", "book lịch", "muốn đặt lịch", "đăng ký lịch", "lấy lịch"],
    answer:
      "Dạ bạn chỉ cần nhắn cho Aura Clinic: họ tên, số điện thoại, dịch vụ quan tâm và khung giờ mong muốn. Bên mình sẽ kiểm tra lịch trống của bác sĩ/KTV và gửi xác nhận cho bạn qua tin nhắn ạ.",
    quickLabel: "Đặt lịch",
    followUps: ["free-skin-check", "opening-hours", "deposit"],
  },
  {
    id: "reschedule",
    topic: "booking",
    question: "Tôi muốn đổi lịch hẹn thì làm sao?",
    variants: ["đổi lịch", "dời lịch", "đổi lịch hẹn", "đổi giờ hẹn", "lùi lịch", "chuyển lịch"],
    answer:
      "Dạ bạn nhắn giúp Aura Clinic ngày giờ đã đặt và khung giờ mới mong muốn nhé. Bên mình sẽ kiểm tra lịch trống và xác nhận lại cho bạn. Bạn báo trước ít nhất vài giờ để bên mình giữ chỗ tốt nhất ạ.",
    quickLabel: "Đổi lịch",
    followUps: ["cancel-appointment", "opening-hours"],
  },
  {
    id: "cancel-appointment",
    topic: "booking",
    question: "Tôi muốn hủy lịch hẹn",
    variants: ["hủy lịch", "huỷ lịch", "hủy hẹn", "không đến được", "bận không đi được"],
    answer:
      "Dạ bạn nhắn giúp Aura Clinic họ tên và ngày giờ đã đặt, bên mình sẽ hủy lịch cho bạn. Khi nào bạn sắp xếp được thời gian, chỉ cần nhắn lại để đặt lịch mới ạ.",
    quickLabel: "Hủy lịch",
    followUps: ["reschedule", "deposit"],
  },
  {
    id: "free-skin-check",
    topic: "booking",
    question: "Có soi da, khám da miễn phí không?",
    variants: ["soi da", "khám da", "soi da miễn phí", "tư vấn miễn phí", "kiểm tra da"],
    answer:
      "Dạ Aura Clinic có buổi soi da và tư vấn cùng bác sĩ để đánh giá tình trạng da trước khi chọn liệu trình. Chi phí buổi soi da: [[MIỄN PHÍ / GIÁ SOI DA]]. Bạn muốn đặt lịch soi da khung giờ nào ạ?",
    quickLabel: "Soi da miễn phí",
    followUps: ["book-appointment", "services-list"],
  },
  {
    id: "deposit",
    topic: "booking",
    question: "Đặt lịch có cần đặt cọc không?",
    variants: ["đặt cọc", "cọc trước", "phải cọc", "tiền cọc"],
    answer:
      "Dạ phần lớn dịch vụ không cần đặt cọc. Riêng [[DỊCH VỤ CẦN CỌC]] bên mình nhận cọc [[SỐ TIỀN CỌC]] để giữ lịch, khoản cọc được trừ vào chi phí khi bạn đến ạ.",
    quickLabel: "Đặt cọc",
    followUps: ["payment", "cancel-appointment"],
  },
  {
    id: "walk-in",
    topic: "booking",
    question: "Đến trực tiếp không hẹn trước được không?",
    variants: ["đến trực tiếp", "không cần hẹn", "ghé luôn", "qua liền", "walk in"],
    answer:
      "Dạ bạn vẫn có thể ghé trực tiếp, nhưng nên nhắn đặt lịch trước để bác sĩ/KTV sắp xếp và bạn không phải chờ lâu ạ.",
    quickLabel: "Đến không hẹn",
    followUps: ["book-appointment", "opening-hours"],
  },
  // ---- Giá ----
  {
    id: "price-list",
    topic: "pricing",
    question: "Bảng giá dịch vụ như thế nào?",
    variants: ["bảng giá", "giá bao nhiêu", "bao nhiêu tiền", "chi phí", "giá cả", "hết bao nhiêu"],
    answer:
      "Dạ bảng giá tham khảo của Aura Clinic: [[BẢNG GIÁ TÓM TẮT]]. Chi phí chính xác phụ thuộc tình trạng da và số buổi, bác sĩ sẽ báo cụ thể sau buổi soi da ạ.",
    quickLabel: "Bảng giá",
    followUps: ["free-skin-check", "current-promotion", "payment"],
  },
  {
    id: "price-acne",
    topic: "pricing",
    question: "Trị mụn giá bao nhiêu?",
    variants: ["giá trị mụn", "trị mụn bao nhiêu", "chi phí trị mụn", "liệu trình mụn giá"],
    answer:
      "Dạ liệu trình trị mụn tại Aura Clinic từ [[GIÁ TRỊ MỤN]]/buổi, gói [[SỐ BUỔI]] buổi giá [[GIÁ GÓI]]. Bác sĩ sẽ tư vấn số buổi phù hợp sau khi soi da ạ.",
    quickLabel: "Giá trị mụn",
    followUps: ["acne-treatment", "free-skin-check", "current-promotion"],
  },
  // ---- Dịch vụ ----
  {
    id: "services-list",
    topic: "services",
    question: "Phòng khám có những dịch vụ gì?",
    variants: ["dịch vụ gì", "có những dịch vụ", "làm những gì", "danh sách dịch vụ", "có làm"],
    answer:
      "Dạ Aura Clinic có các nhóm dịch vụ: [[DANH MỤC DỊCH VỤ]]. Bạn đang quan tâm vấn đề da nào để bên mình tư vấn kỹ hơn ạ?",
    quickLabel: "Dịch vụ",
    followUps: ["acne-treatment", "melasma", "hair-removal"],
  },
  {
    id: "acne-treatment",
    topic: "services",
    question: "Phòng khám có trị mụn không?",
    variants: ["trị mụn", "điều trị mụn", "mụn ẩn", "mụn viêm", "mụn đầu đen", "lấy nhân mụn"],
    answer:
      "Dạ có ạ. Liệu trình trị mụn được bác sĩ chỉ định sau khi soi da, gồm làm sạch, lấy nhân mụn chuẩn y khoa và các bước phù hợp tình trạng da của bạn. Bác sĩ sẽ tư vấn trực tiếp, bên mình không hứa hẹn kết quả khi chưa thăm khám ạ.",
    quickLabel: "Trị mụn",
    followUps: ["price-acne", "session-count", "free-skin-check"],
  },
  {
    id: "melasma",
    topic: "services",
    question: "Phòng khám có điều trị nám, tàn nhang không?",
    variants: ["trị nám", "nám", "tàn nhang", "đốm nâu", "thâm nám", "sạm da"],
    answer:
      "Dạ có ạ. Nám và tàn nhang cần bác sĩ soi da để xác định loại và độ sâu trước khi chọn phương pháp. Bạn đặt lịch soi da để được tư vấn lộ trình phù hợp nhé ạ.",
    quickLabel: "Trị nám",
    followUps: ["free-skin-check", "session-count", "price-list"],
  },
  {
    id: "hair-removal",
    topic: "services",
    question: "Phòng khám có triệt lông không?",
    variants: ["triệt lông", "wax lông", "triệt lông nách", "triệt lông chân", "laser triệt lông"],
    answer:
      "Dạ Aura Clinic có triệt lông bằng [[CÔNG NGHỆ TRIỆT LÔNG]], các vùng: [[VÙNG TRIỆT LÔNG]]. Giá theo vùng: [[GIÁ TRIỆT LÔNG]] ạ.",
    quickLabel: "Triệt lông",
    followUps: ["session-count", "current-promotion"],
  },
  {
    id: "session-count",
    topic: "services",
    question: "Liệu trình cần bao nhiêu buổi, bao lâu thấy hiệu quả?",
    variants: [
      "bao nhiêu buổi",
      "mấy buổi",
      "bao lâu thì hết",
      "bao lâu thấy hiệu quả",
      "liệu trình bao lâu",
    ],
    answer:
      "Dạ số buổi và thời gian thấy thay đổi tùy tình trạng da và cơ địa mỗi người, nên bác sĩ chỉ đưa lộ trình cụ thể sau khi soi da. Mỗi gói liệu trình có lịch buổi rõ ràng và bên mình sẽ nhắc lịch từng buổi cho bạn ạ.",
    quickLabel: "Số buổi",
    followUps: ["free-skin-check", "book-appointment"],
  },
  {
    id: "doctors",
    topic: "services",
    question: "Ai là người trực tiếp điều trị, có bác sĩ không?",
    variants: ["bác sĩ", "ai làm", "có chứng chỉ", "giấy phép", "chuyên môn", "kỹ thuật viên"],
    answer:
      "Dạ các liệu trình tại Aura Clinic do bác sĩ chỉ định và theo dõi; đội ngũ: [[BÁC SĨ & CHỨNG CHỈ]]. Giấy phép hoạt động: [[SỐ GIẤY PHÉP]] ạ.",
    quickLabel: "Bác sĩ",
    followUps: ["free-skin-check", "warranty"],
  },
  // ---- Chăm sóc sau điều trị ----
  {
    id: "aftercare-general",
    topic: "aftercare",
    question: "Sau khi làm dịch vụ cần chăm sóc da thế nào?",
    variants: ["chăm sóc sau", "sau khi làm", "kiêng gì", "cần lưu ý gì", "chăm sóc tại nhà"],
    answer:
      "Dạ sau mỗi buổi, Aura Clinic sẽ gửi bạn hướng dẫn chăm sóc tại nhà theo đúng dịch vụ đã làm (do bác sĩ duyệt): [[HƯỚNG DẪN CHUNG]]. Nếu da có dấu hiệu bất thường, bạn nhắn ngay để bác sĩ hỗ trợ ạ.",
    quickLabel: "Chăm sóc sau",
    followUps: ["makeup-after", "sun-protection"],
  },
  {
    id: "makeup-after",
    topic: "aftercare",
    question: "Sau khi làm bao lâu thì trang điểm được?",
    variants: ["trang điểm", "makeup", "đánh phấn", "bôi kem", "rửa mặt"],
    answer:
      "Dạ thời gian có thể trang điểm lại phụ thuộc dịch vụ bạn đã làm: [[THỜI GIAN THEO DỊCH VỤ]]. Bạn cho bên mình biết bạn vừa làm dịch vụ nào để hướng dẫn chính xác nhé ạ.",
    quickLabel: "Trang điểm",
    followUps: ["aftercare-general", "sun-protection"],
  },
  {
    id: "sun-protection",
    topic: "aftercare",
    question: "Có cần chống nắng sau điều trị không?",
    variants: ["chống nắng", "kem chống nắng", "đi nắng", "ra nắng"],
    answer:
      "Dạ có ạ. Chống nắng kỹ là bước quan trọng sau hầu hết các liệu trình da: che chắn khi ra ngoài và dùng kem chống nắng theo hướng dẫn của bác sĩ. Sản phẩm phù hợp: [[SẢN PHẨM GỢI Ý]] ạ.",
    quickLabel: "Chống nắng",
    followUps: ["aftercare-general", "makeup-after"],
  },
  // ---- Ưu đãi ----
  {
    id: "current-promotion",
    topic: "promotion",
    question: "Đang có chương trình khuyến mãi nào không?",
    variants: ["khuyến mãi", "ưu đãi", "giảm giá", "sale", "chương trình", "voucher"],
    answer: "Dạ chương trình ưu đãi đang áp dụng: [[ƯU ĐÃI TUẦN NÀY]]. Thời hạn: [[HẠN ƯU ĐÃI]] ạ.",
    quickLabel: "Ưu đãi",
    followUps: ["first-visit-offer", "referral", "book-appointment"],
  },
  {
    id: "first-visit-offer",
    topic: "promotion",
    question: "Khách mới lần đầu có ưu đãi không?",
    variants: ["lần đầu", "khách mới", "buổi đầu", "trải nghiệm"],
    answer: "Dạ khách lần đầu đến Aura Clinic được: [[ƯU ĐÃI KHÁCH MỚI]] ạ.",
    quickLabel: "Ưu đãi lần đầu",
    followUps: ["book-appointment", "free-skin-check"],
  },
  {
    id: "referral",
    topic: "promotion",
    question: "Giới thiệu bạn bè có được ưu đãi không?",
    variants: ["giới thiệu bạn", "rủ bạn", "mã giới thiệu", "đi cùng bạn"],
    answer:
      "Dạ có ạ. Khi bạn giới thiệu bạn bè, cả bạn và người được giới thiệu đều nhận ưu đãi: [[ƯU ĐÃI GIỚI THIỆU]]. Bên mình sẽ gửi mã giới thiệu riêng cho bạn ạ.",
    quickLabel: "Giới thiệu bạn",
    followUps: ["membership", "current-promotion"],
  },
  {
    id: "membership",
    topic: "promotion",
    question: "Có thẻ thành viên, tích điểm không?",
    variants: ["thẻ thành viên", "tích điểm", "thành viên", "hạng thẻ", "vip"],
    answer: "Dạ Aura Clinic có chương trình thành viên: [[HẠNG THẺ & QUYỀN LỢI]] ạ.",
    quickLabel: "Thẻ thành viên",
    followUps: ["referral", "current-promotion"],
  },
  // ---- Địa chỉ & giờ ----
  {
    id: "address",
    topic: "location",
    question: "Phòng khám ở đâu?",
    variants: [
      "địa chỉ",
      "ở đâu",
      "chỗ nào",
      "đường nào",
      "chỉ đường",
      "đường đi",
      "vị trí",
      "bản đồ",
      "map",
      "google map",
      "định vị",
    ],
    answer:
      'Dạ Aura Clinic ở [[ĐỊA CHỈ]] ([[MỐC DỄ TÌM, VD: GẦN NGÃ TƯ…]]). Bạn bấm "Xem bản đồ" để mở Google Maps chỉ đường nhé ạ.',
    quickLabel: "Địa chỉ",
    followUps: ["opening-hours", "parking", "book-appointment", "branches"],
    link: { title: "Xem bản đồ", url: "[[LINK GOOGLE MAPS]]" },
  },
  {
    id: "opening-hours",
    topic: "location",
    question: "Phòng khám mở cửa mấy giờ?",
    variants: [
      "mấy giờ mở cửa",
      "giờ mở cửa",
      "giờ làm việc",
      "mấy giờ đóng cửa",
      "chủ nhật có làm",
    ],
    answer: "Dạ Aura Clinic mở cửa [[GIỜ MỞ CỬA]], kể cả [[NGÀY CUỐI TUẦN / LỄ]] ạ.",
    quickLabel: "Giờ mở cửa",
    followUps: ["address", "book-appointment"],
  },
  {
    id: "parking",
    topic: "location",
    question: "Có chỗ gửi xe không?",
    variants: ["gửi xe", "đậu xe", "đỗ xe", "chỗ để xe", "giữ xe", "ô tô"],
    answer: "Dạ Aura Clinic có chỗ gửi xe: [[CHỖ GỬI XE MÁY / Ô TÔ]] ạ.",
    quickLabel: "Gửi xe",
    followUps: ["address", "opening-hours"],
  },
  {
    id: "branches",
    topic: "location",
    question: "Phòng khám có bao nhiêu chi nhánh?",
    variants: ["chi nhánh", "cơ sở", "cơ sở gần", "chi nhánh khác"],
    answer: "Dạ Aura Clinic hiện có: [[DANH SÁCH CHI NHÁNH]] ạ.",
    quickLabel: "Chi nhánh",
    followUps: ["address", "opening-hours"],
  },
  // ---- Thanh toán & chính sách ----
  {
    id: "payment",
    topic: "payment",
    question: "Thanh toán bằng hình thức nào?",
    variants: ["thanh toán", "chuyển khoản", "tiền mặt", "trả góp", "thẻ tín dụng"],
    answer: "Dạ Aura Clinic nhận: [[HÌNH THỨC THANH TOÁN]]. Trả góp: [[CHÍNH SÁCH TRẢ GÓP]] ạ.",
    quickLabel: "Thanh toán",
    followUps: ["deposit", "price-list"],
  },
  {
    id: "warranty",
    topic: "policy",
    question: "Có bảo hành liệu trình không?",
    variants: ["bảo hành", "cam kết", "không hiệu quả", "hoàn phí"],
    answer: "Dạ chính sách bảo hành của Aura Clinic: [[CHÍNH SÁCH BẢO HÀNH]] ạ.",
    quickLabel: "Bảo hành",
    followUps: ["doctors", "free-skin-check"],
  },
  {
    id: "privacy",
    topic: "policy",
    question: "Ảnh và thông tin của tôi có được bảo mật không?",
    variants: ["bảo mật", "ảnh của tôi", "đăng ảnh", "thông tin cá nhân", "before after"],
    answer:
      "Dạ thông tin và hình ảnh điều trị của bạn được bảo mật, chỉ nhân viên phụ trách được xem. Aura Clinic chỉ dùng ảnh trước/sau khi có sự đồng ý bằng văn bản của bạn, và bạn có thể yêu cầu xem hoặc xóa dữ liệu bất cứ lúc nào ạ.",
    quickLabel: "Bảo mật",
    followUps: ["doctors", "warranty"],
  },
];
