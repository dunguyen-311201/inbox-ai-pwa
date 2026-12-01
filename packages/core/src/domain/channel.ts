import { DomainError } from "./errors";

export const CHANNELS = ["tiktok", "messenger", "zalo"] as const;
export type Channel = (typeof CHANNELS)[number];

export const CHANNEL_LABELS: Record<Channel, string> = {
  tiktok: "TikTok",
  messenger: "Messenger",
  zalo: "Zalo",
};

export function assertChannel(value: string): Channel {
  if (!(CHANNELS as readonly string[]).includes(value)) {
    throw new DomainError(`Unsupported channel: ${value}`);
  }
  return value as Channel;
}
