import { G, fld, kase, tlit } from '@cc/rule-engine';
import { emptyReward, emptyRoute, newId, type ContestConfig } from '@cc/contest';
import type { Db } from '../../db.ts';
import { def, eq, gte, isIn, loadStoryContest, money, ruleMaker, type Ref, type StoryCatalogue, type StoryContest, type StoryRule } from './loader.ts';
import { AGENT_STATUS, IPR_BASE_METRIC } from './catalogue.ts';

/*
 * 2027 PRUMDA Series, from user story ARVIJ-223 (signed off 18 Nov 2026). Every rule is named
 * and output as PRUMDA_… so the rule library shows which contest it belongs to. Every rule is
 * complete (D-066).
 *
 * Leaders qualify on their direct unit's figures, their group's, or both, and get the higher
 * recognition. Read from the story, where it was unclear:
 *   - The unit and group TPC and IPR are "Metric Store Value to be used directly", so they are
 *     agent-level metric store columns (DIRECT_UNIT_TPC and so on), one row per leader. The rule
 *     engine can't add up a unit or group itself (open question 21). Their exact names and grain
 *     need the data team (open question 20). The IPRs are first-year IPR, as the sign-off says.
 *   - POSITION_CODE is the catalogue's AGENT_LEVEL (same codes).
 *   - The contest period isn't given. As for PWP 2027, it runs 1 Jan to 31 Dec 2026 (open question 18).
 */

export const PRUMDA_BULLETIN = 'PRUMDA_2027';
const STORY = 'PRUMDA 2027 (ARVIJ-223)';
const r = ruleMaker(STORY);

export const PRUMDA_CATALOGUE: StoryCatalogue = {
  baseMetrics: [IPR_BASE_METRIC],
  fields: {
    AGENT_FACT: AGENT_STATUS,
    METRIC_STORE: [
      { name: 'DIRECT_UNIT_TPC', label: 'Direct unit TPC', type: 'NUMBER', description: "The leader's direct unit TPC (with repricing), from the metric store" },
      { name: 'GROUP_TPC', label: 'Group TPC', type: 'NUMBER', description: "The leader's group TPC (with repricing), from the metric store" },
      { name: 'DIRECT_UNIT_IPR', label: 'Direct unit IPR', type: 'NUMBER', description: "The leader's direct unit first-year IPR (%), from the metric store" },
      { name: 'GROUP_IPR', label: 'Group IPR', type: 'NUMBER', description: "The leader's group first-year IPR (%), from the metric store" },
    ],
  },
};

const TIERS = [
  { priority: 1, name: 'Honorary MDA', du: 5000000, group: 10000000 },
  { priority: 2, name: 'Master MDA', du: 3000000, group: 5000000 },
  { priority: 3, name: 'Prestige MDA', du: 2000000, group: 3000000 },
  { priority: 4, name: 'Executive MDA', du: 1000000, group: 2000000 },
];
const word = (t: { name: string }) => t.name.split(' ')[0].toUpperCase();
// The two tracks: a leader's direct unit, and their group
const TRACKS = [
  { key: 'du' as const, rule: 'DIRECT_UNIT', flag: 'DU', label: 'Direct Unit', suffix: 'DIRECT UNIT', levels: ['SAM', 'AM', 'GM', 'UM2', 'UM1'], ipr: 85, firstRule: 7, recognition: 15 },
  { key: 'group' as const, rule: 'GROUP', flag: 'GROUP', label: 'Group', suffix: 'GROUP', levels: ['SAM', 'AM', 'GM'], ipr: 80, firstRule: 11, recognition: 16 },
];
const tierFlag = (tr: (typeof TRACKS)[number], t: (typeof TIERS)[number]) => `PRUMDA_${tr.flag}_${word(t)}_MDA_FLAG`;

