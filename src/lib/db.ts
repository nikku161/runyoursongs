/**
 * Neon Postgres access. The driver is HTTP-based, which suits Vercel's
 * stateless serverless functions (no connection pooling headaches).
 *
 * `getSql()` is lazy so that importing this module during `next build` never
 * requires DATABASE_URL to be present.
 */
import { neon, type NeonQueryFunction } from "@neondatabase/serverless";
import { env } from "./env";

let _sql: NeonQueryFunction<false, false> | null = null;

export function getSql(): NeonQueryFunction<false, false> {
  if (!_sql) _sql = neon(env.databaseUrl());
  return _sql;
}

/** Create a fresh user row and return its generated id. */
export async function createUser(): Promise<string> {
  const sql = getSql();
  const rows = await sql`INSERT INTO users DEFAULT VALUES RETURNING id`;
  return (rows[0] as { id: string }).id;
}

export async function userExists(id: string): Promise<boolean> {
  const sql = getSql();
  const rows = await sql`SELECT 1 FROM users WHERE id = ${id} LIMIT 1`;
  return rows.length > 0;
}
