import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  C, G, call, combinedJson, combinedPy, combinedSql, compileRule, fld, kase, lit, nlit, sampleCatalogue, tlit,
  type PublishedRule, type RuleDefinition, type RulePart,
} from '../src/index.ts';

/*
 * A complex, nested rule set: five levels, a diamond (DEC_AVG_CASE and DEC_TIER both read
 * DEC_FYP), an aggregate read at levels 2 and 3, CASE inside CASE, NONE inside ALL inside ANY,
 * every date option, division, a template slot, and DEC_TPC read at two versions.
 * The same set was run on test data in DuckDB (SQL) and sqlframe (PySpark) on 18 Nov 2026 and
 * matched values worked out by hand; these tests keep its structure from regressing.
 */
function build() {
  const catalogue = sampleCatalogue();
  const published: PublishedRule[] = [];
  const parts: RulePart[] = [];
  const ids = new Map<string, string>(); // output column -> rule_id
  const def = (kind: RuleDefinition['kind'], p: Partial<RuleDefinition>): RuleDefinition =>
    ({ schema_version: 1, kind, source: null, condition: null, aggregate: null, expression: null, ...p });

  let no = 100;
  function publish(output: string, purpose: any, d: RuleDefinition) {
    const existing = published.find(p => p.output_column === output);
    const rule_id = existing?.rule_id ?? `rule-${output.toLowerCase()}`;
    const rule_no = existing?.rule_no ?? ++no;
    const version = existing ? existing.version + 1 : 1;
    const c = compileRule({ rule_no, name: `${output}_RULE`, output_column: output, description: '' }, d,
      { catalogue, rules: published.filter(p => p.rule_id !== rule_id), ruleId: rule_id, purpose });
    if (c.issues.length) throw new Error(`${output}: ${c.issues.map(i => i.msg).join('; ')}`);
    const pub: PublishedRule = { rule_id, rule_no, version, name: `${output}_RULE`, output_column: output, kind: d.kind, purpose,
      output_type: c.output_type, output_values: c.output_values, depends_on: c.depends_on.map(x => x.rule_id) };
    if (existing) Object.assign(existing, pub); else published.push(pub);
    ids.set(output, rule_id);
    const part: RulePart = { rule_id, rule_no, name: `${output}_RULE`, version, output_column: output, kind: d.kind,
      definition: c.definition, readable_text: c.readable_text, compiled_sql: c.compiled_sql, compiled_pyspark: c.compiled_pyspark, depends_on: c.depends_on };
    parts.push(part);
    return part;
  }

  const any = (...c: any[]) => G('ANY', c), all = (...c: any[]) => G('ALL', c), none = (...c: any[]) => G('NONE', c);

  // ---- Level 1 ----
  publish('DEC_FYP', 'DERIVATION', def('AGGREGATE', { source: 'PRODUCTION_FACT', aggregate: { fn: 'SUM',
    expr: kase([[all(C('EVENTTYPEID', 'EQ', lit('REVERSAL'))), call('SUBTRACT', [nlit(0), fld('FYP')])]], fld('FYP')),
    filter: all(C('BUSINESS_DATE', 'IN_CONTEST_PERIOD', null), none(C('PRODUCT_TYPE', 'EQ', lit('Group Life')))) } }));
  publish('DEC_POLICIES', 'DERIVATION', def('AGGREGATE', { source: 'PRODUCTION_FACT', aggregate: { fn: 'SUM',
    expr: kase([[all(C('EVENTTYPEID', 'IN', lit(['NEW_BUSINESS', 'TOP_UP']))), nlit(1)]], nlit(0)),
    filter: all(C('BUSINESS_DATE', 'IN_SUBMISSION_PERIOD', null)) } }));
  publish('DEC_FYC_RECENT', 'DERIVATION', def('AGGREGATE', { source: 'MDRT_FYC_FACT', aggregate: { fn: 'SUM', expr: fld('FYC'),
    filter: all(C('BUSINESS_DATE', 'WITHIN', { type: 'window', amount: 3, unit: 'months', anchor: 'contest.end_date' } as any)) } }));
  publish('DEC_TENURED', 'GENERAL', def('FLAG', { condition: all(
    C('APPOINTMENT_DATE', 'LTE', { type: 'relative_date', amount: 12, unit: 'months', dir: 'before', anchor: 'segment.as_on_date' })) }));
  const tpcV1 = publish('DEC_TPC', 'GENERAL', def('CALC', { expression: call('ADD', [
    call('COALESCE', [fld('PART_A_WITH_REPRICING'), nlit(0)]),
    call('LEAST', [call('COALESCE', [fld('PART_B_WITH_REPRICING'), nlit(0)]), call('MULTIPLY', [call('COALESCE', [fld('PART_A_WITH_REPRICING'), nlit(0)]), nlit(0.25)])]),
  ]) }));

  // ---- Level 2 ----
  publish('DEC_AVG_CASE', 'GENERAL', def('CALC', { expression: call('ROUND', [call('DIVIDE', [fld('DEC_FYP'), fld('DEC_POLICIES')])], { dp: 2 }) }));
  publish('DEC_TIER', 'GENERAL', def('CALC', { expression: kase([
    [all(C('DEC_FYP', 'GTE', lit(100000)), C('DEC_TENURED', 'EQ', lit('Y'))),
      kase([[all(C('DEC_FYC_RECENT', 'GTE', lit(20000))), tlit('GOLD')]], tlit('SILVER'))],
    [all(C('DEC_FYP', 'GTE', lit(50000))), tlit('BRONZE')],
  ], tlit('NONE')) }));

  // ---- Level 3: a diamond (both read DEC_FYP), and DEC_POLICIES read again ----
  publish('DEC_QUALIFIER', 'MILESTONE', def('FLAG', { condition: all(
    any(C('DEC_TIER', 'EQ', lit('GOLD')), all(C('DEC_TIER', 'EQ', lit('SILVER')), C('DEC_AVG_CASE', 'GTE', lit(5000)))),
    none(C('DEC_TPC', 'LT', lit(1000))),
    C('DEC_POLICIES', 'GTE', lit(2)),
  ) }));

  // ---- Level 4 and 5 ----
  publish('DEC_BONUS', 'GENERAL', def('CALC', { expression: call('ADD', [
    kase([[all(C('DEC_QUALIFIER', 'EQ', lit('Y'))), call('GREATEST', [call('MULTIPLY', [fld('DEC_FYP'), nlit(0.05)]), nlit(1000)])]], nlit(0)),
    call('MULTIPLY', [call('COALESCE', [fld('DEC_FYC_RECENT'), nlit(0)]), nlit(0.01)]),
  ]) }));
  publish('DEC_TOP', 'REWARD', def('FLAG', { condition: all(C('DEC_BONUS', 'GTE', lit(6000)), C('DEC_TIER', 'EQ', lit('GOLD'))) }));

  // ---- A template rule ----
  publish('DEC_BASE', 'DERIVATION', def('AGGREGATE', { source: 'PRODUCTION_FACT', aggregate: { fn: 'SUM', expr: fld('$BASE_METRIC'),
    filter: all(C('BUSINESS_DATE', 'IN_CONTEST_PERIOD', null)) } }));

  // ---- Two versions: DEC_TPC v2 doubles the part B cap; DEC_QUALIFIER stays pinned to v1 ----
  publish('DEC_TPC', 'GENERAL', def('CALC', { expression: call('ADD', [
    call('COALESCE', [fld('PART_A_WITH_REPRICING'), nlit(0)]),
    call('LEAST', [call('COALESCE', [fld('PART_B_WITH_REPRICING'), nlit(0)]), call('MULTIPLY', [call('COALESCE', [fld('PART_A_WITH_REPRICING'), nlit(0)]), nlit(0.5)])]),
  ]) }));
  publish('DEC_CLASH', 'GENERAL', def('FLAG', { condition: all(C('DEC_TPC', 'GTE', lit(1000)), C('DEC_QUALIFIER', 'EQ', lit('Y'))) }));
  const latest = (o: string) => parts.filter(p => p.output_column === o).at(-1)!;
  const own = (o: string) => { const p = latest(o); return { output_column: o, kind: p.kind, sql: p.compiled_sql, py: p.compiled_pyspark, deps: p.depends_on }; };
  return { catalogue, parts, latest, own };
}
const steps = (sql: string) => [...sql.matchAll(/^(rul_\d{3}_v\d+) AS \($/gm)].map(m => m[1]);
const stepOf = (sql: string, name: string) => { const i = sql.indexOf(`\n${name} AS (`); return sql.slice(i, sql.indexOf('\n)', i + 1)); };

test('complex set: the deepest rule builds in all 9 rules it reads, each once, before its readers', () => {
  const { catalogue, parts, own } = build();
  const sql = combinedSql(own('DEC_TOP'), parts, catalogue);
  const got = steps(sql);
  assert.deepEqual(got, ['rul_101_v1', 'rul_102_v1', 'rul_103_v1', 'rul_104_v1', 'rul_105_v1', 'rul_106_v1', 'rul_107_v1', 'rul_108_v1', 'rul_109_v1']);
  assert.doesNotMatch(sql, /contest_agent_table/);
  // The diamond: both level-2 rules read the one DEC_FYP step
  assert.match(stepOf(sql, 'rul_106_v1'), /LEFT JOIN rul_101_v1 USING/);
  assert.match(stepOf(sql, 'rul_107_v1'), /LEFT JOIN rul_101_v1 USING/);
  // DEC_POLICIES is read at level 2 and again at level 3
  assert.match(stepOf(sql, 'rul_106_v1'), /LEFT JOIN rul_102_v1 USING/);
  assert.match(stepOf(sql, 'rul_108_v1'), /LEFT JOIN rul_102_v1 USING/);
});

test('complex set: a rule read at two versions gets two SQL steps, each reader joins its own, and PySpark stops', () => {
  const { catalogue, parts, own } = build();
  const sql = combinedSql(own('DEC_CLASH'), parts, catalogue);
  assert.ok(steps(sql).includes('rul_105_v1') && steps(sql).includes('rul_105_v2'));
  assert.match(stepOf(sql, 'rul_108_v1'), /LEFT JOIN rul_105_v1 USING/);
  assert.doesNotMatch(stepOf(sql, 'rul_108_v1'), /rul_105_v2/);
  const tail = sql.slice(sql.indexOf('-- The rule itself'));
  assert.match(tail, /LEFT JOIN rul_105_v2 USING/);
  assert.doesNotMatch(tail, /rul_105_v1/);
  assert.match(combinedPy(own('DEC_CLASH'), parts, catalogue), /^raise ValueError\("DEC_TPC is read at v1 and v2\./m);
});

test('complex set: PySpark adds the 9 rules in the same order as the SQL, then the rule itself', () => {
  const { catalogue, parts, own } = build();
  const py = combinedPy(own('DEC_TOP'), parts, catalogue);
  const order = [...py.matchAll(/^# ---- RUL-(\d+) /gm)].map(m => Number(m[1]));
  assert.deepEqual(order, [101, 102, 103, 104, 105, 106, 107, 108, 109]);
  assert.ok(py.indexOf('# ---- The rule itself ----') > py.indexOf('# ---- RUL-109'));
  assert.doesNotMatch(py, /raise ValueError/);
});

test('complex set: the JSON lists each rule read once, in stage order, after what it reads', () => {
  const { parts, latest } = build();
  const top = latest('DEC_TOP');
  const j = combinedJson({ output_column: 'DEC_TOP' }, top.depends_on, parts);
  assert.deepEqual(j.reads_rules.map(r => r.stage), [1, 1, 1, 1, 1, 2, 2, 3, 4]);
  const pos = new Map(j.reads_rules.map((r, i) => [r.output_column, i]));
  for (const r of j.reads_rules) for (const d of r.depends_on) assert.ok(pos.get(d.output_column)! < pos.get(r.output_column)!, `${r.output_column} after ${d.output_column}`);
});

test('complex set: the template rule keeps its slot in SQL and declares it in PySpark', () => {
  const { catalogue, parts, own } = build();
  assert.match(combinedSql(own('DEC_BASE'), parts, catalogue), /SUM\(\{base_metric\}\)/);
  assert.match(combinedPy(own('DEC_BASE'), parts, catalogue), /^base_metric = ""/m);
});
