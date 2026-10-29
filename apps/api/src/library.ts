import {
  compileRule, computeStages, type Catalogue, type DependsOn, type PublishedRule, type RuleDefinition,
} from '@cc/rule-engine';
import { HttpError, one, q, type Db } from './db.ts';

/* Loading what the rule engine needs, and publishing rules. Shared by the routes and the seed. */

export async function loadCatalogue(db: Db): Promise<Catalogue & { tables: any[] }> {
  const tables = await q(db, 'SELECT id, code, label, physical_name, grain, role, description FROM catalogue_table ORDER BY sort_order, code');
  const fields = await q(db, `SELECT id, table_id, name, label, data_type AS type, allowed_values AS values, description
    FROM catalogue_field ORDER BY sort_order, name`);
  return { tables: tables.map(t => ({ ...t, fields: fields.filter(f => f.table_id === t.id) })) };
}

/** Latest published version of every rule that isn't archived */
export async function loadPublished(db: Db): Promise<PublishedRule[]> {
  const rows = await q(db, `SELECT r.id AS rule_id, r.rule_no, v.version, v.name, v.output_column, v.kind, v.purpose, v.output_type, v.output_values, v.depends_on
    FROM rule r JOIN rule_version v ON v.rule_id = r.id AND v.version = r.latest_version
    WHERE r.archived_at IS NULL ORDER BY r.rule_no`);
  return rows.map(r => ({ ...r, depends_on: (r.depends_on as DependsOn[]).map(d => d.rule_id) }));
}

export async function engineContext(db: Db) {
  const [catalogue, rules] = await Promise.all([loadCatalogue(db), loadPublished(db)]);
  return { catalogue, rules };
}

/** Output names a rule can't take: other rules' outputs and catalogue columns */
export async function takenOutputs(db: Db, ruleId: string | null) {
  const rows = await q<{ n: string }>(db, `SELECT output_column AS n FROM rule WHERE id IS DISTINCT FROM $1
    UNION SELECT name FROM catalogue_field`, [ruleId]);
  return new Set(rows.map(r => r.n));
}

/** Stage of every published rule, from the dependencies of its latest version */
export async function libraryStages(db: Db) {
  const rows = await q<{ id: string; depends_on: DependsOn[] }>(db,
    'SELECT r.id, v.depends_on FROM rule r JOIN rule_version v ON v.rule_id = r.id AND v.version = r.latest_version');
  return computeStages(rows.map(r => ({ id: r.id, deps: r.depends_on.map(d => d.rule_id) })));
}

/** Validates and compiles a rule's draft, then saves it as the next version */
export async function publishRule(db: Db, ruleId: string, note = '') {
  const rule = await one(db, 'SELECT * FROM rule WHERE id = $1 FOR UPDATE', [ruleId]);
  if (!rule) throw new HttpError(404, 'Rule not found');
  if (!rule.draft) throw new HttpError(409, 'There are no unpublished changes');
  if (rule.archived_at) throw new HttpError(409, 'Unarchive the rule before publishing it');
  const ctx = await engineContext(db);
  const header = { rule_no: rule.rule_no, name: rule.name, output_column: rule.output_column, description: rule.description };
  const c = compileRule(header, rule.draft as RuleDefinition, { ...ctx, ruleId, purpose: rule.purpose }, { takenOutputs: await takenOutputs(db, ruleId) });
  if (c.issues.length) throw new HttpError(422, 'The rule is incomplete', { issues: c.issues });

  if (rule.latest_version) {
    const prev = await one(db, 'SELECT definition_hash, name, description, purpose FROM rule_version WHERE rule_id = $1 AND version = $2', [ruleId, rule.latest_version]);
    if (prev && prev.definition_hash === c.definition_hash && prev.name === rule.name && prev.description === rule.description && prev.purpose === rule.purpose) {
      // Nothing to publish: drop the draft so the rule shows as up to date
      await q(db, 'UPDATE rule SET draft = NULL, draft_updated_at = NULL WHERE id = $1', [ruleId]);
      return { id: null, version: rule.latest_version as number, unchanged: true };
    }
  }
  const version = (rule.latest_version || 0) + 1;
  const v = await one(db, `INSERT INTO rule_version
      (rule_id, version, name, output_column, kind, description, output_type, output_values, definition, depends_on,
       readable_text, compiled_sql, compiled_pyspark, definition_hash, note, purpose)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16) RETURNING id, version`,
  [ruleId, version, rule.name, rule.output_column, c.definition.kind, rule.description, c.output_type,
    JSON.stringify(c.output_values), JSON.stringify(c.definition), JSON.stringify(c.depends_on),
    c.readable_text, c.compiled_sql, c.compiled_pyspark, c.definition_hash, note, rule.purpose]);
  await q(db, `UPDATE rule SET latest_version = $2, kind = $3, draft = NULL, draft_updated_at = NULL, updated_at = now() WHERE id = $1`,
    [ruleId, version, c.definition.kind]);
  return { ...(v as { id: string; version: number }), unchanged: false };
}
