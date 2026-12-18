import pg from 'pg';
import { closeDatabases, migrate, one, q } from '../db.ts';
import { home, market } from '../market.ts';
import { moveContests } from './move-contests.ts';

/*
 * One-off, for databases from before D-089 (npm run db:move-common): contests marked COMMON in the
 * home business move to the market's business for contests that cover every business (the one with
 * no agents setting, such as Malaysia's PAMB_PBTB), with copies of their rules. It is a dry run
 * unless --apply is given. Back the database up first.
 * It leaves the other schemas as they are, so a build from before D-089 keeps working until the new
 * one starts: starting it (or npm run db:migrate) runs 008, which removes the scope column and the
 * shared bulletin register.
 */
const apply = process.argv.includes('--apply');
const target = market.businesses.length > 1 ? market.businesses.find(b => !b.agents) : undefined;
const c = new pg.Client({ connectionString: process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL });
await c.connect();
try {
  const hasScope = await one(c, `SELECT 1 FROM information_schema.columns WHERE table_schema = $1 AND table_name = 'contest' AND column_name = 'scope'`, [home.schema]);
  const common = hasScope ? await q<{ id: string; bulletin_number: string; name: string }>(c,
    `SELECT id, bulletin_number, name FROM ${home.schema}.contest WHERE scope = 'COMMON' ORDER BY bulletin_number`) : [];
  if (!common.length) console.log('There are no contests marked for every business to move.');
  else {
    if (!target) throw new Error(`${common.length} contests are marked for every business, but markets settings have no business for them (one without agents)`);
    // The new business's schema has to exist and be up to date before anything goes in it
    if (apply) console.log(`Migrations for ${target.code}: ${(await migrate([target])).join(', ') || 'already up to date'}`);
    else if (!await one(c, 'SELECT to_regclass($1) AS t', [`${target.schema}.contest`]).then(r => r.t)) {
      console.log(`Dry run: ${target.code}'s schema doesn't exist yet, so this is the list only. Would move to ${target.code}:`);
      common.forEach(x => console.log(`  ${x.bulletin_number}  ${x.name}`));
      process.exit(0);
    }
    await c.query('BEGIN');
    const out = await moveContests(c, home.schema, target.schema, common.map(x => x.id));
    console.log(`${apply ? 'Moved' : 'Dry run (nothing saved). Would move'} from ${home.code} to ${target.code}:`);
    common.forEach(x => console.log(`  ${x.bulletin_number}  ${x.name}`));
    console.log(`  with ${out.rules} rules (${out.versions} versions) and ${out.files} files${out.catalogue ? `, and a copy of ${home.code}'s catalogue and lists` : ''}`);
    await c.query(apply ? 'COMMIT' : 'ROLLBACK');
  }
  if (apply) console.log('Start the new build, or run npm run db:migrate, to finish: it removes the scope column and the shared register.');
} catch (e) {
  await c.query('ROLLBACK').catch(() => {});
  throw e;
} finally {
  await c.end();
  await closeDatabases();
}
