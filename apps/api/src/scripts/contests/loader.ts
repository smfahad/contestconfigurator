import { C, G, call, compileRule, fld, kase, lit, rankOrder, tlit, type CatalogueType, type Expr, type Purpose, type RuleDefinition } from '@cc/rule-engine';
import { ruleRefs, type ContestConfig } from '@cc/contest';
import { one, q, type Db } from '../../db.ts';
import { engineContext, publishRule, takenOutputs } from '../../library.ts';

/*
 * Loads a contest built from a user story (docs/contests-user-stories): its catalogue additions,
 * its rules and the contest itself. Each contest is a StoryContest in its own module here.
 */

export type Field = { name: string; label: string; type: CatalogueType; values?: string[]; description?: string };
export interface StoryCatalogue {
  tables?: { code: string; label: string; physical_name: string; grain: string; role: 'FACT' | 'AGENT'; description: string; fields: Field[] }[];
  /** Columns added to tables that already exist */
  fields?: Record<string, Field[]>;
  /** Values added to existing ENUM columns, keyed TABLE.COLUMN */
  values?: Record<string, string[]>;
  /** BASE_METRIC list values: code, label, attrs */
  baseMetrics?: [string, string, Record<string, string>][];
}
export type StoryRule = { purpose: Purpose; name: string; output_column: string; description: string; definition: RuleDefinition };
export type Ref = { rule_id: string; rule_version_id: string };
export interface StoryContest {
  bulletin: string;
  name: string;
  /** Shown in each rule's description and version note, for example "PWP 2027 (ARVIJ-225)" */
  story: string;
  dates: { start: string; end: string; visible_until: string };
  catalogue: StoryCatalogue;
  /** In dependency order, so each can be published after the ones it reads */
  rules: () => StoryRule[];
  /** Output columns of rules this contest no longer uses; archived */
  retired?: string[];
  config: (ref: (output: string) => Ref) => ContestConfig;
}
export interface LoadReport { catalogue: string[]; rules: string[]; contest: string }

/* ---------- Helpers for writing rules ---------- */
export const def = (kind: RuleDefinition['kind'], parts: Partial<RuleDefinition>): RuleDefinition => ({
  schema_version: 1, kind, source: null, condition: null, aggregate: null, expression: null, ...parts,
});
export const ruleMaker = (story: string) => (purpose: Purpose, name: string, output_column: string, description: string, definition: RuleDefinition): StoryRule =>
  ({ purpose, name, output_column, description: `${story}. ${description}`, definition });
export const eq = (f: string, v: string) => C(f, 'EQ', lit(v));
export const isIn = (f: string, v: string[]) => C(f, 'IN', lit(v));
export const gte = (f: string, n: number) => C(f, 'GTE', lit(n));
export const money = (n: number) => `RM${n.toLocaleString('en-NZ')}`;

/* ---------- Ranking contests (D-068, D-069) ---------- */
/** Place among the candidates, by a metric then a tie-break (if the story gives one), optionally within each value of a column such as region */
export const rankAmong = (candidateFlag: string, by: string, tie: string | null, partition: string | null = null): RuleDefinition =>
  def('RANK', { rank: { among: G('ALL', [eq(candidateFlag, 'Y')]), partition, order: [rankOrder(fld(by)), ...(tie ? [rankOrder(fld(tie))] : [])] } });
/** Y when the place is within the top N */
export const withinTop = (rankColumn: string, top: number): RuleDefinition => def('FLAG', { condition: G('ALL', [C(rankColumn, 'LTE', lit(top))]) });
/** The Reward rule of a ranking contest: every category won, joined with commas, otherwise NOT A WINNER */
export function categoriesWon(cats: { flag: string; name: string }[]): RuleDefinition {
  const ifYes = (c: { flag: string; name: string }) => call('IF_YES', [fld(c.flag), tlit(c.name.toUpperCase())]);
  const list = cats.slice(1).reduce<Expr>((acc, c) => call('JOIN_LIST', [acc, ifYes(c)]), ifYes(cats[0]));
  return def('CALC', { expression: kase([[G('ANY', cats.map(c => eq(c.flag, 'Y'))), list]], tlit('NOT A WINNER')) });
}

const YN = [{ value: 'Y', label: 'Yes' }, { value: 'N', label: 'No' }];

/**
 * Brings any database up to the contest's definition, and can run again without harm: adds missing
 * catalogue tables, columns, values and base metrics; publishes each rule (by output column) only
 * when it is new or has changed; archives retired rules; and adds the contest or updates it while
 * it is a Draft.
 */
