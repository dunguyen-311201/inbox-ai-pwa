export type Direction = "inbound" | "outbound";

export interface Message {
  readonly id: string;
  readonly direction: Direction;
  readonly text: string;
  readonly sentAt: Date;
}
