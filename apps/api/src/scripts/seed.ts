import { sampleCatalogue, sampleRules } from '@cc/rule-engine';
import { migrate, one, pool, q, tx } from '../db.ts';
import { publishRule } from '../library.ts';

/*
 * Loads the example catalogue, the 18 rules from Contest Column.xlsx and an example contest.
 *   npm run db:seed    only when the database is empty
 *   npm run db:reset   wipes everything first
 */

const reset = process.argv.includes('--reset');

if (reset) {
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  console.log('Wiped the database');
}
await migrate();

const existing = await one(pool, 'SELECT (SELECT count(*) FROM catalogue_table) + (SELECT count(*) FROM rule) AS n');
if (Number(existing.n) > 0) {
  console.log('The database already has data, so nothing was seeded. Use `npm run db:reset` to start again.');
  await pool.end();
  process.exit(0);
}

await tx(async c => {
  for (const [ti, t] of sampleCatalogue().tables.entries()) {
    const row = await one(c, `INSERT INTO catalogue_table (code, label, physical_name, grain, role, description, sort_order)
      VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`, [t.code, t.label, t.physical_name, t.grain || '', t.role, t.description || '', ti]);
    for (const [fi, f] of t.fields.entries())
      await q(c, `INSERT INTO catalogue_field (table_id, name, label, data_type, allowed_values, description, sort_order)
        VALUES ($1, $2, $3, $4, $5, $6, $7)`, [row.id, f.name, f.label, f.type, JSON.stringify(f.values || []), f.description || '', fi]);
  }

  const versionIds: { rule_id: string; rule_version_id: string }[] = [];
  for (const s of sampleRules()) {
    const r = await one(c, `INSERT INTO rule (name, output_column, kind, description, draft, draft_updated_at)
      VALUES ($1, $2, $3, $4, $5, now()) RETURNING id`,
    [s.header.name, s.header.output_column, s.definition.kind, s.header.description, JSON.stringify(s.definition)]);
    const v = await publishRule(c, r.id, 'Loaded from Contest Column.xlsx');
    versionIds.push({ rule_id: r.id, rule_version_id: v.id! });
  }

  const contest = await one(c, `INSERT INTO contest (code, name, description, start_date, end_date, status)
    VALUES ('MDRT-2026', 'MDRT 2026', 'Example contest using the rules from Contest Column.xlsx.', '2026-01-01', '2026-12-31', 'DRAFT') RETURNING id`);
  for (const [i, v] of versionIds.entries())
    await q(c, 'INSERT INTO contest_rule (contest_id, rule_id, rule_version_id, usage, sort_order) VALUES ($1, $2, $3, $4, $5)',
      [contest.id, v.rule_id, v.rule_version_id, 'GENERAL', i]);
});

console.log(`Seeded the catalogue, ${sampleRules().length} rules and the MDRT 2026 contest`);
await pool.end();
