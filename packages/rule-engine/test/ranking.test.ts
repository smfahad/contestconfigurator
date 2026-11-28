import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  C, G, call, combinedPy, combinedSql, compileRule, fld, kase, lit, nlit, normalise, tlit, rankOrder, sampleCatalogue, sampleRules,
  type Catalogue, type PublishedRule, type RuleDefinition, type RulePart,
} from '../src/index.ts';

// The example catalogue plus the hierarchy and region columns the ranking stories need (D-068)
function catalogue(): Catalogue {
  const cat = sampleCatalogue();
  const agent = cat.tables.find(t => t.role === 'AGENT')!;
  agent.fields.push(
    { name: 'UNIT_LEADER_ID', label: 'Unit leader', type: 'STRING' },
    { name: 'REGION_CODE', label: 'Region code', type: 'ENUM', values: [{ value: 'N', label: 'N' }, { value: 'S', label: 'S' }] },
    { name: 'PERSONAL_TPC', label: 'Personal TPC', type: 'NUMBER' },
    { name: 'CASE_COUNT', label: 'Case count', type: 'NUMBER' },
  );
  return cat;
}
const def = (kind: RuleDefinition['kind'], p: Partial<RuleDefinition>): RuleDefinition =>
  ({ schema_version: 1, kind, source: null, condition: null, aggregate: null, expression: null, ...p });
const H = (output: string) => ({ rule_no: 900, name: `${output}_RULE`, output_column: output, description: '' });

const candidate: PublishedRule = { rule_id: 'r-cand', rule_no: 901, version: 1, name: 'CAND', output_column: 'TOP_CANDIDATE_FLAG', kind: 'FLAG',
  purpose: 'GENERAL', output_type: 'FLAG', output_values: ['Y', 'N'], depends_on: [] };
const region: PublishedRule = { rule_id: 'r-region', rule_no: 902, version: 1, name: 'REGION', output_column: 'REGION', kind: 'CALC',
  purpose: 'GENERAL', output_type: 'TEXT', output_values: ['Northern', 'Southern'], depends_on: [] };

const rankDef = (p: Partial<NonNullable<RuleDefinition['rank']>> = {}) => def('RANK', { rank: {
  among: G('ALL', [C('TOP_CANDIDATE_FLAG', 'EQ', lit('Y'))]), partition: 'REGION',
  order: [rankOrder(fld('PERSONAL_TPC')), rankOrder(fld('CASE_COUNT'))], ...p,
} });

test('a ranking ranks the candidates within each region, highest first, ties sharing a place', () => {
  const c = compileRule(H('TOP_RANK'), rankDef(), { catalogue: catalogue(), rules: [candidate, region], purpose: 'DERIVATION' });
  assert.deepEqual(c.issues, []);
  assert.equal(c.output_type, 'NUMBER');
  assert.match(c.compiled_sql, /RANK\(\) OVER \(\n\s+PARTITION BY CASE WHEN TOP_CANDIDATE_FLAG = 'Y' THEN 1 END, REGION\n\s+ORDER BY PERSONAL_TPC DESC NULLS LAST, CASE_COUNT DESC NULLS LAST/);
  assert.match(c.compiled_sql, /^FROM contest_agent_table;$/m);
  assert.match(c.compiled_pyspark, /top_rank = \(\n    df\n    \.where\(\n        \(F\.col\("TOP_CANDIDATE_FLAG"\) == "Y"\)\n    \)\n    \.select\(\n        "AGENT_CODE",\n        F\.rank\(\)\.over\(Window\.partitionBy\(F\.col\("REGION"\)\)\.orderBy\(\(F\.col\("PERSONAL_TPC"\)\)\.desc_nulls_last\(\), \(F\.col\("CASE_COUNT"\)\)\.desc_nulls_last\(\)\)\)\.alias\("TOP_RANK"\),\n    \)\n\)\ndf = df\.join\(top_rank, "AGENT_CODE", "left"\)/);
  assert.match(c.readable_text, /^TOP_RANK = place among agents where TOP_CANDIDATE_FLAG is Yes, within each REGION, by Personal TPC \(highest first\), then Case count \(highest first\); 1 is the top/);
  // The candidate flag and the region are other rules' outputs, so both are pinned and built in
  assert.deepEqual(c.depends_on.map(d => d.output_column).sort(), ['REGION', 'TOP_CANDIDATE_FLAG']);
});

test('a ranking can rank everyone, and lowest first', () => {
  const c = compileRule(H('ALL_RANK'), rankDef({ among: null, partition: null, order: [rankOrder(fld('CASE_COUNT'), 'ASC')] }), { catalogue: catalogue(), rules: [] });
  assert.deepEqual(c.issues, []);
  assert.match(c.compiled_sql, /AGENT_CODE,\n  RANK\(\) OVER \(\n    ORDER BY CASE_COUNT ASC NULLS LAST\n  \) AS ALL_RANK/);
  assert.match(c.compiled_pyspark, /F\.rank\(\)\.over\(Window\.orderBy\(\(F\.col\("CASE_COUNT"\)\)\.asc_nulls_last\(\)\)\)/);
});

test('a ranking that cannot run is not valid', () => {
  const ctx = { catalogue: catalogue(), rules: [candidate, region] };
  const msgs = (d: RuleDefinition) => compileRule(H('X_RANK'), d, ctx).issues.map(i => i.msg);
  assert.ok(msgs(rankDef({ order: [] })).includes('Choose what to rank by'));
  assert.ok(msgs(rankDef({ order: [rankOrder(fld('AGENT_NAME'))] })).includes('Rank by: needs a number or a date'));
  assert.ok(msgs(rankDef({ partition: 'NOPE' })).includes("NOPE isn't available in this rule"));
  assert.ok(msgs(rankDef({ order: [1, 2, 3, 4].map(() => rankOrder(fld('PERSONAL_TPC'))) })).some(m => m.startsWith('Rank by at most three')));
});

const rollupDef = (p: Partial<NonNullable<RuleDefinition['rollup']>> = {}) => def('ROLLUP', { rollup: {
  fn: 'SUM', by: 'UNIT_LEADER_ID', expr: fld('PERSONAL_TPC'), filter: G('ALL', [C('PERSONAL_TPC', 'GT', lit(0))]), ...p,
} });

test('a team total adds up each unit and gives it to the unit leader', () => {
  const c = compileRule(H('UNIT_TPC'), rollupDef(), { catalogue: catalogue(), rules: [] });
  assert.deepEqual(c.issues, []);
  assert.equal(c.output_type, 'NUMBER');
  assert.match(c.compiled_sql, /SELECT\n  UNIT_LEADER_ID AS AGENT_CODE,\n  SUM\(PERSONAL_TPC\) AS UNIT_TPC\nFROM contest_agent_table\nWHERE UNIT_LEADER_ID IS NOT NULL\n  AND \(PERSONAL_TPC > 0\)\nGROUP BY UNIT_LEADER_ID;/);
  assert.match(c.compiled_pyspark, /\.groupBy\("UNIT_LEADER_ID"\)[\s\S]*\.withColumnRenamed\("UNIT_LEADER_ID", "AGENT_CODE"\)\n\)\ndf = df\.join\(unit_tpc, "AGENT_CODE", "left"\)/);
  assert.match(c.readable_text, /^UNIT_TPC = sum of Personal TPC over the agents whose Unit leader is this agent, only agents where personal TPC is more than 0; empty when there are none\.$/);
});

