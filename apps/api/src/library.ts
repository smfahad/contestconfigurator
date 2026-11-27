import {
  combinedPy, combinedSql, compileRule, computeStages,
  type Catalogue, type CompiledRule, type DependsOn, type PublishedRule, type RuleDefinition, type RuleKind, type RulePart,
} from '@cc/rule-engine';
import { normaliseConfig, ruleRefs, withLatestRules, type ContestConfig } from '@cc/contest';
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

/** The versions given and every version they read, all the way down (D-057) */
export async function closureParts(db: Db, deps: { rule_id: string; version: number }[]): Promise<RulePart[]> {
  if (!deps.length) return [];
  return q(db, `WITH RECURSIVE need(rule_id, version) AS (
      SELECT (d->>'rule_id')::uuid, (d->>'version')::int FROM jsonb_array_elements($1::jsonb) d
      UNION
      SELECT (d->>'rule_id')::uuid, (d->>'version')::int
      FROM need n JOIN rule_version v ON v.rule_id = n.rule_id AND v.version = n.version, jsonb_array_elements(v.depends_on) d
    )
    SELECT v.rule_id, r.rule_no, v.name, v.version, v.output_column, v.kind, v.definition, v.readable_text,
      v.compiled_sql, v.compiled_pyspark, v.depends_on
    FROM need n JOIN rule_version v ON v.rule_id = n.rule_id AND v.version = n.version JOIN rule r ON r.id = v.rule_id`,
  [JSON.stringify(deps.map(d => ({ rule_id: d.rule_id, version: d.version })))]);
}

/** The rule with everything it reads built in, as stored on each version (D-060) */
async function combinedCode(db: Db, catalogue: Catalogue, v: { output_column: string; kind: RuleKind; compiled_sql: string; compiled_pyspark: string; depends_on: DependsOn[] }) {
  const parts = await closureParts(db, v.depends_on);
  const own = { output_column: v.output_column, kind: v.kind, sql: v.compiled_sql, py: v.compiled_pyspark, deps: v.depends_on };
  return { combined_sql: combinedSql(own, parts, catalogue), combined_pyspark: combinedPy(own, parts, catalogue) };
}

/**
 * Rebuilds the stored combined code of every version. It lists the catalogue's agent-level
 * columns, so it is refreshed when those change; the rule's own compiled code never is.
 */
export async function refreshCombined(db: Db) {
  const catalogue = await loadCatalogue(db);
  const rows = await q(db, 'SELECT id, output_column, kind, compiled_sql, compiled_pyspark, depends_on, combined_sql, combined_pyspark FROM rule_version');
  let changed = 0;
  for (const v of rows) {
    const c = await combinedCode(db, catalogue, v);
    if (c.combined_sql === v.combined_sql && c.combined_pyspark === v.combined_pyspark) continue;
    await q(db, 'UPDATE rule_version SET combined_sql = $2, combined_pyspark = $3 WHERE id = $1', [v.id, c.combined_sql, c.combined_pyspark]);
    changed++;
  }
  return { versions: rows.length, changed };
}

interface Header { name: string; description: string; purpose: string }
/** Saves a compiled rule as the rule's next version, with its combined code */
async function insertVersion(db: Db, ruleId: string, version: number, h: Header & { output_column: string }, c: CompiledRule, note: string, catalogue: Catalogue) {
  const combined = await combinedCode(db, catalogue, { output_column: h.output_column, kind: c.definition.kind, compiled_sql: c.compiled_sql, compiled_pyspark: c.compiled_pyspark, depends_on: c.depends_on });
  const v = await one(db, `INSERT INTO rule_version
      (rule_id, version, name, output_column, kind, description, output_type, output_values, definition, depends_on,
       readable_text, compiled_sql, compiled_pyspark, definition_hash, note, purpose, combined_sql, combined_pyspark)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18) RETURNING id, version`,
  [ruleId, version, h.name, h.output_column, c.definition.kind, h.description, c.output_type,
    JSON.stringify(c.output_values), JSON.stringify(c.definition), JSON.stringify(c.depends_on),
    c.readable_text, c.compiled_sql, c.compiled_pyspark, c.definition_hash, note, h.purpose, combined.combined_sql, combined.combined_pyspark]);
  return v as { id: string; version: number };
}

export interface AutoUpdate { rule_id: string; rule_no: number; output_column: string; version: number; reads: string[] }
export interface Skipped { rule_id: string; rule_no: number; output_column: string; why: string }

const STALE = `EXISTS (SELECT 1 FROM jsonb_array_elements(v.depends_on) d JOIN rule x ON x.id = (d->>'rule_id')::uuid
  WHERE (d->>'version')::int < x.latest_version)`;

/**
 * Gives every rule whose latest version reads an older version of another rule a new version
 * that reads the latest one, all the way down the chain (D-060). Rules go in stage order, so
 * a rule that reads two updated rules gets one new version reading both. Old versions never
 * change. A rule with an unpublished draft keeps its draft. Archived rules keep their pins, and
 * rules that no longer compile against the new versions are left as they are. Both are reported
 * when they read a rule changed now (`changed`: the rule just published), or always when
 * `changed` isn't given, as in the refresh script.
 */
