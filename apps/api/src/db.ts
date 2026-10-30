import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

try { process.loadEnvFile(fileURLToPath(new URL('../../../.env', import.meta.url))); } catch { /* no .env: use the environment */ }

// Keep DATE columns as 'YYYY-MM-DD' strings instead of local-time Date objects
pg.types.setTypeParser(1082, v => v);

export const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
// An idle connection dropping (for example the database container restarting) must not crash the API;
// the pool opens a fresh connection on the next query.
pool.on('error', err => console.error(`Database connection lost: ${err.message}`));
export type Db = pg.Pool | pg.Client;

export async function q<T = any>(db: Db, sql: string, params: unknown[] = []): Promise<T[]> {
  return (await db.query(sql, params)).rows as T[];
}
export async function one<T = any>(db: Db, sql: string, params: unknown[] = []): Promise<T | null> {
  return (await q<T>(db, sql, params))[0] ?? null;
}
export async function tx<T>(fn: (c: pg.PoolClient) => Promise<T>): Promise<T> {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const out = await fn(c);
    await c.query('COMMIT');
    return out;
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {
    c.release();
  }
}

/**
 * Applies migrations/*.sql in name order, once each. On Neon, DATABASE_URL is the pooled connection (PgBouncer),
 * which isn't safe for schema changes, so migrations use the direct DATABASE_URL_UNPOOLED when it's set (D-054).
 */
export async function migrate() {
  const c = new pg.Client({ connectionString: process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL });
  await c.connect();
  try {
    await c.query('CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())');
    const dir = fileURLToPath(new URL('../migrations/', import.meta.url));
    const done = new Set((await q<{ name: string }>(c, 'SELECT name FROM schema_migrations')).map(r => r.name));
    const applied: string[] = [];
    for (const name of (await readdir(dir)).filter(f => f.endsWith('.sql')).sort()) {
      if (done.has(name)) continue;
      const sql = await readFile(dir + name, 'utf8');
      try {
        await c.query('BEGIN');
        await c.query(sql);
        await c.query('INSERT INTO schema_migrations (name) VALUES ($1)', [name]);
        await c.query('COMMIT');
      } catch (e) {
        await c.query('ROLLBACK');
        throw e;
      }
      applied.push(name);
    }
    return applied;
  } finally {
    await c.end();
  }
}

/** Thrown by routes to send a clean error to the client */
export class HttpError extends Error {
  constructor(readonly status: number, message: string, readonly extra: Record<string, unknown> = {}) { super(message); }
}