test('a team total that cannot run is not valid', () => {
  const ctx = { catalogue: catalogue(), rules: [] };
  const msgs = (d: RuleDefinition) => compileRule(H('X_TOTAL'), d, ctx).issues.map(i => i.msg);
  assert.ok(msgs(rollupDef({ by: '' })).includes('Choose the column that says whose team each agent is in'));
  assert.ok(msgs(rollupDef({ by: 'PERSONAL_TPC' })).some(m => m.includes('choose a text column')));
  assert.ok(msgs(rollupDef({ expr: fld('AGENT_NAME') })).includes('Sum of needs a number'));
  assert.deepEqual(msgs(rollupDef({ fn: 'COUNT', expr: fld('AGENT_CODE'), filter: null })), []);
});

test('older rule types publish exactly the keys they always did, so their hashes are unchanged', () => {
  for (const s of sampleRules()) assert.deepEqual(Object.keys(normalise(s.definition)), ['schema_version', 'kind', 'source', 'condition', 'aggregate', 'expression'], s.header.name);
  assert.ok('rank' in normalise(rankDef()) && !('rollup' in normalise(rankDef())));
});

test('only scripts with a ranking import Window', () => {
  const cat = catalogue();
  const c = compileRule(H('TOP_RANK'), rankDef({ among: null, partition: null }), { catalogue: cat, rules: [] });
  assert.match(combinedPy({ output_column: 'TOP_RANK', kind: 'RANK', py: c.compiled_pyspark, deps: [] }, [], cat), /^from pyspark\.sql import Window$/m);
  const t = compileRule(H('UNIT_TPC'), rollupDef(), { catalogue: cat, rules: [] });
  assert.doesNotMatch(combinedPy({ output_column: 'UNIT_TPC', kind: 'ROLLUP', py: t.compiled_pyspark, deps: [] }, [], cat), /import Window/);
  // A team total reads the agent table, so its combined SQL builds the agent rows first
  assert.match(combinedSql({ sql: t.compiled_sql, deps: [] }, [] as RulePart[], cat), /^agents AS \(/m);
  void nlit;
});

test('a list of categories won joins each name only when its flag is Y (D-069)', () => {
  const won = (f: string): PublishedRule => ({ rule_id: `r-${f}`, rule_no: 950, version: 1, name: f, output_column: f, kind: 'FLAG', purpose: 'MILESTONE', output_type: 'FLAG', output_values: ['Y', 'N'], depends_on: [] });
  const ifYes = (f: string, t: string) => call('IF_YES', [fld(f), tlit(t)]);
  const d = def('CALC', { expression: kase([[G('ANY', [C('A_WIN', 'EQ', lit('Y')), C('B_WIN', 'EQ', lit('Y'))]), call('JOIN_LIST', [ifYes('A_WIN', 'TOP 10 AGENT'), ifYes('B_WIN', 'TOP 5 ROOKIE AGENT')])]], tlit('NOT A WINNER')) });
  const c = compileRule(H('CATEGORIES_WON'), d, { catalogue: catalogue(), rules: [won('A_WIN'), won('B_WIN')], purpose: 'REWARD' });
  assert.deepEqual(c.issues, []);
  assert.equal(c.output_type, 'TEXT');
  assert.match(c.compiled_sql, /concat_ws\(', ', nullif\(CASE WHEN A_WIN = 'Y' THEN 'TOP 10 AGENT' END, ''\), nullif\(CASE WHEN B_WIN = 'Y' THEN 'TOP 5 ROOKIE AGENT' END, ''\)\)/);
  assert.match(c.compiled_pyspark, /F\.concat_ws\(", ", F\.nullif\(F\.when\(F\.col\("A_WIN"\) == "Y", F\.lit\("TOP 10 AGENT"\)\), F\.lit\(""\)\)/);
  assert.match(c.readable_text, /then “TOP 10 AGENT” if A_WIN is Yes, “TOP 5 ROOKIE AGENT” if B_WIN is Yes; otherwise “NOT A WINNER”/);
});
