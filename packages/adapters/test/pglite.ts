import { PGlite } from "@electric-sql/pglite";
import type { SqlClient, SqlExecutor } from "../src/postgres/sql";

type PgliteLike = Pick<PGlite, "query" | "exec">;

const wrap = (db: PgliteLike): SqlExecutor => ({
  query: async <T>(text: string, params?: unknown[]) =>
    (await db.query<T>(text, params as unknown[])).rows,
  exec: async (text: string) => {
    await db.exec(text);
  },
});

/** Real Postgres (WASM, in memory) for adapter tests: no Docker needed. */
export function pglite(): SqlClient {
  const db = new PGlite();
  return {
    ...wrap(db),
    transaction: (fn) => db.transaction((tx) => fn(wrap(tx))),
  };
}
