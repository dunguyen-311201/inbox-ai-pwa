import type { RedisLike } from "../src";

/** Minimal in-memory Redis covering the commands the adapters use. */
export class FakeRedis implements RedisLike {
  readonly kv = new Map<string, string>();
  readonly hashes = new Map<string, Map<string, string>>();
  readonly lists = new Map<string, string[]>();
  async cmd<T>(...args: (string | number)[]): Promise<T> {
    const [op, key = "", ...rest] = args.map(String);
    const h = () => {
      const m = this.hashes.get(key) ?? new Map<string, string>();
      this.hashes.set(key, m);
      return m;
    };
    switch (op?.toUpperCase()) {
      case "GET":
        return (this.kv.get(key) ?? null) as T;
      case "SET":
        this.kv.set(key, rest[0] ?? "");
        return "OK" as T;
      case "INCR": {
        const n = Number(this.kv.get(key) ?? 0) + 1;
        this.kv.set(key, String(n));
        return n as T;
      }
      case "GETDEL": {
        const v = this.kv.get(key) ?? null;
        this.kv.delete(key);
        return v as T;
      }
      case "HSET":
        h().set(rest[0] ?? "", rest[1] ?? "");
        return 1 as T;
      case "HGET":
        return (h().get(rest[0] ?? "") ?? null) as T;
      case "HVALS":
        return [...h().values()] as T;
      case "LPUSH": {
        const l = this.lists.get(key) ?? [];
        l.unshift(...rest);
        this.lists.set(key, l);
        return l.length as T;
      }
      case "LTRIM": {
        const l = this.lists.get(key) ?? [];
        this.lists.set(key, l.slice(Number(rest[0]), Number(rest[1]) + 1));
        return "OK" as T;
      }
      case "LRANGE":
        return (this.lists.get(key) ?? []).slice(Number(rest[0]), Number(rest[1]) + 1) as T;
      default:
        throw new Error(`FakeRedis: unsupported ${op}`);
    }
  }
}
