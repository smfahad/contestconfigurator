import { test } from 'node:test';
import assert from 'node:assert/strict';
import { INLINE_PARTICIPANTS, contestPy, type PipelineDoc } from '../src/index.ts';
import { testContest } from './fixture.ts';

const gen = (doc?: PipelineDoc) => { const t = testContest(); return contestPy(doc ?? t.doc, t.catalogue, new Date('2026-11-18')); };
const between = (s: string, a: string, b: string) => s.slice(s.indexOf(a), s.indexOf(b));

test('one function per rule version the contest uses; rules only read by others are built inside them', () => {
  const py = gen();
  assert.deepEqual([...py.matchAll(/^def (rule_\d+_v\d+)\(/gm)].map(m => m[1]),
    ['rule_201_v1', 'rule_203_v1', 'rule_204_v1', 'rule_205_v1', 'rule_207_v1', 'rule_208_v1']);
  assert.match(between(py, 'def rule_203_v1', 'def rule_204_v1'), /RUL-202 · T_SENIOR_LEVEL_RULE \(v1\), read by this rule/);
  assert.match(between(py, 'def rule_207_v1', 'def rule_208_v1'), /RUL-206 · T_TPC_RULE \(v1\), read by this rule/);
});

test('each use passes its own settings: base metric per card, As On Date per segment, value per route', () => {
  const py = gen();
  assert.match(py, /rule_204_v1\(agents, base_metric="FYP"\)/);
  assert.match(py, /rule_204_v1\(agents, base_metric="API"\)/);
  assert.match(py, /rule_201_v1\(agents, as_on_date="2026-06-30"\)/);
  assert.match(py, /rule_201_v1\(agents, as_on_date="2025-12-31"\)/);
  for (const v of [300000, 100000, 20000])
    assert.ok(py.includes(`rule_208_v1(route_base, derived_metric=F.col("__DERIVED_METRIC"), milestone_value=${v})`), String(v));
  assert.ok(py.includes('(F.coalesce(F.col("FYP"), F.lit(0)) + F.coalesce(F.col("FYC"), F.lit(0))).alias("__DERIVED_METRIC")'));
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
  assert.deepEqual(cols.slice(0, 4), ['AGENT_CODE', 'SEG_1', 'SEG_2', 'SEG_3']);
  assert.ok(cols.includes('RD1_HIGHEST_MILESTONE') && cols.includes('REWARD1_EARNED') && cols.includes('REWARD2_EARNED'));
  assert.match(py, /"REWARD2": \{"milestone": None, "type": "DIGITAL_RECOGNITION", "object_value": "MDRT badge", "resolution": "HIGHEST_REWARD_WINS", "cap_value": 1/);
  assert.match(py, /^TOTAL_REWARDS = "HIGHEST"$/m);
});

test('gaps in the setup are listed at the top, and large participant lists are read from a file', () => {
  const { doc } = testContest();
  doc.reward_definitions[0].milestones[0].routes[0].value = null;
  doc.segments[1].agent_ids = Array.from({ length: INLINE_PARTICIPANTS + 1 }, (_, i) => `A${i}`);
  const py = gen(doc);
  assert.match(py, /^# To check before running:$/m);
  assert.match(py, /^#   - Route TOT FYP \+ FYC Route has no value, so it is never reached\.$/m);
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

test('a reward that picks a milestone is earned by reaching it, and Highest Tier Wins keeps only the top one (D-064)', () => {
  const { doc } = testContest();
  let py = gen(doc);
  // TOT badge picks the TOT milestone and has no rule
  assert.match(py, /^results = results\.withColumn\("REWARD1_EARNED", F\.col\("RD1_M1_TOT_REACHED"\)\)$/m);
  // MDRT badge has only a reward rule
  assert.match(py, /^results = results\.withColumn\("REWARD2_EARNED", F\.coalesce\(F\.col\("__reward2_earned"\) == "Y", F\.lit\(False\)\)\)$/m);
  doc.rewards[0].resolution = 'HIGHEST_TIER_WINS';
  py = gen(doc);
  assert.match(py, /"REWARD1_EARNED", F\.col\("RD1_M1_TOT_REACHED"\) & F\.coalesce\(F\.col\("RD1_HIGHEST_MILESTONE"\) == F\.lit\("TOT"\), F\.lit\(False\)\)\)/);
  doc.rewards[1].rule = null;
  py = gen(doc);
  assert.match(py, /^#   - Reward 2 has no milestone or reward rule, so nobody earns it\.$/m);
});
