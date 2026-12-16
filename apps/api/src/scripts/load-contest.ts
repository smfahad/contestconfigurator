import { closeDatabases, homeDb, migrate } from '../db.ts';
import { marketId } from '../market.ts';
import { refreshCombined } from '../library.ts';
import { loadMdrtSeries2027 } from './contests/mdrt-series-2027.ts';
import { loadPresidentsClub } from './contests/presidents-club-2027.ts';
import { loadPrumda } from './contests/prumda-2027.ts';
import { loadPwp } from './contests/pwp-2027.ts';
import { loadRaap } from './contests/raap-2026.ts';
import { loadTopAchievers } from './contests/top-achievers-2026.ts';

/*
 * Loads one of the contests built from the user stories in docs/contests-user-stories, with its
 * catalogue additions and rules, into an existing database:
 *   npm run db:load-contest -- pwp            dry run: does the work in a transaction and rolls it back
 *   npm run db:load-contest -- pwp --apply    saves it
 * Contests: mdrt-series (ARVIJ-221), pwp (ARVIJ-225), prumda (ARVIJ-223), top-achievers (ARVIJ-2424), raap (ARVIJ-2425), presidents-club (ARVIJ-222).
 * The stories are Malaysia's, and the contests and their rules belong to PAMB's library (D-076).
 * Anything already there (matched by code, output column or bulletin number) is kept as it is.
 * top-achievers reads rules from mdrt-series, so load mdrt-series first on a database that doesn't have it.
 */
const CONTESTS = { 'mdrt-series': loadMdrtSeries2027, pwp: loadPwp, prumda: loadPrumda, 'top-achievers': loadTopAchievers, raap: loadRaap, 'presidents-club': loadPresidentsClub };
const name = process.argv.slice(2).find(a => !a.startsWith('--')) as keyof typeof CONTESTS | undefined;
if (!name || !CONTESTS[name]) {
  console.error(`Say which contest to load: ${Object.keys(CONTESTS).join(', ')}`);
  process.exit(1);
}
if (marketId !== 'malaysia') {
  console.error('These contests are Malaysia\'s, so they only load with MARKET=malaysia');
  process.exit(1);
}
const apply = process.argv.includes('--apply');
await migrate();
const c = await homeDb.pool.connect();
try {
  await c.query('BEGIN');
  const report = await CONTESTS[name](c);
  // New catalogue columns can change how other rules' combined code reads the agent tables
  const combined = await refreshCombined(c);
  console.log(`${apply ? 'Applied' : 'Dry run (nothing saved)'}:`);
  [...report.catalogue, ...report.rules, report.contest].forEach(l => console.log(`  ${l}`));
  console.log(`  Combined code rebuilt for ${combined.changed} of ${combined.versions} versions`);
  await c.query(apply ? 'COMMIT' : 'ROLLBACK');
} catch (e) {
  await c.query('ROLLBACK');
  throw e;
} finally {
  c.release();
  await closeDatabases();
}
