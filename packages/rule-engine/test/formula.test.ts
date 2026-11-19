import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  C, G, K, X, call, combinedSql, compileRule, fld, nlit, sampleCatalogue,
  type Catalogue, type PublishedRule, type RuleDefinition, type RulePart,
} from '../src/index.ts';

/*
 * "% of" and formula conditions (D-061), using the DERIVED_MDRT_FYP formula as written:
 *   IF 100% of YTD FYP Combined + 10% of FYP YTD Group Insurance + 6% of YTD FYP SP is at least 50% of 398,400
 *   AND 6% of YTD FYP Unit Trust is at least 0
 *   THEN (that) + 6% of YTD FYP Unit Trust ELSE (that)
 */
const pct = (p: number, e: ReturnType<typeof fld>) => call('PERCENT_OF', [nlit(p), e]);
const catalogue = (): Catalogue => {
  const c = sampleCatalogue();
  c.tables.push({ code: 'AGENT_PRODUCTION_CONTEST', label: 'Agent Production Contest', physical_name: 'metric_store.agent_production_contest', role: 'FACT', fields: [
    { name: 'AGENT_CODE', label: 'Agent code', type: 'STRING' }, { name: 'PRODUCTION_DATE', label: 'Production date', type: 'DATE' },
    { name: 'YTD_FYP_COMBINED', label: 'YTD FYP Combined', type: 'NUMBER' }, { name: 'FYP_YTD_GROUP_INSURANCE', label: 'FYP YTD Group Insurance', type: 'NUMBER' },
    { name: 'YTD_FYP_SP', label: 'YTD FYP SP', type: 'NUMBER' }, { name: 'YTD_FYP_UNIT_TRUST', label: 'YTD FYP Unit Trust', type: 'NUMBER' },
  ] });
  return c;
};
const COLS = { YTD_FYP_COMBINED: 'MDRT_YTD_FYP_COMBINED', FYP_YTD_GROUP_INSURANCE: 'MDRT_FYP_YTD_GROUP_INSURANCE', YTD_FYP_SP: 'MDRT_YTD_FYP_SP', YTD_FYP_UNIT_TRUST: 'MDRT_YTD_FYP_UNIT_TRUST' };
const sumOf = (col: string): RuleDefinition => ({ schema_version: 1, kind: 'AGGREGATE', source: 'AGENT_PRODUCTION_CONTEST', condition: null, expression: null,
  aggregate: { fn: 'SUM', expr: fld(col), filter: G('ALL', [C('PRODUCTION_DATE', 'IN_CONTEST_PERIOD', null)]) } });
function mdrt(): RuleDefinition {
  const base = () => call('ADD', [call('ADD', [pct(100, fld(COLS.YTD_FYP_COMBINED)), pct(10, fld(COLS.FYP_YTD_GROUP_INSURANCE))]), pct(6, fld(COLS.YTD_FYP_SP))]);
  const ut = () => pct(6, fld(COLS.YTD_FYP_UNIT_TRUST));
  return { schema_version: 1, kind: 'CALC', source: null, condition: null, aggregate: null, expression: {
    id: 'case', type: 'case', else: base(),
    whens: [{ id: 'w', when: G('ALL', [K(base(), 'GTE', pct(50, nlit(398400))), K(ut(), 'GTE', nlit(0))]), then: call('ADD', [base(), ut()]) }],
  } };
}
function publishAll() {
  const cat = catalogue(), published: PublishedRule[] = [], parts: RulePart[] = [];
  let no = 0;
  const publish = (out: string, d: RuleDefinition, purpose: any) => {
    const rule_id = `r-${out}`, rule_no = ++no;
    const c = compileRule({ rule_no, name: out, output_column: out, description: '' }, d, { catalogue: cat, rules: published, ruleId: rule_id, purpose });
    published.push({ rule_id, rule_no, version: 1, name: out, output_column: out, kind: d.kind, purpose, output_type: c.output_type, output_values: c.output_values, depends_on: c.depends_on.map(x => x.rule_id) });
    parts.push({ rule_id, rule_no, name: out, version: 1, output_column: out, kind: d.kind, definition: c.definition, readable_text: c.readable_text, compiled_sql: c.compiled_sql, compiled_pyspark: c.compiled_pyspark, depends_on: c.depends_on });
    return c;
  };
  Object.entries(COLS).forEach(([col, out]) => publish(out, sumOf(col), 'GENERAL'));
  return { cat, parts, rule: publish('DERIVED_MDRT_FYP', mdrt(), 'DERIVATION') };
}

