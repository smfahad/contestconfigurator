import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compileRule, computeStages, sampleCatalogue, sampleRules, type PublishedRule, type RuleDefinition } from '../src/index.ts';

// Publishes the sample rules in order, as the seed does, and returns what each compiled to
function publishAll() {
  const catalogue = sampleCatalogue();
  const published: PublishedRule[] = [];
  const out = sampleRules().map((s, i) => {
    const rule_id = `r${i + 1}`;
    const c = compileRule({ ...s.header, rule_no: i + 1 }, s.definition, { catalogue, rules: published, ruleId: rule_id, purpose: s.purpose });
    published.push({ rule_id, rule_no: i + 1, version: 1, name: s.header.name, output_column: s.header.output_column,
      kind: s.definition.kind, purpose: s.purpose, output_type: c.output_type, output_values: c.output_values, depends_on: c.depends_on.map(d => d.rule_id) });
    return { ...s.header, ...c };
  });
  return { out, published };
}

test('every sample rule compiles without issues', () => {
  for (const r of publishAll().out) assert.deepEqual(r.issues, [], r.name);
});

test('flag with a date range', () => {
  const r = publishAll().out[0];
  assert.match(r.compiled_sql, /WHEN APPOINTMENT_DATE BETWEEN DATE'2025-10-01' AND DATE'2026-12-31'/);
  assert.equal(r.output_type, 'FLAG');
});

