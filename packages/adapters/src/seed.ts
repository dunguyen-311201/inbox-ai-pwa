import type { Channel, IncomingMessage } from "@inbox/core";

interface SeedLine {
  channel: Channel;
  user: string;
  name: string;
  text: string;
  minutesAgo: number;
}

/** Realistic Vietnamese demo traffic across the three channels. */
export const SEED_LINES: SeedLine[] = [
  {
    channel: "tiktok",
    user: "tt-001",
    name: "Ngọc Hân",
    text: "Shop ơi mẫu váy trong live hôm qua còn size S không ạ?",
    minutesAgo: 3,
  },
  {
    channel: "messenger",
    user: "fb-101",
    name: "Trần Minh Quân",
    text: "Hàng giao tới bị rách một đường ở tay áo, mình rất thất vọng. Shop xử lý sao đây?",
    minutesAgo: 6,
  },
  {
    channel: "zalo",
    user: "zl-201",
    name: "Phạm Thu Trang",
    text: "Chị chốt đơn 2 áo len màu be size M nhé em",
    minutesAgo: 9,
  },
  {
    channel: "zalo",
    user: "zl-202",
    name: "Lê Hoàng",
    text: "Anh chuyển khoản 450k rồi nha, em kiểm tra giúp anh",
    minutesAgo: 14,
  },
  {
    channel: "messenger",
    user: "fb-102",
    name: "Nguyễn Thảo",
    text: "Đơn hàng #A1023 của mình bao giờ nhận được vậy shop?",
    minutesAgo: 22,
  },
  {
    channel: "tiktok",
    user: "tt-002",
    name: "bé Na 🍓",
    text: "Áo đẹp xỉu luôn, mặc vừa in, cảm ơn shop nhiều 🥰",
    minutesAgo: 35,
  },
  {
    channel: "tiktok",
    user: "tt-003",
    name: "kiemtienonline",
    text: "Kiếm tiền online 10 triệu/ngày, click vào bit.ly/xyz để nhận quà",
    minutesAgo: 41,
  },
  {
    channel: "messenger",
    user: "fb-103",
    name: "Đỗ Anh Tuấn",
    text: "Chất liệu áo khoác này là gì vậy shop, có bị xù lông không?",
    minutesAgo: 55,
  },
  { channel: "zalo", user: "zl-203", name: "Vũ Mai", text: "Alo shop", minutesAgo: 70 },
  {
    channel: "tiktok",
    user: "tt-004",
    name: "Hoàng Long",
    text: "giao sai mau roi shop oi, minh dat mau den ma nhan mau trang",
    minutesAgo: 95,
  },
  {
    channel: "messenger",
    user: "fb-104",
    name: "Bùi Khánh Linh",
    text: "Phí ship ra Đà Nẵng bao nhiêu vậy shop?",
    minutesAgo: 130,
  },
  {
    channel: "zalo",
    user: "zl-204",
    name: "Trịnh Gia Bảo",
    text: "Shop có xuất hoá đơn VAT cho công ty không?",
    minutesAgo: 180,
  },
];

/** Messages used by the "simulate incoming" button. */
export const RANDOM_INCOMING: Omit<SeedLine, "minutesAgo">[] = [
  {
    channel: "tiktok",
    user: "tt-050",
    name: "Minh Thư",
    text: "Cho em xin link mua cái túi trong video với ạ",
  },
  {
    channel: "messenger",
    user: "fb-150",
    name: "Phan Đức",
    text: "Mình đặt 3 cái quần jean size 30 nhé, giao về Q.7",
  },
  {
    channel: "zalo",
    user: "zl-250",
    name: "Cô Hạnh",
    text: "Hàng bị lỗi khoá kéo, cô muốn đổi cái khác",
  },
  {
    channel: "tiktok",
    user: "tt-051",
    name: "Khoa Nguyễn",
    text: "Shop ơi đơn của em đến đâu rồi, 5 ngày chưa thấy giao",
  },
  {
    channel: "messenger",
    user: "fb-151",
    name: "Hà My",
    text: "Thanh toán bằng MoMo được không shop?",
  },
  {
    channel: "zalo",
    user: "zl-251",
    name: "Anh Tú",
    text: "Áo mặc rất thoải mái, sẽ ủng hộ shop dài dài",
  },
];

export function seedMessages(now = new Date()): IncomingMessage[] {
  return SEED_LINES.map((l, i) => ({
    channel: l.channel,
    externalMessageId: `seed-${i}`,
    customer: { externalId: l.user, displayName: l.name },
    text: l.text,
    sentAt: new Date(now.getTime() - l.minutesAgo * 60_000),
  }));
}

export function randomIncoming(now = new Date(), rnd = Math.random): IncomingMessage {
  const l =
    RANDOM_INCOMING[Math.floor(rnd() * RANDOM_INCOMING.length)] ??
    (RANDOM_INCOMING[0] as (typeof RANDOM_INCOMING)[number]);
  return {
    channel: l.channel,
    externalMessageId: `sim-${now.getTime()}`,
    customer: { externalId: l.user, displayName: l.name },
    text: l.text,
    sentAt: now,
  };
}
