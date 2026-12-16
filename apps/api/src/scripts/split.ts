import pg from 'pg';
import { COMMON, scopeText } from '@cc/contest';
import { checkMarket, closeDatabases, databases, homeDb, migrate, needsSplit, one, q } from '../db.ts';
import { home, market } from '../market.ts';
import { copyCatalogue } from './copy-catalogue.ts';

/*
 * Moves a database from before D-076 to one schema per business (npm run db:split):
 *   1. every table in `public` moves to the home business's schema (Malaysia's is PAMB), with its data, indexes and keys;
 *   2. every schema is brought up to date, which creates the others and the shared bulletin register;
 *   3. the other businesses get a copy of its catalogue and lists.
 * It is a dry run unless --apply is given. Back the database up first: builds from before the split
 * stop working as soon as it's applied.
 */
const apply = process.argv.includes('--apply');
const c = new pg.Client({ connectionString: process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL });
await c.connect();
try {
  await checkMarket(c);
  if (!await needsSplit(c)) console.log('This database has no tables to move. It is already split, or empty.');
  else {
    await c.query('BEGIN');
    const tables = (await q<{ t: string }>(c, "SELECT tablename AS t FROM pg_tables WHERE schemaname = 'public' ORDER BY 1")).map(r => r.t);
    const counts = async (schema: string) => {
      const out: Record<string, number> = {};
      for (const t of tables) out[t] = (await one(c, `SELECT count(*)::int AS n FROM ${schema}."${t}"`)).n;
      return out;
    };
    const before = await counts('public');
    await c.query(`CREATE SCHEMA IF NOT EXISTS ${home.schema}`);
    for (const t of tables) await c.query(`ALTER TABLE public."${t}" SET SCHEMA ${home.schema}`);
    const after = await counts(home.schema);
    if (JSON.stringify(before) !== JSON.stringify(after)) throw new Error('Row counts changed during the move, so nothing was saved');
    console.log(`${apply ? 'Moved' : 'Dry run (nothing saved). Would move'} from public to ${home.schema}:`);
    tables.forEach(t => console.log(`  ${t}: ${after[t]} rows`));
    await c.query(apply ? 'COMMIT' : 'ROLLBACK');
  }
  // Also finishes a run that stopped after the move
  if (apply) {
    console.log(`Migrations: ${(await migrate()).join(', ') || 'already up to date'}`);
    for (const { business, tx } of databases.filter(d => d !== homeDb))
      console.log(await tx(copyCatalogue) ? `${business.code} has a copy of ${home.code}'s catalogue and lists` : `${business.code} already had a catalogue, so it was left alone`);
    if (home.scopes.length === 1) await q(homeDb.pool, 'UPDATE contest SET scope = $1 WHERE scope IS NULL', [home.code]);
    else {
      const unset = await one(homeDb.pool, 'SELECT count(*)::int AS n FROM contest WHERE scope IS NULL');
      console.log(`${unset.n} ${home.code} contests need someone to choose ${scopeText(market, COMMON).label}, or ${scopeText(market, home.code).label}`);
    }
  }
} catch (e) {
  await c.query('ROLLBACK').catch(() => {});
  throw e;
} finally {
  await c.end();
  await closeDatabases();
}
