import type pg from 'pg';
import { ruleRefs, normaliseConfig, type ContestConfig } from '@cc/contest';
import { one, q } from '../db.ts';

/*
 * Moves contests from one business's schema to another's (D-089), in the caller's transaction.
 * A contest needs its rules where it is, so the other business gets a copy of every rule the
 * contests use, every rule those rules read (published or in a draft), and all their versions.
 * Ids stay the same, so the contests' settings, the rules' depends_on and contest_rule need no
 * changes. The rules stay in the first business too: its other contests may use them.
 * The other business also gets the first one's catalogue and lists, if it has none yet, and the
 * files the contests use. Both schemas must be migrated; they may be at different levels, so
 * only the columns both have are copied.
 */
export async function moveContests(c: pg.Client | pg.PoolClient, from: string, to: string, ids: string[]) {
  if (!ids.length) return { contests: 0, rules: 0, versions: 0, files: 0, catalogue: false };
  const cols = async (t: string) => (await q<{ c: string }>(c, `SELECT a.column_name AS c FROM information_schema.columns a
      JOIN information_schema.columns b ON b.table_schema = $2 AND b.table_name = a.table_name AND b.column_name = a.column_name
    WHERE a.table_schema = $1 AND a.table_name = $3 ORDER BY a.ordinal_position`, [from, to, t])).map(r => `"${r.c}"`).join(', ');
  const copy = async (t: string, where: string, params: unknown[]) => {
    const list = await cols(t);
    return (await c.query(`INSERT INTO ${to}.${t} (${list}) SELECT ${list} FROM ${from}.${t} WHERE ${where}`, params)).rowCount ?? 0;
  };

  // The catalogue and lists, once, so the copied rules compile against the same columns
  const empty = (await one(c, `SELECT (SELECT count(*) FROM ${to}.catalogue_table) + (SELECT count(*) FROM ${to}.lov) = 0 AS e`)).e;
  if (empty) for (const t of ['catalogue_table', 'catalogue_field', 'lov']) await copy(t, 'true', []);

  // Every rule the contests reach, following published versions and drafts
  const rules = await q<{ id: string; output_column: string; draft: unknown }>(c, `SELECT id, output_column, draft FROM ${from}.rule`);
  const byOutput = new Map(rules.map(r => [r.output_column, r.id]));
  const versions = await q<{ rule_id: string; definition: unknown; depends_on: { rule_id: string }[] }>(c,
    `SELECT rule_id, definition, depends_on FROM ${from}.rule_version`);
  const reads = (id: string) => {
    const out = new Set<string>();
    const strings = (v: unknown): void => {
      if (typeof v === 'string') { const r = byOutput.get(v); if (r) out.add(r); }
      else if (v && typeof v === 'object') Object.values(v).forEach(strings);
    };
    strings(rules.find(r => r.id === id)?.draft);
    for (const v of versions.filter(x => x.rule_id === id)) { strings(v.definition); v.depends_on.forEach(d => out.add(d.rule_id)); }
    out.delete(id);
    return out;
  };
  const contests = await q<{ id: string; config: ContestConfig }>(c, `SELECT id, config FROM ${from}.contest WHERE id = ANY($1::uuid[])`, [ids]);
  if (contests.length !== ids.length) throw new Error(`Only ${contests.length} of the ${ids.length} contests are in ${from}`);
  const need = new Set(contests.flatMap(x => ruleRefs(normaliseConfig(x.config)).map(r => r.ref.rule_id)));
  for (const queue = [...need]; queue.length;) for (const r of reads(queue.shift()!)) if (!need.has(r)) { need.add(r); queue.push(r); }
  const ruleIds = [...need];

  // A rule the other business already has (by id) is left as it is
  const newRules = await copy('rule', `id = ANY($1::uuid[]) AND id NOT IN (SELECT id FROM ${to}.rule)`, [ruleIds]);
  const newVersions = await copy('rule_version', `rule_id = ANY($1::uuid[]) AND id NOT IN (SELECT id FROM ${to}.rule_version)`, [ruleIds]);
  await c.query(`SELECT setval(pg_get_serial_sequence('${to}.rule', 'rule_no'), greatest((SELECT max(rule_no) FROM ${to}.rule), 1))`);

  // The files the contests' settings point to: participant lists, logos and brochures
  const fileIds = [...new Set(contests.flatMap(x => {
    const cfg = normaliseConfig(x.config);
    return [...cfg.segments.map(s => s.participants?.id), cfg.content.logo?.id, cfg.content.brochure?.id];
  }).filter((v): v is string => !!v))];
  const files = fileIds.length ? await copy('contest_file', `id = ANY($1::uuid[]) AND id NOT IN (SELECT id FROM ${to}.contest_file)`, [fileIds]) : 0;

  const moved = await copy('contest', 'id = ANY($1::uuid[])', [ids]);
  await copy('contest_rule', 'contest_id = ANY($1::uuid[])', [ids]);
  await c.query(`DELETE FROM ${from}.contest WHERE id = ANY($1::uuid[])`, [ids]);
  // Files no contest left behind uses go with them
  if (fileIds.length) await c.query(`DELETE FROM ${from}.contest_file f WHERE f.id = ANY($1::uuid[])
    AND NOT EXISTS (SELECT 1 FROM ${from}.contest x WHERE x.config::text LIKE '%' || f.id::text || '%')`, [fileIds]);

  // Every version the other business now has must find the versions it reads there
  const missing = await q(c, `SELECT v.rule_id, d->>'output_column' AS reads FROM ${to}.rule_version v, jsonb_array_elements(v.depends_on) d
    WHERE NOT EXISTS (SELECT 1 FROM ${to}.rule_version x WHERE x.rule_id = (d->>'rule_id')::uuid AND x.version = (d->>'version')::int)`);
  if (missing.length) throw new Error(`Copied rules read versions ${to} doesn't have: ${missing.map(m => m.reads).join(', ')}`);
  return { contests: moved, rules: newRules, versions: newVersions, files, catalogue: empty as boolean };
}
