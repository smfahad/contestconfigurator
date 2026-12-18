import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import type { MarketSettings } from '@cc/contest';
import { home, market, marketId } from './market.ts';

// Keep DATE columns as 'YYYY-MM-DD' strings instead of local-time Date objects
pg.types.setTypeParser(1082, v => v);

/*
 * Each business has its own schema with the same tables (D-076). A business's pool only ever
 * looks in that schema, so the SQL names no schema and a connection can't carry one business
 * over to the other's request. This file is the only place that turns a business into a schema.
 *
 * The schema is a connection option, which Neon's pooled connection (PgBouncer) refuses, so these
 * pools use the direct one when it's set. That suits one long-running server with small pools.
 */
// Without it, a Neon pooled address becomes the direct one by dropping "-pooler" from the host.
const DIRECT_URL = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL?.replace(/(@[^/.]+)-pooler\./, '$1.');
const inSchema = (schema: string) => ({ connectionString: DIRECT_URL, options: `-c search_path=${schema}` });

type BusinessSettings = MarketSettings['businesses'][number];
export interface BusinessDb {
  business: BusinessSettings;
  pool: pg.Pool;
  tx: <T>(fn: (c: pg.PoolClient) => Promise<T>) => Promise<T>;
}
function open(business: BusinessSettings): BusinessDb {
  const pool = new pg.Pool(inSchema(business.schema));
  // An idle connection dropping (for example the database restarting) must not crash the API;
  // the pool opens a fresh connection on the next query.
  pool.on('error', err => console.error(`Database connection lost (${business.code}): ${err.message}`));
  return { business, pool, tx: fn => inTransaction(pool, fn) };
}
/** One per business in the market's settings (D-085), in their order */
export const databases = market.businesses.map(open);
/** The database of the business the app opens in: the first in the settings */
export const homeDb = databases.find(d => d.business === home)!;
export const closeDatabases = () => Promise.all(databases.map(d => d.pool.end()));

export type Db = pg.Pool | pg.Client;

export async function q<T = any>(db: Db, sql: string, params: unknown[] = []): Promise<T[]> {
  return (await db.query(sql, params)).rows as T[];
}
export async function one<T = any>(db: Db, sql: string, params: unknown[] = []): Promise<T | null> {
  return (await q<T>(db, sql, params))[0] ?? null;
}
async function inTransaction<T>(pool: pg.Pool, fn: (c: pg.PoolClient) => Promise<T>): Promise<T> {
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
 * True while a database from before D-076 still has its tables in `public`. Once the
 * home business has them it's split, whatever is in `public`: a build from before the split puts example tables back
 * there if it starts again, and that mustn't stop this one.
 */
export async function needsSplit(c: Db) {
  return !!(await one(c, `SELECT 1 FROM pg_tables WHERE schemaname = 'public' AND tablename = 'contest'
    AND NOT EXISTS (SELECT 1 FROM pg_tables WHERE schemaname = $1 AND tablename = 'contest')`, [home.schema]));
}

/** Stops a deployment using a database with a business its settings don't list, which is another market's (D-085) */
export async function checkMarket(c: Db) {
  const other = await q<{ s: string }>(c, `SELECT schemaname AS s FROM pg_tables WHERE tablename = 'contest'
    AND schemaname <> 'public' AND schemaname <> ALL($1::text[])`, [market.businesses.map(b => b.schema)]);
  if (other.length) throw new Error(`This database also has ${other.map(r => r.s).join(', ')}, which markets/${marketId}.json doesn't list. Check MARKET and DATABASE_URL.`);
}

/**
 * Brings each business's schema up to date from the same files (all of them, or just `only`).
 * Each schema keeps its own history, and any failure stops the start, so they never drift apart.
 * It won't touch a database whose tables are still in `public`: moving them is a step to run on
 * purpose (npm run db:split).
 */
export async function migrate(only?: BusinessSettings[]) {
  const list = only ?? market.businesses;
  const c = new pg.Client({ connectionString: DIRECT_URL });
  await c.connect();
  let needShared: boolean;
  try {
    await checkMarket(c);
    if (await needsSplit(c)) throw new Error('This database has not been split into one schema per business yet. Back it up, then run: npm run db:split -- --apply');
    for (const b of list) await c.query(`CREATE SCHEMA IF NOT EXISTS ${b.schema}`);
    // 006 puts a trigger on contest that writes to shared.contest_register (D-077), and 008 removes
    // both (D-089). A schema that hasn't had 006 yet, such as a new one, needs that table until then.
    needShared = false;
    for (const b of list) if (!(await applied(c, b.schema)).has('006_contest_scope.sql')) needShared = true;
    if (needShared) await c.query('CREATE SCHEMA IF NOT EXISTS shared');
  } finally {
    await c.end();
  }
  const out = needShared ? await migrateSchema('shared', 'shared/') : [];
  for (const b of list) out.push(...await migrateSchema(b.schema, ''));
  // Once every business is past 008, nothing uses the register (D-089)
  if (!only) await q(homeDb.pool, 'DROP SCHEMA IF EXISTS shared CASCADE');
  return out;
}

/** The migrations a schema has had, if it has any */
async function applied(c: Db, schema: string) {
  const has = await one(c, 'SELECT to_regclass($1) AS t', [`${schema}.schema_migrations`]);
  return new Set(has.t ? (await q<{ name: string }>(c, `SELECT name FROM ${schema}.schema_migrations`)).map(r => r.name) : []);
}

/** Applies migrations/<folder>*.sql to one schema in name order, once each */
async function migrateSchema(schema: string, folder: string) {
  const c = new pg.Client(inSchema(schema));
  await c.connect();
  try {
    await c.query('CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())');
    const dir = fileURLToPath(new URL(`../migrations/${folder}`, import.meta.url));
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
      applied.push(`${schema}/${name}`);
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
