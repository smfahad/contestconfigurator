import type pg from 'pg';
import { q } from '../db.ts';

/**
 * Starts PBTB with PAMB's catalogue and lists of values, when PBTB has none. From then on the two
 * are separate: a change to one never reaches the other (D-076). Run it on PBTB's connection.
 */
export async function copyCatalogue(c: pg.PoolClient) {
  const [{ n }] = await q(c, 'SELECT (SELECT count(*) FROM catalogue_table)::int + (SELECT count(*) FROM lov)::int AS n');
  if (n) return false;
  for (const t of ['catalogue_table', 'catalogue_field', 'lov']) await q(c, `INSERT INTO ${t} SELECT * FROM pamb.${t}`);
  return true;
}
