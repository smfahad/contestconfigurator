import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  businessBySlug, derivedColumn, emptyDoc, emptyMilestone, emptyRoute, normaliseConfig, parseParticipants, ruleRefs, routeLabel, scopeFor, tabFor, validateStep,
  type ContestDoc, type ValidationContext,
} from '../src/index.ts';
import { MALAYSIA } from './markets.ts';

const ctx: ValidationContext = {
  rules: new Map([
    ['v-elig', { purpose: 'ELIGIBILITY', output_type: 'FLAG' }],
    ['v-deriv', { purpose: 'DERIVATION', output_type: 'NUMBER' }],
    ['v-mile', { purpose: 'MILESTONE', output_type: 'FLAG' }],
  ]),
  lovs: { AGENT_LEVEL: new Set(['UM1', 'AGENT']), BASE_METRIC: new Set(['PRODUCTION_FACT.FYP']) },
};
const msgs = (d: ContestDoc, step: Parameters<typeof validateStep>[0]) => validateStep(step, d, ctx).map(i => `${i.path}: ${i.msg}`);

test('overview dates follow D-016 and D-017', () => {
  const d = { ...emptyDoc(), scope: 'COMMON' as const, bulletin_number: 'BUL2026A', name: 'MDRT', start_date: '2027-01-01', end_date: '2027-12-31',
    visible_until: '2027-03-31', submission_different: true, submission_start_date: '2026-12-01', submission_end_date: '2027-12-30' };
  const m = msgs(d, 'overview');
  assert.ok(m.includes('visible_until: Must be on or after the contest end date'));
  assert.ok(m.includes('submission_start_date: Must be within the contest period'));
  assert.equal(m.length, 2);
  assert.ok(msgs({ ...d, bulletin_number: 'BUL 26' }, 'overview').some(x => x.startsWith('bulletin_number')));
});

test('segments need unique names and levels; the agent rule must be an eligibility flag', () => {
  const d = emptyDoc();
  const [a] = d.config.segments;
  Object.assign(a, { name: 'Rookie', levels: ['ALL'], as_on_date: '2027-12-31', agent_rule: { rule_id: 'r', rule_version_id: 'v-deriv' } });
  d.config.segments.push({ ...a, id: 'b', name: 'rookie', agent_rule: null });
  const m = msgs(d, 'eligibility');
  assert.ok(m.some(x => x.endsWith('agent_rule: Choose an Eligibility rule')));
  assert.equal(m.filter(x => x.endsWith('Each segment needs a different name')).length, 2);
});

test('a derived name can repeat only on cards with different segments (D-031)', () => {
  const d = emptyDoc();
  const seg = d.config.segments[0].id;
  const card = { base_metric: 'PRODUCTION_FACT.FYP', derived_name: 'Derived FYP', rule: { rule_id: 'r', rule_version_id: 'v-deriv' }, segment_ids: [seg] };
  d.config.metrics = [{ id: 'm1', ...card }, { id: 'm2', ...card }];
  assert.ok(msgs(d, 'metrics').some(x => x.startsWith('metrics.m2.segment_ids')));
  d.config.metrics[1].segment_ids = [];
  assert.ok(!msgs(d, 'metrics').some(x => x.includes('already worked out')));
});

test('route labels, derived columns and tabs', () => {
  const m = { ...emptyMilestone(1), name: 'MDRT', routes: [{ ...emptyRoute(), derived_names: ['Derived FYP', 'Derived FYC'] }] };
  assert.equal(routeLabel(m, m.routes[0], new Map()), 'MDRT FYP + FYC Route');
  assert.equal(derivedColumn('Derived TPC (Without Repricing)'), 'DERIVED_TPC_WITHOUT_REPRICING');
  assert.equal(tabFor('APPROVED', '2027-01-01', '2027-12-31', '2026-10-29'), 'SCHEDULED');
  assert.equal(tabFor('APPROVED', '2026-01-01', '2026-12-31', '2026-10-29'), 'ONGOING');
  assert.equal(tabFor('PENDING_APPROVAL', '2026-01-01', '2026-12-31', '2027-10-29'), 'PENDING_APPROVAL');
});

test('participant CSV parsing', () => {
  const p = parseParticipants('AGENT_ID\nA001\nA002\nA001\n\nbad id!\n');
  assert.deepEqual(p.ids, ['A001', 'A002']);
  assert.equal(p.duplicates, 1);
  assert.deepEqual(p.errors, ['Line 6: "bad id!" isn\'t a valid agent ID']);
  assert.match(parseParticipants('NAME\nA1').errors[0], /header AGENT_ID or AGENT_CODE/);
});

test('a contest has one reward; older drafts keep their first reward, id and all (D-065)', () => {
  const w = (id: string) => ({ id, type: 'DIGITAL_RECOGNITION', object_value: id, resolution: null, cap_value: 1, cap_instance: null, recurrence: null,
    rule: { rule_id: `r-${id}`, rule_version_id: `v-${id}` } });
  // Rewards on milestones (D-036)
  const onMilestones: any = { segments: [], metrics: [], gates: [], total_rewards: null, reward_definitions: [
    { id: 'd1', milestones: [{ ...emptyMilestone(1), rewards: [w('a'), w('b')] }, { ...emptyMilestone(2), rewards: [w('c')] }] },
  ] };
  const c = normaliseConfig(onMilestones);
  assert.equal(c.reward.id, 'a');
  assert.ok(c.reward_definitions.every(d => d.milestones.every(m => !('rewards' in m))));
  assert.deepEqual(ruleRefs(c).filter(r => r.usage.startsWith('reward')).map(r => r.usage), ['reward:a']);
  assert.deepEqual(normaliseConfig(c), c, 'a second pass changes nothing');
  // A list of rewards (D-062), some with a milestone (D-064)
  const listed = normaliseConfig({ ...onMilestones, reward_definitions: [], rewards: [{ ...w('x'), milestone_id: 'm1' }, w('y')] } as any);
  assert.equal(listed.reward.id, 'x');
  assert.ok(!('milestone_id' in listed.reward));
  assert.ok(normaliseConfig(null).reward.id, 'a new contest starts with an empty reward');

  const d = emptyDoc();
  assert.ok(msgs(d, 'rewards').includes('reward.rule: Choose a rule'));
});

test('a contest says who it is for; PBTB has only one answer (D-076)', () => {
  const pamb = businessBySlug(MALAYSIA, 'pamb')!, pbtb = businessBySlug(MALAYSIA, 'PBTB')!;
  assert.equal(businessBySlug(MALAYSIA, 'public'), null);
  assert.equal(scopeFor(pamb, null), null);
  assert.equal(scopeFor(pamb, 'COMMON'), 'COMMON');
  assert.equal(scopeFor(pamb, 'PBTB'), null);
  assert.equal(scopeFor(pbtb, 'COMMON'), 'PBTB');
  const msg = (scope: any) => validateStep('overview', { ...emptyDoc(), scope }, { rules: new Map(), lovs: {} }).filter(i => i.path === 'scope').length;
  assert.deepEqual([msg(null), msg('COMMON')], [1, 0]);
});
