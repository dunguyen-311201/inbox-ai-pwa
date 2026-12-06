import pg from "pg";
import type { SqlClient, SqlExecutor } from "./sql";

type Queryable = Pick<pg.Pool, "query"> | pg.PoolClient;

const wrap = (q: Queryable): SqlExecutor => ({
  query: async <T>(text: string, params?: unknown[]) => (await q.query(text, params)).rows as T[],
  exec: async (text: string) => {
    await q.query(text);
  },
});

/**
 * node-postgres pool. Works with Neon (Vercel Marketplace), Railway, Supabase or any Postgres:
 * use the pooled connection string on serverless.
 */
export function createPgClient(
  connectionString: string,
  options: { max?: number } = {},
): SqlClient {
  const pool = new pg.Pool({
    connectionString,
    max: options.max ?? 3,
    idleTimeoutMillis: 10_000,
  });
  return {
    ...wrap(pool),
    async transaction(fn) {
      const client = await pool.connect();
      try {
        await client.query("begin");
        const result = await fn(wrap(client));
        await client.query("commit");
        return result;
      } catch (err) {
        await client.query("rollback").catch(() => {});
        throw err;
      } finally {
        client.release();
      }
    },
  };
}
