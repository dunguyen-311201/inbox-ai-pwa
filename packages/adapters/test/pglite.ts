import { PGlite } from "@electric-sql/pglite";
import { createPgClient } from "../src/postgres/pg-client";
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

/**
 * A fresh, empty database for one test: a new schema on TEST_DATABASE_URL (a real server, via
 * node-postgres) when set, else PGlite.
 */
export async function testDatabase(): Promise<SqlClient> {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) return pglite();
  const schema = `t_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const admin = createPgClient(url, { max: 1 });
  await admin.exec(`create schema ${schema}`);
  const sep = url.includes("?") ? "&" : "?";
  return createPgClient(`${url}${sep}options=${encodeURIComponent(`-c search_path=${schema}`)}`);
}