export async function updateDependents(db: Db, changed?: string[]) {
  const updated: AutoUpdate[] = [], skipped: Skipped[] = [];
  const touched = changed ? new Set(changed) : null;
  const readsChanged = (deps: DependsOn[]) => !touched || deps.some(d => touched.has(d.rule_id));
  const skip = new Set<string>();
  for (;;) {
    const stale = await q(db, `SELECT r.id, r.rule_no, r.latest_version, v.name, v.description, v.purpose, v.output_column, v.definition, v.depends_on
      FROM rule r JOIN rule_version v ON v.rule_id = r.id AND v.version = r.latest_version
      WHERE r.archived_at IS NULL AND ${STALE}`);
    const stages = await libraryStages(db);
    const next = stale.filter(r => !skip.has(r.id))
      .sort((a, b) => (stages.get(a.id) ?? 0) - (stages.get(b.id) ?? 0) || a.rule_no - b.rule_no)[0];
    if (!next) break;
    await one(db, 'SELECT id FROM rule WHERE id = $1 FOR UPDATE', [next.id]);
    const ctx = await engineContext(db);
    const header = { rule_no: next.rule_no, name: next.name, output_column: next.output_column, description: next.description };
    const c = compileRule(header, next.definition as RuleDefinition, { ...ctx, ruleId: next.id, purpose: next.purpose });
    if (c.issues.length) {
      skip.add(next.id);
      if (readsChanged(next.depends_on)) skipped.push({ rule_id: next.id, rule_no: next.rule_no, output_column: next.output_column, why: `It no longer works with the new versions: ${c.issues[0].msg}` });
      continue;
    }
    const before = new Map((next.depends_on as DependsOn[]).map(d => [d.rule_id, d.version]));
    const reads = c.depends_on.filter(d => before.get(d.rule_id) !== d.version).map(d => `${d.output_column} v${d.version}`);
    const version = next.latest_version + 1;
    await insertVersion(db, next.id, version, { ...next }, c, `Updated automatically: reads ${reads.join(', ')}`, ctx.catalogue);
    await q(db, 'UPDATE rule SET latest_version = $2, updated_at = now() WHERE id = $1', [next.id, version]);
    touched?.add(next.id);
    updated.push({ rule_id: next.id, rule_no: next.rule_no, output_column: next.output_column, version, reads });
  }
  const archived = await q(db, `SELECT r.id, r.rule_no, v.output_column, v.depends_on FROM rule r
    JOIN rule_version v ON v.rule_id = r.id AND v.version = r.latest_version WHERE r.archived_at IS NOT NULL AND ${STALE} ORDER BY r.rule_no`);
  for (const a of archived.filter(x => readsChanged(x.depends_on)))
    skipped.push({ rule_id: a.id, rule_no: a.rule_no, output_column: a.output_column, why: 'It is archived, so it keeps reading the older versions' });
  return { updated, skipped };
}

/** Moves draft contests that use these rules to the rules' latest versions (D-060). Others keep their pins (D-008). */
export async function moveDraftContests(db: Db, ruleIds: string[]) {
  if (!ruleIds.length) return [];
  const latest = new Map((await q<{ id: string; vid: string }>(db, `SELECT r.id, v.id AS vid FROM rule r
    JOIN rule_version v ON v.rule_id = r.id AND v.version = r.latest_version WHERE r.id = ANY($1::uuid[])`, [ruleIds])).map(r => [r.id, r.vid]));
  const contests = await q(db, `SELECT DISTINCT c.id, c.name, c.config FROM contest c JOIN contest_rule cr ON cr.contest_id = c.id
    WHERE c.status = 'DRAFT' AND cr.rule_id = ANY($1::uuid[])`, [ruleIds]);
  const moved: { id: string; name: string; uses: number }[] = [];
  for (const k of contests) {
    const { config, moved: n } = withLatestRules(normaliseConfig(k.config as ContestConfig), latest);
    if (!n) continue;
    await q(db, 'UPDATE contest SET config = $2, updated_at = now() WHERE id = $1', [k.id, JSON.stringify(config)]);
    await q(db, 'DELETE FROM contest_rule WHERE contest_id = $1', [k.id]);
    for (const { usage, ref } of ruleRefs(config))
      await q(db, 'INSERT INTO contest_rule (contest_id, usage, rule_id, rule_version_id) VALUES ($1, $2, $3, $4)', [k.id, usage, ref.rule_id, ref.rule_version_id]);
    moved.push({ id: k.id, name: k.name, uses: n });
  }
  return moved;
}

/**
 * Validates and compiles a rule's draft and saves it as the next version. Then every rule that
 * reads it gets a new version too, and draft contests move to the new versions (D-060).
 */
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
    const prev = await one(db, 'SELECT definition_hash, name, description, purpose, depends_on FROM rule_version WHERE rule_id = $1 AND version = $2', [ruleId, rule.latest_version]);
    // The same definition reading newer versions of other rules is still a change
    if (prev && prev.definition_hash === c.definition_hash && prev.name === rule.name && prev.description === rule.description
      && prev.purpose === rule.purpose && JSON.stringify(prev.depends_on) === JSON.stringify(c.depends_on)) {
      // Nothing to publish: drop the draft so the rule shows as up to date
      await q(db, 'UPDATE rule SET draft = NULL, draft_updated_at = NULL WHERE id = $1', [ruleId]);
      return { id: null, version: rule.latest_version as number, unchanged: true, updated: [], skipped: [], contests_moved: [] };
    }
  }
  const version = (rule.latest_version || 0) + 1;
  const v = await insertVersion(db, ruleId, version, rule, c, note, ctx.catalogue);
  await q(db, `UPDATE rule SET latest_version = $2, kind = $3, draft = NULL, draft_updated_at = NULL, updated_at = now() WHERE id = $1`,
    [ruleId, version, c.definition.kind]);
  const { updated, skipped } = await updateDependents(db, [ruleId]);
  const contests_moved = await moveDraftContests(db, [ruleId, ...updated.map(u => u.rule_id)]);
  return { ...v, unchanged: false, updated, skipped, contests_moved };
}

