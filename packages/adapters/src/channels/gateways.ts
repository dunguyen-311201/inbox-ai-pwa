import type { Channel, ChannelGateway, LinkButton, QuickReply } from "@inbox/core";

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
}

/** Demo gateway: pretends to send, so the full flow works without credentials. */
export class MockChannelGateway implements ChannelGateway {
  readonly sent: Parameters<Sender>[0][] = [];
  async send(input: Parameters<Sender>[0]) {
    this.sent.push(input);
    return { externalMessageId: `mock-${Date.now()}-${this.sent.length}` };
  }
}
