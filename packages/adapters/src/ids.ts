import type { Clock, IdGenerator } from "@inbox/core";

export class SystemClock implements Clock {
  now() {
    return new Date();
  }
}

export class RandomIds implements IdGenerator {
  next(prefix = "id") {
    const rnd = globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2);
    return `${prefix}-${rnd}`;
  }
}