test('"% of" reads as written and compiles to value × percent ÷ 100', () => {
  const { rule } = publishAll();
  assert.deepEqual(rule.issues, []);
  assert.equal(rule.output_type, 'NUMBER');
  assert.equal(rule.readable_text,
    'DERIVED_MDRT_FYP = if (100% of MDRT_YTD_FYP_COMBINED + 10% of MDRT_FYP_YTD_GROUP_INSURANCE) + 6% of MDRT_YTD_FYP_SP is at least 50% of 398,400'
    + ' and 6% of MDRT_YTD_FYP_UNIT_TRUST is at least 0'
    + ' then ((100% of MDRT_YTD_FYP_COMBINED + 10% of MDRT_FYP_YTD_GROUP_INSURANCE) + 6% of MDRT_YTD_FYP_SP) + 6% of MDRT_YTD_FYP_UNIT_TRUST;'
    + ' otherwise (100% of MDRT_YTD_FYP_COMBINED + 10% of MDRT_FYP_YTD_GROUP_INSURANCE) + 6% of MDRT_YTD_FYP_SP.');
  assert.match(rule.compiled_sql, /WHEN \(\(MDRT_YTD_FYP_COMBINED \* 100 \/ 100\) \+ \(MDRT_FYP_YTD_GROUP_INSURANCE \* 10 \/ 100\)\) \+ \(MDRT_YTD_FYP_SP \* 6 \/ 100\) >= 398400 \* 50 \/ 100\n/);
  assert.match(rule.compiled_sql, /AND MDRT_YTD_FYP_UNIT_TRUST \* 6 \/ 100 >= 0\n/);
  assert.match(rule.compiled_pyspark, /\(F\.col\("MDRT_YTD_FYP_UNIT_TRUST"\) \* F\.lit\(6\) \/ 100\) >= F\.lit\(0\)\)/);
});

test('fields inside formula conditions are pinned, so the rules they read are built in', () => {
  const { cat, parts, rule } = publishAll();
  assert.deepEqual(rule.depends_on.map(d => d.output_column).sort(), Object.values(COLS).sort());
  const sql = combinedSql({ sql: rule.compiled_sql, deps: rule.depends_on }, parts, cat);
  for (const n of [1, 2, 3, 4]) assert.match(sql, new RegExp(`^rul_00${n}_v1 AS \\($`, 'm'));
  assert.doesNotMatch(sql, /contest_agent_table/);
});

test('formula conditions work in a Yes / No flag and an aggregate filter, and are checked', () => {
  const cat = catalogue();
  const flag: RuleDefinition = { schema_version: 1, kind: 'FLAG', source: null, aggregate: null, expression: null,
    condition: G('ANY', [K(call('ADD', [fld('PART_A_WITH_REPRICING'), fld('PART_B_WITH_REPRICING')]), 'GT', pct(25, fld('PART_A_WITHOUT_REPRICING')))]) };
  const c = compileRule({ name: 'X', output_column: 'X_FLAG', description: '' }, flag, { catalogue: cat, rules: [] });
  assert.deepEqual(c.issues, []);
  assert.match(c.compiled_sql, /WHEN PART_A_WITH_REPRICING \+ PART_B_WITH_REPRICING > PART_A_WITHOUT_REPRICING \* 25 \/ 100\n/);
  assert.match(c.compiled_pyspark, /\(\(F\.col\("PART_A_WITH_REPRICING"\) \+ F\.col\("PART_B_WITH_REPRICING"\)\) > \(F\.col\("PART_A_WITHOUT_REPRICING"\) \* F\.lit\(25\) \/ 100\)\)/);
  const filtered = sumOf('YTD_FYP_COMBINED');
  filtered.aggregate!.filter = G('ALL', [K(pct(10, fld('YTD_FYP_SP')), 'LTE', fld('FYP_YTD_GROUP_INSURANCE'))]);
  const a = compileRule({ name: 'A', output_column: 'A_SUM', description: '' }, filtered, { catalogue: cat, rules: [] });
  assert.deepEqual(a.issues, []);
  assert.match(a.compiled_sql, /WHERE YTD_FYP_SP \* 10 \/ 100 <= FYP_YTD_GROUP_INSURANCE\n/);
  // Gaps, text and If / then inside are reported on the condition
  const bad: RuleDefinition = { ...flag, condition: G('ALL', [K(X(), 'GTE', fld('AGENT_NAME')), K(fld('PART_A_WITH_REPRICING'), 'IN', nlit(1))]) };
  const msgs = compileRule({ name: 'B', output_column: 'B_FLAG', description: '' }, bad, { catalogue: cat, rules: [] }).issues.map(i => i.msg);
  assert.ok(msgs.includes('Formula condition: fill 1 empty slot'), msgs.join(' | '));
  assert.ok(msgs.includes('Formula condition: both sides must be numbers, not text'), msgs.join(' | '));
  assert.ok(msgs.includes('Formula condition: choose how to compare'), msgs.join(' | '));
});
