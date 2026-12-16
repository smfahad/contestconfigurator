import { closeDatabases, databases, migrate } from '../db.ts';
import { moveDraftContests, refreshCombined, updateDependents } from '../library.ts';

/*
 * Brings an existing database up to date with D-060 (npm run db:refresh):
 *   1. every rule that reads an older version of another rule gets a new version reading the latest;
 *   2. draft contests move to the latest versions of the rules they use;
 *   3. every version's stored combined SQL and PySpark is rebuilt.
 * It does this for each of the market's businesses in turn. It is a dry run unless --apply is given: it does the work in a transaction and rolls it back.
 * It runs the migrations first, which commit on their own (004 adds the combined columns).
 */
const apply = process.argv.includes('--apply');
await migrate();
for (const { business, pool } of databases) {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const { updated, skipped } = await updateDependents(c);
    const rules = (await c.query<{ id: string }>('SELECT id FROM rule')).rows.map(r => r.id);
    const moved = await moveDraftContests(c, rules);
    const combined = await refreshCombined(c);
    console.log(`${business.code}, ${apply ? 'applied' : 'dry run (nothing saved)'}:`);
    console.log(`  ${updated.length} rule${updated.length === 1 ? '' : 's'} given a new version that reads the latest versions`);
    updated.forEach(u => console.log(`    RUL-${String(u.rule_no).padStart(3, '0')} ${u.output_column} v${u.version}: reads ${u.reads.join(', ')}`));
    skipped.forEach(s => console.log(`  Skipped RUL-${String(s.rule_no).padStart(3, '0')} ${s.output_column}: ${s.why}`));
    console.log(`  ${moved.length} draft contest${moved.length === 1 ? '' : 's'} moved to the latest versions`);
    moved.forEach(m => console.log(`    ${m.name}: ${m.uses} rule use${m.uses === 1 ? '' : 's'}`));
    console.log(`  Combined code rebuilt for ${combined.changed} of ${combined.versions} versions`);
    await c.query(apply ? 'COMMIT' : 'ROLLBACK');
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {
    c.release();
  }
}
await closeDatabases();