test('aggregate with the contest period filter', () => {
  const r = publishAll().out[3];
  assert.match(r.compiled_sql, /SUM\(FYC\) AS DERIVED_FYC\nFROM gold\.contest\.mdrt_fyc_fact\nWHERE BUSINESS_DATE BETWEEN :contest_start_date AND :contest_end_date\nGROUP BY AGENT_CODE;/);
  assert.match(r.compiled_pyspark, /\.where\(\n {8}F\.col\("BUSINESS_DATE"\)\.between\(start, end\)/);
});

test('MIN(a, b) maps to least and the top-level sum is bracketed in PySpark', () => {
  const r = publishAll().out[5];
  assert.match(r.compiled_sql, /PART_A_WITH_REPRICING \+ least\(PART_B_WITH_REPRICING, PART_A_WITH_REPRICING \* 0\.25\)/);
  assert.match(r.compiled_pyspark, /\(F\.col\("PART_A_WITH_REPRICING"\) \+ F\.least/);
});

test('rules that read other rules are pinned to their versions and staged', () => {
  const { out, published } = publishAll();
  const minTpc = out[7];
  assert.deepEqual(minTpc.depends_on.map(d => d.output_column).sort(), ['DERIVED_TPC_WITHOUT_REPRICING', 'DERIVED_TPC_WITH_REPRICING', 'NON_ROOKIE', 'ROOKIE_AGENT']);
  const stages = computeStages(published.map(p => ({ id: p.rule_id, deps: p.depends_on })));
  assert.equal(stages.get('r1'), 1);
  assert.equal(stages.get('r9'), 2);
  assert.equal(stages.get('r18'), 3);
});

test('a CASE that returns fixed text becomes a pick list', () => {
  const r = publishAll().out[17];
  assert.equal(r.output_type, 'TEXT');
  assert.deepEqual(r.output_values, ['TOT', 'COT', 'MDRT', 'NOT QUALIFIED']);
});

test('a rule cannot read its own output or anything built from it', () => {
  const { published } = publishAll();
  const readsMdrtFyp: RuleDefinition = { schema_version: 1, kind: 'FLAG', source: null, aggregate: null, expression: null,
    condition: { id: 'g', type: 'group', mode: 'ALL', children: [{ id: 'c', type: 'condition', field: 'MDRT_FYP', operator: 'EQ', value: { type: 'literal', value: 'Y' } }] } };
  const hdr = { name: 'X', output_column: 'X_OUT', description: '' };
  // COT_FYP (r12) has nothing to do with MDRT_FYP
  assert.deepEqual(compileRule(hdr, readsMdrtFyp, { catalogue: sampleCatalogue(), rules: published, ruleId: 'r12' }).issues, []);
  // MDRT_FYP is built from DERIVED_FYP (r3), so r3 can't read it
  const blocked = compileRule(hdr, readsMdrtFyp, { catalogue: sampleCatalogue(), rules: published, ruleId: 'r3' });
  assert.match(blocked.issues[0].msg, /MDRT_FYP isn't available/);
});

test('incomplete rules report issues and show gaps in SQL', () => {
  const c = compileRule({ name: '', output_column: 'bad name', description: '' },
    { schema_version: 1, kind: 'FLAG', source: null, aggregate: null, expression: null,
      condition: { id: 'g', type: 'group', mode: 'ALL', children: [{ id: 'c', type: 'condition', field: '', operator: '', value: null }] } },
    { catalogue: sampleCatalogue(), rules: [] });
  assert.ok(c.issues.some(i => i.msg === 'Add a rule name'));
  assert.ok(c.issues.some(i => i.msg.startsWith('Output column')));
  assert.ok(c.issues.some(i => i.msg === 'Choose a field'));
  assert.match(c.compiled_sql, /«incomplete»/);
});

test('derivation templates use the base metric placeholder', () => {
  const r = publishAll().out.find(x => x.output_column === 'PRODUCTION')!;
  assert.deepEqual(r.issues, []);
  assert.match(r.compiled_sql, /THEN \{base_metric\} \* 0\.06/);
  assert.match(r.compiled_sql, /ELSE \{base_metric\}/);
  assert.match(r.compiled_pyspark, /F\.col\(base_metric\) \* F\.lit\(0\.06\)/);
});

test('milestone templates compare the derived metric with the milestone value', () => {
  const r = publishAll().out.find(x => x.output_column === 'MILESTONE_REACHED')!;
  assert.deepEqual(r.issues, []);
  assert.match(r.compiled_sql, /WHEN \{derived_metric\} >= :milestone_value/);
  assert.match(r.compiled_pyspark, /\(derived_metric >= F\.lit\(milestone_value\)\)/);
});

test('placeholders only exist for their purpose', () => {
  const s = sampleRules().find(x => x.header.output_column === 'MILESTONE_REACHED')!;
  const c = compileRule(s.header, s.definition, { catalogue: sampleCatalogue(), rules: [], purpose: 'ELIGIBILITY' });
  assert.ok(c.issues.some(i => /\$DERIVED_METRIC isn't available/.test(i.msg)));
});

test('purpose decides the output type a rule must give', () => {
  const s = sampleRules().find(x => x.header.output_column === 'DERIVED_FYC')!;
  const c = compileRule(s.header, s.definition, { catalogue: sampleCatalogue(), rules: [], purpose: 'ELIGIBILITY' });
  assert.ok(c.issues.some(i => i.msg.startsWith('Eligibility rules must give Yes / No')));
});

test('submission period and as on date compile to their parameters', () => {
  const c = compileRule({ name: 'X', output_column: 'X_OUT', description: '' },
    { schema_version: 1, kind: 'FLAG', source: null, aggregate: null, expression: null,
      condition: { id: 'g', type: 'group', mode: 'ALL', children: [
        { id: 'a', type: 'condition', field: 'APPOINTMENT_DATE', operator: 'IN_SUBMISSION_PERIOD', value: null },
        { id: 'b', type: 'condition', field: 'APPOINTMENT_DATE', operator: 'LT', value: { type: 'relative_date', amount: 3, unit: 'months', dir: 'before', anchor: 'segment.as_on_date' } },
      ] } },
    { catalogue: sampleCatalogue(), rules: [] });
  assert.match(c.compiled_sql, /BETWEEN :submission_start_date AND :submission_end_date/);
  assert.match(c.compiled_sql, /APPOINTMENT_DATE < add_months\(:as_on_date, -3\)/);
  assert.match(c.compiled_pyspark, /between\(sub_start, sub_end\)/);
});