export function prumdaRules(): StoryRule[] {
  return [
    // AC1: eligibility, Rules 1 and 2
    ...TRACKS.map((tr, i) => r('ELIGIBILITY', `PRUMDA_${tr.rule}_ELIGIBILITY_RULE`, `PRUMDA_${tr.rule}_ELIGIBLE_FLAG`,
      `Rule ${i + 1}: active ${tr.levels.join(', ')} leaders in PAMB or PBTB.`,
      def('FLAG', { condition: G('ALL', [isIn('AGENT_LEVEL', tr.levels), eq('STATUS', 'ACTIVE'), isIn('BUSINESSUNITNAME', ['PAMB', 'PBTB'])]) }))),

    // AC2: Rules 3 to 6, the unit and group figures straight from the metric store
    ...TRACKS.flatMap((tr, i) => [
      r('DERIVATION', `PRUMDA_${tr.rule}_TPC_RULE`, `PRUMDA_${tr.rule}_TPC`, `Rule ${3 + i}: the leader's ${tr.label.toLowerCase()} TPC from the metric store.`,
        def('CALC', { expression: fld(`${tr.rule}_TPC`) })),
    ]),
    ...TRACKS.flatMap((tr, i) => [
      r('DERIVATION', `PRUMDA_${tr.rule}_IPR_RULE`, `PRUMDA_${tr.rule}_IPR`, `Rule ${5 + i}: the leader's ${tr.label.toLowerCase()} first-year IPR from the metric store.`,
        def('CALC', { expression: fld(`${tr.rule}_IPR`) })),
    ]),

    // AC3: Rules 7 to 14, one per tier and track, complete with the story's thresholds
    ...TRACKS.flatMap(tr => TIERS.map((t, i) => r('MILESTONE', `PRUMDA_${tr.rule}_${word(t)}_MDA_RULE`, tierFlag(tr, t),
      `Rule ${tr.firstRule + i}: ${t.name} (${tr.label.toLowerCase()}) needs eligibility, ${tr.label.toLowerCase()} TPC of at least ${money(t[tr.key])} and IPR of at least ${tr.ipr}%.`,
      def('FLAG', { condition: G('ALL', [eq(`PRUMDA_${tr.rule}_ELIGIBLE_FLAG`, 'Y'), gte(`PRUMDA_${tr.rule}_TPC`, t[tr.key]), gte(`PRUMDA_${tr.rule}_IPR`, tr.ipr)]) })))),

    // AC4: Rules 15 and 16, the highest level on each track
    ...TRACKS.map(tr => r('GENERAL', `PRUMDA_${tr.rule}_MDA_RECOGNITION_RULE`, `PRUMDA_${tr.rule}_MDA_LEVEL`,
      `Rule ${tr.recognition}: the highest ${tr.label.toLowerCase()} level reached, otherwise NOT QUALIFIED.`,
      def('CALC', { expression: kase(TIERS.map(t => [G('ALL', [eq(tierFlag(tr, t), 'Y')]), tlit(`${t.name.toUpperCase()} - ${tr.suffix}`)]), tlit('NOT QUALIFIED')) }))),

    // Rule 17, the contest's Reward Rule: the higher of the two tracks
    r('REWARD', 'PRUMDA_FINAL_RECOGNITION_RULE', 'PRUMDA_FINAL_RECOGNITION', 'Rule 17: the higher of the direct unit and group levels, from Honorary down to Executive MDA, otherwise NOT QUALIFIED.',
      def('CALC', { expression: kase(TIERS.map(t => [G('ANY', TRACKS.map(tr => eq(`PRUMDA_${tr.rule}_MDA_LEVEL`, `${t.name.toUpperCase()} - ${tr.suffix}`))), tlit(t.name.toUpperCase())]), tlit('NOT QUALIFIED')) })),
  ];
}

/** The contest, built the way docs/screens.md describes */
export function prumdaConfig(ref: (output: string) => Ref): ContestConfig {
  const seg = { du: newId(), group: newId() };
  const tpc = { du: 'Derived Direct Unit TPC', group: 'Derived Group TPC' };
  return {
    segments: TRACKS.map(tr => ({ id: seg[tr.key], name: `${tr.label} Leader`, levels: tr.levels, as_on_date: '2026-12-31',
      agent_rule: ref(`PRUMDA_${tr.rule}_ELIGIBLE_FLAG`), participants: null })),
    metrics: TRACKS.flatMap(tr => [
      { id: newId(), base_metric: 'METRIC_STORE.TPC_WITH_REPRICING', derived_name: tpc[tr.key], rule: ref(`PRUMDA_${tr.rule}_TPC`), segment_ids: [seg[tr.key]] },
      { id: newId(), base_metric: 'PERSISTENCY_FACT.PERSISTENCY_PREMIUM_CONTRIBUTION', derived_name: `Derived ${tr.label} IPR`, rule: ref(`PRUMDA_${tr.rule}_IPR`), segment_ids: [seg[tr.key]] },
    ]),
    gates: [],
    // Each level has a direct unit route and a group route, each with its own complete rule
    reward_definitions: [{ id: newId(), milestones: TIERS.map(t => ({
      id: newId(), priority: t.priority, name: t.name,
      routes: TRACKS.map(tr => ({ ...emptyRoute(), segment_ids: [seg[tr.key]], derived_names: [tpc[tr.key]], value: t[tr.key], rule: ref(tierFlag(tr, t)) })),
    })) }],
    // One reward: its rule gives each leader's final recognition (D-065)
    reward: { ...emptyReward(), type: 'DIGITAL_RECOGNITION', object_value: 'PRUMDA Recognition', resolution: 'HIGHEST_TIER_WINS',
      cap_value: 1, cap_instance: 'PER_PARTICIPANT', recurrence: 'ONCE', rule: ref('PRUMDA_FINAL_RECOGNITION') },
    total_rewards: 'HIGHEST',
    content: { logo: null, brochure: null, notes: 'Built from user story ARVIJ-223. Its rules are named PRUMDA_… in the rule library.' },
  };
}

export const PRUMDA: StoryContest = {
  bulletin: PRUMDA_BULLETIN,
  name: '2027 PRUMDA Series',
  story: STORY,
  dates: { start: '2026-01-01', end: '2026-12-31', visible_until: '2027-03-31' },
  catalogue: PRUMDA_CATALOGUE,
  rules: prumdaRules,
  config: prumdaConfig,
};
export const loadPrumda = (db: Db) => loadStoryContest(db, PRUMDA);