export async function loadStoryContest(db: Db, s: StoryContest): Promise<LoadReport> {
  const report: LoadReport = { catalogue: [], rules: [], contest: '' };
  const cat = s.catalogue;

  for (const t of cat.tables ?? []) {
    let row = await one(db, 'SELECT id FROM catalogue_table WHERE code = $1', [t.code]);
    if (!row) {
      row = await one(db, `INSERT INTO catalogue_table (code, label, physical_name, grain, role, description, sort_order)
        VALUES ($1, $2, $3, $4, $5, $6, (SELECT coalesce(max(sort_order) + 1, 0) FROM catalogue_table)) RETURNING id`,
      [t.code, t.label, t.physical_name, t.grain, t.role, t.description]);
      report.catalogue.push(`Added table ${t.code}`);
    }
    await addFields(db, row.id, t.code, t.fields, report);
  }
  for (const [code, fields] of Object.entries(cat.fields ?? {})) {
    const row = await one(db, 'SELECT id FROM catalogue_table WHERE code = $1', [code]);
    if (!row) throw new Error(`The catalogue has no ${code} table`);
    await addFields(db, row.id, code, fields, report);
  }
  for (const [path, values] of Object.entries(cat.values ?? {})) {
    const [table, name] = path.split('.');
    const f = await one(db, `SELECT f.id, f.allowed_values FROM catalogue_field f JOIN catalogue_table t ON t.id = f.table_id WHERE t.code = $1 AND f.name = $2`, [table, name]);
    if (!f) throw new Error(`The catalogue has no ${path} column`);
    const have = new Set((f.allowed_values as { value: string }[]).map(v => v.value));
    const add = values.filter(v => !have.has(v));
    if (!add.length) continue;
    await q(db, 'UPDATE catalogue_field SET allowed_values = $2, updated_at = now() WHERE id = $1',
      [f.id, JSON.stringify([...f.allowed_values, ...add.map(v => ({ value: v, label: v }))])]);
    report.catalogue.push(`Added ${add.map(v => `"${v}"`).join(', ')} to ${path}`);
  }
  for (const [code, label, attrs] of cat.baseMetrics ?? []) {
    if (await one(db, "SELECT 1 FROM lov WHERE list_code = 'BASE_METRIC' AND code = $1", [code])) continue;
    await q(db, `INSERT INTO lov (list_code, code, label, sort_order, attrs)
      VALUES ('BASE_METRIC', $1, $2, (SELECT coalesce(max(sort_order) + 1, 1) FROM lov WHERE list_code = 'BASE_METRIC'), $3)`, [code, label, JSON.stringify(attrs)]);
    report.catalogue.push(`Added base metric ${label}`);
  }

  const existing = await one(db, 'SELECT id, status, config FROM contest WHERE bulletin_number = $1', [s.bulletin]);
  if (existing && existing.status !== 'DRAFT') {
    report.contest = `Kept contest ${s.bulletin}: it is ${existing.status}, so it can't change`;
    return report;
  }
  // Archived first, so republishing a rule they read doesn't give them new versions (D-060)
  if (s.retired?.length) {
    const retired = await q<{ name: string }>(db, `UPDATE rule SET archived_at = now(), updated_at = now()
      WHERE output_column = ANY($1) AND archived_at IS NULL RETURNING name`, [s.retired]);
    retired.forEach(r => report.rules.push(`Archived ${r.name}`));
  }

  for (const rule of s.rules()) {
    // Read each time: rules published earlier in this loop have new versions
    const ctx = await engineContext(db);
    const have = await one(db, `SELECT r.id, r.rule_no, r.name, r.description, r.purpose, r.archived_at, v.version, v.compiled_sql, v.readable_text,
        v.definition, v.depends_on FROM rule r LEFT JOIN rule_version v ON v.rule_id = r.id AND v.version = r.latest_version WHERE r.output_column = $1`, [rule.output_column]);
    if (have?.archived_at) {
      await q(db, 'UPDATE rule SET archived_at = NULL, updated_at = now() WHERE id = $1', [have.id]);
      report.rules.push(`Unarchived ${have.name}`);
    }
    if (have?.version) {
      // Node ids are new on every load, so compare what the rule does and says, not its JSON
      const c = compileRule({ rule_no: have.rule_no, name: rule.name, output_column: rule.output_column, description: rule.description }, rule.definition,
        { ...ctx, ruleId: have.id, purpose: rule.purpose }, { takenOutputs: await takenOutputs(db, have.id) });
      if (c.compiled_sql === have.compiled_sql && c.readable_text === have.readable_text
        && have.name === rule.name && have.description === rule.description && have.purpose === rule.purpose) {
        // Same rule. If it reads older versions of rules republished meanwhile, publish it again as stored.
        const stale = (have.depends_on as { rule_id: string; version: number }[]).some(d => {
          const now = ctx.rules.find(p => p.rule_id === d.rule_id);
          return now && now.version !== d.version;
        });
        if (!stale) { report.rules.push(`Kept ${rule.name} v${have.version}`); continue; }
        await q(db, 'UPDATE rule SET draft = $2, draft_updated_at = now() WHERE id = $1', [have.id, JSON.stringify(have.definition)]);
        const v = await publishRule(db, have.id, s.story);
        report.rules.push(`Published ${rule.name} v${v.version} to read the latest versions`);
        continue;
      }
    }
    const id = have?.id ?? (await one(db, `INSERT INTO rule (name, output_column, kind, description, purpose) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [rule.name, rule.output_column, rule.definition.kind, rule.description, rule.purpose])).id;
    await q(db, `UPDATE rule SET name = $2, description = $3, purpose = $4, draft = $5, draft_updated_at = now() WHERE id = $1`,
      [id, rule.name, rule.description, rule.purpose, JSON.stringify(rule.definition)]);
    const v = await publishRule(db, id, s.story);
    report.rules.push(`Published ${rule.name} v${v.version}${v.updated.length ? `, which updated ${v.updated.map(u => u.output_column).join(', ')}` : ''}`);
  }

  const latest = new Map((await q<Ref & { output_column: string }>(db, `SELECT r.output_column, r.id AS rule_id, v.id AS rule_version_id
    FROM rule r JOIN rule_version v ON v.rule_id = r.id AND v.version = r.latest_version`)).map(x => [x.output_column, { rule_id: x.rule_id, rule_version_id: x.rule_version_id }]));
  const config = s.config(out => {
    const ref = latest.get(out);
    if (!ref) throw new Error(`No published rule gives ${out}`);
    return ref;
  });
  if (existing && shape(existing.config) === shape(config)) report.contest = `Kept contest ${s.bulletin}`;
  else {
    const id = existing
      ? (await q(db, 'UPDATE contest SET config = $2, updated_at = now() WHERE id = $1', [existing.id, JSON.stringify(config)]), existing.id)
      : (await one(db, `INSERT INTO contest (bulletin_number, name, start_date, end_date, visible_until, submission_different, config)
          VALUES ($1, $2, $3, $4, $5, false, $6) RETURNING id`, [s.bulletin, s.name, s.dates.start, s.dates.end, s.dates.visible_until, JSON.stringify(config)])).id;
    await q(db, 'DELETE FROM contest_rule WHERE contest_id = $1', [id]);
    for (const { usage, ref } of ruleRefs(config))
      await q(db, 'INSERT INTO contest_rule (contest_id, usage, rule_id, rule_version_id) VALUES ($1, $2, $3, $4)', [id, usage, ref.rule_id, ref.rule_version_id]);
    report.contest = existing ? `Updated contest ${s.bulletin} (Draft)` : `Added contest ${s.bulletin} (Draft)`;
  }
  return report;
}

/** The config with keys sorted and generated ids replaced by their order, so two loads of the same contest compare equal */
function shape(config: unknown) {
  const sorted = (v: any): any => (Array.isArray(v) ? v.map(sorted)
    : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map(k => [k, sorted(v[k])])) : v);
  const ids = new Map<string, string>();
  const collect = (v: any) => {
    if (Array.isArray(v)) v.forEach(collect);
    else if (v && typeof v === 'object') {
      if (typeof v.id === 'string' && !ids.has(v.id)) ids.set(v.id, `#${ids.size}`);
      Object.values(v).forEach(collect);
    }
  };
  const c = sorted(config);
  collect(c);
  return JSON.stringify(c, (_, v) => (typeof v === 'string' && ids.has(v) ? ids.get(v) : v));
}

async function addFields(db: Db, tableId: string, code: string, fields: Field[], report: LoadReport) {
  for (const f of fields) {
    if (await one(db, 'SELECT 1 FROM catalogue_field WHERE table_id = $1 AND name = $2', [tableId, f.name])) continue;
    await q(db, `INSERT INTO catalogue_field (table_id, name, label, data_type, allowed_values, description, sort_order)
      VALUES ($1, $2, $3, $4, $5, $6, (SELECT coalesce(max(sort_order) + 1, 0) FROM catalogue_field WHERE table_id = $1))`,
    [tableId, f.name, f.label, f.type, JSON.stringify(f.values?.map(v => (v === 'Y' || v === 'N' ? YN.find(x => x.value === v)! : { value: v, label: v })) ?? []), f.description ?? '']);
    report.catalogue.push(`Added column ${code}.${f.name}`);
  }
}
