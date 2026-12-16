import pg from 'pg';
import { closeDatabases, databases, migrate, needsSplit, one, q } from '../db.ts';
import { copyCatalogue } from './copy-catalogue.ts';

/*
 * Moves a database from before D-076 to one schema per business (npm run db:split):
 *   1. every table in `public` moves to `pamb`, with its data, indexes and keys;
 *   2. both schemas are brought up to date, which creates `pbtb` and the shared bulletin register;
 *   3. `pbtb` gets a copy of PAMB's catalogue and lists.
 * It is a dry run unless --apply is given. Back the database up first: builds from before the split
 * stop working as soon as it's applied.
 */
const apply = process.argv.includes('--apply');
const c = new pg.Client({ connectionString: process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL });
await c.connect();
try {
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
    await c.query('CREATE SCHEMA IF NOT EXISTS pamb');
    for (const t of tables) await c.query(`ALTER TABLE public."${t}" SET SCHEMA pamb`);
    const after = await counts('pamb');
    if (JSON.stringify(before) !== JSON.stringify(after)) throw new Error('Row counts changed during the move, so nothing was saved');
    console.log(`${apply ? 'Moved' : 'Dry run (nothing saved). Would move'} from public to pamb:`);
    tables.forEach(t => console.log(`  ${t}: ${after[t]} rows`));
    await c.query(apply ? 'COMMIT' : 'ROLLBACK');
  }
  // Also finishes a run that stopped after the move
  if (apply) {
    console.log(`Migrations: ${(await migrate()).join(', ') || 'already up to date'}`);
    const copied = await databases.PBTB.tx(copyCatalogue);
    console.log(copied ? "PBTB has a copy of PAMB's catalogue and lists" : 'PBTB already had a catalogue, so it was left alone');
    const unset = await one(databases.PAMB.pool, 'SELECT count(*)::int AS n FROM contest WHERE scope IS NULL');
    console.log(`${unset.n} PAMB contests need someone to choose PAMB and PBTB, or PAMB only`);
  }
} catch (e) {
  await c.query('ROLLBACK').catch(() => {});
  throw e;
} finally {
  await c.end();
  await closeDatabases();
}
