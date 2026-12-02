import type { Channel, ChannelGateway, LinkButton, OutgoingImage, QuickReply } from "@inbox/core";

type Sender = Pick<ChannelGateway, "send">["send"];

/** Routes outbound replies to the gateway registered for each channel. */
export class CompositeChannelGateway implements ChannelGateway {
  constructor(
    private readonly byChannel: Partial<
      Record<
        Channel,
        {
          send: (i: {
            recipientExternalId: string;
            text: string;
            quickReplies?: QuickReply[];
            buttons?: LinkButton[];
            typing?: boolean;
          }) => ReturnType<Sender>;
          sendImage?: (i: {
            recipientExternalId: string;
            image: OutgoingImage;
          }) => Promise<{ externalMessageId: string; url?: string }>;
        }
      >
    >,
    private readonly fallback?: ChannelGateway,
  ) {}

  async send(input: Parameters<Sender>[0]) {
    const gw = this.byChannel[input.channel];
    if (gw) return gw.send(input);
    if (this.fallback) return this.fallback.send(input);
    throw new Error(`No gateway configured for channel ${input.channel}`);
  }

  async sendImage(input: { channel: Channel; recipientExternalId: string; image: OutgoingImage }) {
    const gw = this.byChannel[input.channel];
    if (gw?.sendImage) return gw.sendImage(input);
    if (!gw && this.fallback?.sendImage) return this.fallback.sendImage(input);
    throw new Error("Kênh này chưa hỗ trợ gửi ảnh");
  }
}

/** Demo gateway: pretends to send, so the full flow works without credentials. */
export class MockChannelGateway implements ChannelGateway {
  readonly sent: Parameters<Sender>[0][] = [];
  readonly images: { channel: Channel; recipientExternalId: string; image: OutgoingImage }[] = [];
  async sendImage(input: { channel: Channel; recipientExternalId: string; image: OutgoingImage }) {
    this.images.push(input);
    const n = this.images.length;
    return { externalMessageId: `mock-img-${n}`, url: `https://example.com/mock-image-${n}.jpg` };
  }
  async send(input: Parameters<Sender>[0]) {
    this.sent.push(input);
    return { externalMessageId: `mock-${Date.now()}-${this.sent.length}` };
  }
}
