import { test } from 'node:test';
import assert from 'node:assert/strict';
import { INLINE_PARTICIPANTS, contestPy, type PipelineDoc } from '../src/index.ts';
import { testContest } from './fixture.ts';
import { MALAYSIA, ONE, TWO } from './markets.ts';

const gen = (doc?: PipelineDoc) => { const t = testContest(); return contestPy(doc ?? t.doc, t.catalogue, MALAYSIA, new Date('2026-11-18')); };
const between = (s: string, a: string, b: string) => s.slice(s.indexOf(a), s.indexOf(b));

test('one function per rule version the contest uses; rules only read by others are built inside them', () => {
  const py = gen();
  assert.deepEqual([...py.matchAll(/^def (rule_\d+_v\d+)\(/gm)].map(m => m[1]),
    ['rule_201_v1', 'rule_203_v1', 'rule_204_v1', 'rule_205_v1', 'rule_206_v1', 'rule_208_v1', 'rule_210_v1', 'rule_211_v1', 'rule_212_v1']);
  assert.match(between(py, 'def rule_203_v1', 'def rule_204_v1'), /RUL-202 · T_SENIOR_LEVEL_RULE \(v1\), read by this rule/);
  assert.match(between(py, 'def rule_208_v1', 'def rule_210_v1'), /RUL-207 · T_TPC_RULE \(v1\), read by this rule/);
  assert.match(between(py, 'def rule_210_v1', 'def rule_211_v1'), /RUL-209 · T_FYP_FYC_RULE \(v1\), read by this rule/);
});

test('rules are complete: only the As On Date changes per use, and cards and routes call their rule as it is', () => {
  const py = gen();
  assert.match(py, /^def rule_201_v1\(base, as_on_date=None\):$/m);
  assert.match(py, /rule_201_v1\(agents, as_on_date="2026-06-30"\)/);
  assert.match(py, /rule_201_v1\(agents, as_on_date="2025-12-31"\)/);
  for (const n of [204, 205, 206, 210, 211, 212]) assert.ok(py.includes(`rule_${n}_v1(agents).withColumnRenamed`), String(n));
  assert.doesNotMatch(py, /base_metric=|derived_metric|milestone_value|route_base/);
});

test('a template rule from before D-066 is listed as something to fix', () => {
  const { doc } = testContest();
  const card = doc.rules[doc.metrics[0].rule!.rule_version_id];
  card.compiled_pyspark = card.compiled_pyspark.replace('F.col("FYP")', 'F.col(base_metric)');
  assert.match(gen(doc), /^#   - RUL-204 T_SUM_FYP \(v1\) is a template rule from before D-066, so it can't run\. Pick a complete rule instead\.$/m);
});

test('overlapping cards: the first card that covers the agent wins', () => {
  assert.ok(gen().includes('results.withColumn("FYP", F.when(F.col("SEG_1"), F.col("__metric_1")).when(F.col("SEG_2"), F.col("__metric_2")).otherwise(F.lit(None)))'));
});

test('segment flags are never empty, so later checks see False rather than null', () => {
  const py = gen();
  for (const k of ['SEG_1', 'SEG_2', 'SEG_3'])
    assert.ok(py.includes(`members = members.withColumn("${k}", F.coalesce(F.col("${k}"), F.lit(False)))`), k);
});

test('the result has each column once, and reward options are listed but not applied', () => {
  const py = gen();
  const cols = [...py.slice(py.indexOf('result = results.select(')).matchAll(/^ {4}"([A-Z0-9_]+)",$/gm)].map(m => m[1]);
  assert.equal(new Set(cols).size, cols.length);
  assert.deepEqual(cols.slice(0, 5), ['AGENT_CODE', 'AGENT_NAME', 'SEG_1', 'SEG_2', 'SEG_3']);
  assert.ok(cols.includes('RD1_HIGHEST_MILESTONE') && cols.includes('ELIGIBLE_REWARD'));
  assert.match(py, /^REWARD = \{\n {4}"type": "DIGITAL_RECOGNITION", "object_value": "MDRT badge", "resolution": "HIGHEST_REWARD_WINS",\n {4}"cap_value": 1,/m);
  assert.match(py, /^TOTAL_REWARDS = "HIGHEST"$/m);
});

test('gaps in the setup are listed at the top, and large participant lists are read from a file', () => {
  const { doc } = testContest();
  doc.reward_definitions[0].milestones[0].routes[0].rule = null;
  doc.segments[1].agent_ids = Array.from({ length: INLINE_PARTICIPANTS + 1 }, (_, i) => `A${i}`);
  const py = gen(doc);
  assert.match(py, /^# To check before running:$/m);
  assert.match(py, /^#   - Route TOT FYP \+ FYC Route has no milestone rule, so it is never reached\.$/m);
  assert.match(py, /^#   - Set PARTICIPANT_FILES/m);
  assert.match(py, /"SEG_2": None,  # Leaders: 5,001 agents/);
  assert.doesNotMatch(py, /"A5000"/);
});

test('free-text names only ever land in comments or escaped strings, so they cannot break the script', () => {
  const { doc } = testContest();
  const bad = 'Bad \\N name """ \\x';
  Object.values(doc.rules).forEach(r => { r.name = bad; });
  doc.segments[0].name = bad;
  doc.reward_definitions[0].milestones[1].name = bad;
  const py = gen(doc);
  for (const line of py.split('\n').filter(l => l.includes(bad))) assert.match(line, /^\s*#/, line);
  // The milestone name also appears as a value, escaped by JSON (valid Python too)
  assert.ok(py.includes(JSON.stringify(bad)));
  assert.doesNotMatch(py, /^\s*"""/m);
});

test('the one reward comes from its reward rule, for agents in a segment (D-065)', () => {
  const { doc } = testContest();
  let py = gen(doc);
  assert.match(py, /^results = results\.withColumn\("ELIGIBLE_REWARD", F\.when\(F\.col\("SEG_1"\) \| F\.col\("SEG_2"\) \| F\.col\("SEG_3"\), F\.col\("__reward"\)\)\)$/m);
  doc.reward.rule = null;
  py = gen(doc);
  assert.match(py, /^#   - The reward has no reward rule, so nobody gets it\.$/m);
});

test('the result also has every rule result, the agent columns the rules read and the name (AC5), worked out in one pass', () => {
  const py = gen();
  const cols = [...py.slice(py.indexOf('result = results.select(')).matchAll(/^ {4}"([A-Z0-9_]+)",$/gm)].map(m => m[1]);
  // Rules only read by other rules, and the agent-table columns rules read, are in the result too
  for (const c of ['T_SENIOR_LEVEL', 'T_SUM_API', 'T_TPC', 'T_REWARD_OK', 'AGENT_LEVEL', 'PART_A_WITH_REPRICING']) assert.ok(cols.includes(c), c);
  assert.equal(new Set(cols).size, cols.length);
  assert.equal([...py.matchAll(/^def all_rule_outputs\(/gm)].length, 1);
  assert.match(py, /^results = results\.join\(all_rule_outputs\(agents, as_on_date="2026-06-30"\), "AGENT_CODE", "left"\)$/m);
  // A card column with the same name as a rule output is listed once
  const { doc, catalogue } = testContest();
  doc.metrics[0].derived_column = doc.rules[doc.metrics[0].rule!.rule_version_id].output_column;
  const py2 = contestPy(doc, catalogue, MALAYSIA, new Date('2026-11-18'));
  const cols2 = [...py2.slice(py2.indexOf('result = results.select(')).matchAll(/^ {4}"([A-Z0-9_]+)",$/gm)].map(m => m[1]);
  assert.equal(new Set(cols2).size, cols2.length);
});

test("only a one-business contest filters agents, once, before anything reads them (D-076)", () => {
  const run = (scope: any, column = true) => {
    const { doc, catalogue } = testContest();
    doc.contest.scope = scope;
    if (column) catalogue.tables.find(t => t.role === 'AGENT')!.fields.push({ name: 'BUSINESSUNITNAME', label: 'Business unit', type: 'ENUM', values: [] } as any);
    return contestPy(doc, catalogue, MALAYSIA);
  };
  const filter = (s: string) => `agents = agents.where(F.col("BUSINESSUNITNAME") == "${s}")`;
  for (const s of ['PAMB', 'PBTB']) {
    const py = run(s);
    assert.equal(py.split(filter(s)).length, 2);
    assert.ok(py.indexOf(filter(s)) < py.indexOf('members = agents'));
  }
  assert.doesNotMatch(run('COMMON'), /agents\.where\(F\.col\("BUSINESSUNITNAME"\)/);
  assert.match(run(null), /^#   - Who the contest is for .* is not set/m);
  assert.match(run('PAMB', false), /^#   - The contest is PAMB only, but no agent table in the catalogue has a BUSINESSUNITNAME column/m);
});

test("the pipeline filters agents by the market's own column and value, and not at all with one business (D-085)", () => {
  const run = (market: typeof ONE, scope: string) => {
    const { doc, catalogue } = testContest();
    Object.assign(doc.contest, { business: market.businesses[0].code, scope });
    catalogue.tables.find(t => t.role === 'AGENT')!.fields.push({ name: 'COMPANY', label: 'Company', type: 'ENUM', values: [] } as any);
    return contestPy(doc, catalogue, market);
  };
  assert.match(run(TWO, 'SOUTH'), /# SOUTH only: .*\nagents = agents\.where\(F\.col\("COMPANY"\) == "S01"\)/);
  assert.match(run(TWO, 'COMMON'), /# NORTH and SOUTH contest: agents of both businesses/);
  assert.doesNotMatch(run(ONE, 'SOLO'), /agents = agents\.where|SOLO only|SOLO contest/);
  for (const m of [ONE, TWO]) assert.doesNotMatch(run(m, m.businesses[0].code), /PAMB|PBTB|BUSINESSUNITNAME/);
});
