import { C, G, K, call, fld, lit, nlit, type CondNode, type Expr } from '@cc/rule-engine';
import { emptyReward, emptyRoute, newId, type ContestConfig } from '@cc/contest';
import type { Db } from '../../db.ts';
import { AGENT_STATUS, HIERARCHY, IPR_BASE_METRIC, PAMB_STORE, PAMB_TEAM_IPR, PBTB_STORE, RECRUITMENT, VNA_BASE_METRIC } from './catalogue.ts';
import { categoriesWon, def, eq, gte, isIn, loadStoryContest, rankAmong, ruleMaker, withinTop, type Ref, type StoryCatalogue, type StoryContest, type StoryRule } from './loader.ts';

/*
 * 2027 Presidents' Club (PAMB and PBTB), from user story ARVIJ-222 (signed off 24 Nov 2026). Every rule is
 * named and output as PC27_… and is complete (D-066). Same pattern as Top Achievers (D-069): each of the 11
 * award categories is a Reward Definition with a winner rule, and the Reward rule lists the categories won.
 *
 * Read from the story and its sign-off comments, where it was unclear:
 *   - Insurance categories use PAMB figures and takaful categories PBTB figures; Top 8 Agent uses overall
 *     (both) TPC, IPR and case count. Persistency and case counts come from the metric store as they are,
 *     so rules read those columns directly rather than through copy rules (D-071).
 *   - Personal TPC (Rules 7 and 10) is part A plus part B capped at 25% of part A, from the metric store's
 *     parts, with an empty part B counted as 0. Unit and group TPC and case counts are team totals.
 *   - Rule 33 groups the group case count by AM_UPLINE_ID (the story says UNIT_LEADER_ID, a slip).
 *   - Rule 24 counts takaful VNAs (its output says INSURANCE). Rule 26, takaful VNA TPC, has no definition;
 *     it mirrors Rule 25. A VNA belongs to the entity of their business unit.
 *   - "Status as at 31 Jan 2027" isn't available; a qualified VNA must be ACTIVE now.
 *   - Rules 40 to 43 read a direct unit IPR qualified flag that isn't defined: direct unit IPR of at least 85%.
 *   - Personal IPR qualification (Rule 44) uses overall IPR, as Top 8 Agent does.
 *   - Top Recruiter winners are place 1; the others the top 2 or top 8. Ties share a place; leftover ties
 *     are handled offline, as the story says.
 *   - The contest period isn't given; it runs 1 Jan to 31 Dec 2026.
 */

export const PC_BULLETIN = 'PC_2027';
const STORY = "Presidents' Club 2027 (ARVIJ-222)";
const r = ruleMaker(STORY);
const P = (s: string) => `PC27_${s}`;

export const PC_CATALOGUE: StoryCatalogue = {
  baseMetrics: [VNA_BASE_METRIC, IPR_BASE_METRIC],
  fields: {
    AGENT_FACT: [...AGENT_STATUS, ...HIERARCHY, ...RECRUITMENT,
      { name: 'PREVIOUS_COMPANY', label: 'Previous company', type: 'ENUM', values: ['PAMB', 'PRUBSN', 'OTHER'], description: 'Where the agent last held a contract, from agent history' },
      { name: 'PREVIOUS_TERMINATION_DATE', label: 'Previous termination date', type: 'DATE', description: 'When that earlier contract ended' },
    ],
    METRIC_STORE: [...PAMB_STORE, ...PAMB_TEAM_IPR, ...PBTB_STORE],
  },
};

/* What each line of business reads */
const LINE = {
  ins: { word: 'Insurance', entity: 'PAMB', a: 'PART_A_WITH_REPRICING', b: 'PART_B_WITH_REPRICING', cy: 'CURRENT_YEAR_IPR', cases: 'CASE_COUNT_1800', duIpr: 'PAMB_DIRECT_UNIT_IPR', gIpr: 'PAMB_GROUP_IPR' },
  tak: { word: 'Takaful', entity: 'PBTB', a: 'TAKAFUL_PART_A_WITH_REPRICING', b: 'TAKAFUL_PART_B_WITH_REPRICING', cy: 'PBTB_CURRENT_YEAR_IPR', cases: 'PBTB_CASE_COUNT_1800', duIpr: 'PBTB_DIRECT_UNIT_IPR', gIpr: 'PBTB_GROUP_IPR' },
};
type Line = keyof typeof LINE;
const W = (l: Line) => LINE[l].word.toUpperCase();
const tpc = (l: Line, level: 'PERSONAL' | 'DIRECT_UNIT' | 'GROUP') => P(`${level}_${W(l)}_TPC`);
const cases = (l: Line, level: 'DIRECT_UNIT' | 'GROUP') => P(`${LINE[l].entity}_${level}_CASE_COUNT_1800`);
const vnaFlag = (l: Line) => P(`QUALIFIED_${W(l)}_VNA_FLAG`);
const vnaCount = (l: Line) => P(`QUALIFIED_${W(l)}_VNA_COUNT`);
const vnaTpc = (l: Line) => P(`TOTAL_${W(l)}_TPC_FROM_QUALIFIED_VNAS`);
const duIprQ = (l: Line) => P(`${LINE[l].entity}_DIRECT_UNIT_IPR_QUALIFIED_FLAG`);
type Seg = 'agent' | 'um' | 'am' | 'du';

const CATEGORIES: { key: string; name: string; no: [number, number]; when: CondNode[]; by: string; tie: string; top: number; seg: Seg; base: string }[] = [
  ...(['ins', 'tak'] as Line[]).flatMap((l, i) => [
    { key: `GROUP_TOP2_AM_${W(l)}`, name: `Group Top 2 Agency Manager (${LINE[l].word})`, no: [34 + 3 * i, 46 + 3 * i] as [number, number], seg: 'am' as Seg, top: 2,
      by: tpc(l, 'GROUP'), tie: cases(l, 'GROUP'), base: 'METRIC_STORE.TPC_WITH_REPRICING',
      when: [eq(P('AGENCY_MANAGER_ELIGIBLE_FLAG'), 'Y'), gte(tpc(l, 'GROUP'), 10000000), gte(LINE[l].gIpr, 80)] },
    { key: `DU_TOP2_AM_${W(l)}`, name: `Direct Unit Top 2 Agency Manager (${LINE[l].word})`, no: [35 + 3 * i, 47 + 3 * i] as [number, number], seg: 'am' as Seg, top: 2,
      by: tpc(l, 'DIRECT_UNIT'), tie: cases(l, 'DIRECT_UNIT'), base: 'METRIC_STORE.TPC_WITH_REPRICING',
      when: [eq(P('AGENCY_MANAGER_ELIGIBLE_FLAG'), 'Y'), gte(tpc(l, 'DIRECT_UNIT'), 5000000), gte(LINE[l].duIpr, 85)] },
    { key: `TOP2_UM_${W(l)}`, name: `Top 2 Unit Manager (${LINE[l].word})`, no: [36 + 3 * i, 48 + 3 * i] as [number, number], seg: 'um' as Seg, top: 2,
      by: tpc(l, 'DIRECT_UNIT'), tie: cases(l, 'DIRECT_UNIT'), base: 'METRIC_STORE.TPC_WITH_REPRICING',
      when: [eq(P('UNIT_MANAGER_ELIGIBLE_FLAG'), 'Y'), gte(tpc(l, 'DIRECT_UNIT'), 3000000), gte(LINE[l].duIpr, 85)] },
  ]),
  ...(['ins', 'tak'] as Line[]).flatMap((l, i) => (['AM', 'UM'] as const).map((who, j) => ({
    key: `TOP_RECRUITER_${l === 'ins' ? 'INS' : 'TAKAFUL'}_${who}`, name: `Top Recruiter ${who === 'AM' ? 'Agency Manager' : 'Unit Manager'} (${LINE[l].word})`,
    no: [40 + 2 * i + j, 52 + 2 * i + j] as [number, number], seg: (who === 'AM' ? 'am' : 'um') as Seg, top: 1, by: vnaCount(l), tie: vnaTpc(l), base: VNA_BASE_METRIC[0],
    when: [eq(P(who === 'AM' ? 'AGENCY_MANAGER_ELIGIBLE_FLAG' : 'UNIT_MANAGER_ELIGIBLE_FLAG'), 'Y'), gte(vnaCount(l), 4), gte(tpc(l, 'DIRECT_UNIT'), 1000000), eq(duIprQ(l), 'Y')],
  }))),
  { key: 'TOP8_AGENT', name: 'Top 8 Agent', no: [45, 56], seg: 'agent', top: 8, by: P('OVERALL_TPC'), tie: 'OVERALL_CASE_COUNT_1800', base: 'METRIC_STORE.TPC_WITH_REPRICING',
    when: [eq(P('AGENT_ELIGIBLE_FLAG'), 'Y'), gte(P('OVERALL_TPC'), 1000000), eq(P('PERSONAL_IPR_QUALIFIED_FLAG'), 'Y')] },
];
const candCol = (c: (typeof CATEGORIES)[number]) => P(`${c.key}_CANDIDATE_FLAG`);
const rankCol = (c: (typeof CATEGORIES)[number]) => P(`${c.key}_RANK`);
const winCol = (c: (typeof CATEGORIES)[number]) => P(`${c.key}_WINNER_FLAG`);

const level = (no: number, key: string, levels: string[], what: string) =>
  r('ELIGIBILITY', P(`${key}_ELIGIBILITY_RULE`), P(`${key}_ELIGIBLE_FLAG`), `Rule ${no}: ${what}.`, def('FLAG', { condition: G('ALL', [levels.length === 1 ? eq('AGENT_LEVEL', levels[0]) : isIn('AGENT_LEVEL', levels), eq('STATUS', 'ACTIVE')]) }));
const teamTotal = (purpose: 'DERIVATION' | 'GENERAL', no: string, out: string, fn: 'SUM' | 'COUNT', expr: Expr, by: string, what: string, filter: CondNode[] | null = null) =>
  r(purpose, `${out}_RULE`, out, `Rule ${no}: ${what}.`, def('ROLLUP', { rollup: { fn, by, expr, filter: filter && G('ALL', filter) } }));

export function pcRules(): StoryRule[] {
  return [
    // AC1: eligibility, Rules 1 to 6
    level(1, 'AGENT', ['AGENT'], 'active agents (tier AGENT)'),
    level(2, 'UNIT_MANAGER', ['UM1', 'UM2'], 'active unit managers (UM1, UM2)'),
    level(3, 'AGENCY_MANAGER', ['AM', 'SAM', 'GM'], 'active agency managers (AM, SAM, GM)'),
    level(4, 'DIRECT_UNIT', ['UM1', 'UM2', 'AM', 'SAM', 'GM'], 'active direct unit leaders (UM1 to GM)'),
    r('ELIGIBILITY', P('ROOKIE_AGENT_ELIGIBILITY_RULE'), P('ROOKIE_AGENT_FLAG'), 'Rule 5: active agents appointed 1 Oct 2025 to 31 Dec 2026.',
      def('FLAG', { condition: G('ALL', [eq('AGENT_LEVEL', 'AGENT'), C('APPOINTMENT_DATE', 'BETWEEN', lit(['2025-10-01', '2026-12-31'])), eq('STATUS', 'ACTIVE')]) })),
    r('GENERAL', P('REJOIN_AGENT_IDENTIFICATION_RULE'), P('REJOIN_AGENT_FLAG'), 'Rule 6: last contracted with PAMB or PRUBSN, and reappointed within 18 months of leaving.',
      def('FLAG', { condition: G('ALL', [isIn('PREVIOUS_COMPANY', ['PAMB', 'PRUBSN']),
        K(call('MONTHS_BETWEEN', [fld('APPOINTMENT_DATE'), fld('PREVIOUS_TERMINATION_DATE')]), 'LTE', nlit(18))]) })),

    // AC2: TPC per line of business (Rules 7 to 13). An empty part B counts as 0, so "Smaller of" can't skip it.
    ...(['ins', 'tak'] as Line[]).flatMap((l, i) => [
      r('DERIVATION', P(`PERSONAL_${W(l)}_TPC_RULE`), tpc(l, 'PERSONAL'), `Rule ${7 + 3 * i}: ${LINE[l].entity} ${LINE[l].word.toLowerCase()} TPC from the metric store, part A plus part B capped at 25% of part A. An empty part B counts as 0.`,
        def('CALC', { expression: call('ADD', [fld(LINE[l].a), call('LEAST', [call('COALESCE', [fld(LINE[l].b), nlit(0)]), call('MULTIPLY', [fld(LINE[l].a), nlit(0.25)])])]) })),
      teamTotal('DERIVATION', String(8 + 3 * i), tpc(l, 'DIRECT_UNIT'), 'SUM', fld(tpc(l, 'PERSONAL')), 'UNIT_LEADER_ID', `personal ${LINE[l].word.toLowerCase()} TPC added up over each unit leader's direct unit`),
      teamTotal('DERIVATION', String(9 + 3 * i), tpc(l, 'GROUP'), 'SUM', fld(tpc(l, 'PERSONAL')), 'AM_UPLINE_ID', `personal ${LINE[l].word.toLowerCase()} TPC added up over each agency manager's group`),
    ]),
    r('DERIVATION', P('PAMB_FIRST_YEAR_IPR_RULE'), P('PAMB_FIRST_YEAR_IPR'), "Rule 13 (the second one): the agent's PAMB first-year IPR, from the metric store.", def('CALC', { expression: fld('FIRST_YEAR_IPR') })),
    r('DERIVATION', P('PBTB_FIRST_YEAR_IPR_RULE'), P('PBTB_FIRST_YEAR_IPR'), "Rule 14: the agent's PBTB first-year IPR, from the metric store.", def('CALC', { expression: fld('PBTB_FIRST_YEAR_IPR') })),
    r('DERIVATION', P('OVERALL_TPC_RULE'), P('OVERALL_TPC'), 'Rule 13: personal insurance TPC plus personal takaful TPC.',
      def('CALC', { expression: call('ADD', [call('COALESCE', [fld(tpc('ins', 'PERSONAL')), nlit(0)]), call('COALESCE', [fld(tpc('tak', 'PERSONAL')), nlit(0)])]) })),

    // Rules 30 to 33: unit and group case counts per line of business
    ...(['ins', 'tak'] as Line[]).flatMap((l, i) => [
      teamTotal('GENERAL', String(30 + i), cases(l, 'DIRECT_UNIT'), 'SUM', fld(LINE[l].cases), 'UNIT_LEADER_ID', `${LINE[l].entity} 1,800 case counts added up over each unit leader's direct unit`),
      teamTotal('GENERAL', String(32 + i), cases(l, 'GROUP'), 'SUM', fld(LINE[l].cases), 'AM_UPLINE_ID', `${LINE[l].entity} 1,800 case counts added up over each agency manager's group`),
    ]),

    // Rules 23 to 26: qualified VNAs per line of business, counted and added up for each recruiter
    ...(['ins', 'tak'] as Line[]).flatMap((l, i) => [
      r('MILESTONE', P(`QUALIFIED_${W(l)}_VNA_RULE`), vnaFlag(l), `Rule ${23 + i}: an active ${LINE[l].entity} validated new agent who didn't rejoin, with personal ${LINE[l].word.toLowerCase()} TPC of at least RM25,000 and current-year IPR of at least 90%.`,
        def('FLAG', { condition: G('ALL', [eq('VALIDATED_NEW_AGENT', 'Y'), eq('BUSINESSUNITNAME', LINE[l].entity), gte(tpc(l, 'PERSONAL'), 25000), gte(LINE[l].cy, 90),
          C(P('REJOIN_AGENT_FLAG'), 'NEQ', lit('Y')), eq('STATUS', 'ACTIVE')]) })),
      teamTotal('DERIVATION', String(23 + i), vnaCount(l), 'COUNT', fld('AGENT_CODE'), 'UPLINE_ID', `qualified ${LINE[l].word.toLowerCase()} VNAs counted for each recruiter`, [eq(vnaFlag(l), 'Y')]),
      teamTotal('GENERAL', String(25 + i), vnaTpc(l), 'SUM', fld(tpc(l, 'PERSONAL')), 'UPLINE_ID', `the qualified ${LINE[l].word.toLowerCase()} VNAs' personal TPC added up for each recruiter`, [eq(vnaFlag(l), 'Y')]),
    ]),

    // AC3: IPR qualifications (Rule 44, and the direct unit flags Rules 40 to 43 read)
    r('MILESTONE', P('PERSONAL_IPR_QUALIFICATION_RULE'), P('PERSONAL_IPR_QUALIFIED_FLAG'), 'Rule 44: overall first-year IPR of at least 85%, or, for rookies and agents appointed 1 Jan to 30 Sep 2025, overall current-year IPR of at least 90%.',
      def('FLAG', { condition: G('ANY', [
        gte('OVERALL_FIRST_YEAR_IPR', 85),
        G('ALL', [G('ANY', [eq(P('ROOKIE_AGENT_FLAG'), 'Y'), C('APPOINTMENT_DATE', 'BETWEEN', lit(['2025-01-01', '2025-09-30']))]), gte('OVERALL_CURRENT_YEAR_IPR', 90)]),
      ]) })),
    ...(['ins', 'tak'] as Line[]).map(l => r('MILESTONE', P(`${LINE[l].entity}_DIRECT_UNIT_IPR_QUALIFIED_RULE`), duIprQ(l), `Rules 40 to 43: ${LINE[l].entity} direct unit IPR of at least 85%.`,
      def('FLAG', { condition: G('ALL', [gte(LINE[l].duIpr, 85)]) }))),

    // AC3: candidates; AC4: rankings among them, then the winners
    ...CATEGORIES.map(c => r('MILESTONE', P(`${c.key}_CANDIDATE_RULE`), candCol(c), `Rule ${c.no[0]}: a candidate for ${c.name}.`, def('FLAG', { condition: G('ALL', c.when) }))),
    ...CATEGORIES.map(c => r('DERIVATION', P(`${c.key}_RANKING_RULE`), rankCol(c), `Rule ${c.no[1]}: place among the ${c.name} candidates.`, rankAmong(candCol(c), c.by, c.tie))),
    ...CATEGORIES.map(c => r('MILESTONE', P(`${c.key}_WINNER_RULE`), winCol(c), `Rule ${c.no[1]}: ${c.top === 1 ? 'the winner is place 1' : `winners are places 1 to ${c.top}`}.`, withinTop(rankCol(c), c.top))),

    // The contest's Reward rule: every category won (D-069)
    r('REWARD', P('CATEGORIES_WON_RULE'), P('CATEGORIES_WON'), 'The categories the agent won, joined with commas, otherwise NOT A WINNER.',
      categoriesWon(CATEGORIES.map(c => ({ flag: winCol(c), name: c.name })))),
  ];
}

const SEGMENTS: { key: Seg; name: string; levels: string[]; rule: string }[] = [
  { key: 'agent', name: 'Agent', levels: ['AGENT'], rule: P('AGENT_ELIGIBLE_FLAG') },
  { key: 'um', name: 'Unit Manager', levels: ['UM1', 'UM2'], rule: P('UNIT_MANAGER_ELIGIBLE_FLAG') },
  { key: 'am', name: 'Agency Manager', levels: ['AM', 'SAM', 'GM'], rule: P('AGENCY_MANAGER_ELIGIBLE_FLAG') },
  // Rule 4: the direct unit figures are shown to every direct unit leader
  { key: 'du', name: 'Direct Unit Leader', levels: ['UM1', 'UM2', 'AM', 'SAM', 'GM'], rule: P('DIRECT_UNIT_ELIGIBLE_FLAG') },
];

export function pcConfig(ref: (output: string) => Ref): ContestConfig {
  const seg = Object.fromEntries(SEGMENTS.map(s => [s.key, newId()])) as Record<Seg, string>;
  const card = (name: string, base: string, rule: string, segs: Seg[]) => ({ id: newId(), base_metric: base, derived_name: name, rule: ref(rule), segment_ids: segs.map(k => seg[k]) });
  const rankName = (c: (typeof CATEGORIES)[number]) => `${c.name} Rank`;
  return {
    segments: SEGMENTS.map(s => ({ id: seg[s.key], name: s.name, levels: s.levels, as_on_date: '2026-12-31', agent_rule: ref(s.rule), participants: null })),
    metrics: [
      card('Derived Overall TPC', 'METRIC_STORE.TPC_WITH_REPRICING', P('OVERALL_TPC'), ['agent']),
      card('Derived PAMB First Year IPR', IPR_BASE_METRIC[0], P('PAMB_FIRST_YEAR_IPR'), ['agent', 'um', 'am']),
      card('Derived PBTB First Year IPR', IPR_BASE_METRIC[0], P('PBTB_FIRST_YEAR_IPR'), ['agent', 'um', 'am']),
      ...(['ins', 'tak'] as Line[]).flatMap(l => [
        card(`Derived Direct Unit ${LINE[l].word} TPC`, 'METRIC_STORE.TPC_WITH_REPRICING', tpc(l, 'DIRECT_UNIT'), ['du']),
        card(`Derived Group ${LINE[l].word} TPC`, 'METRIC_STORE.TPC_WITH_REPRICING', tpc(l, 'GROUP'), ['am']),
        card(`Derived Qualified ${LINE[l].word} VNAs`, VNA_BASE_METRIC[0], vnaCount(l), ['du']),
      ]),
      ...CATEGORIES.map(c => card(rankName(c), c.base, rankCol(c), [c.seg])),
    ],
    gates: [],
    reward_definitions: CATEGORIES.map(c => ({ id: newId(), milestones: [{
      id: newId(), priority: 1, name: c.name,
      routes: [{ ...emptyRoute(), segment_ids: [seg[c.seg]], derived_names: [rankName(c)], value: c.top, rule: ref(winCol(c)) }],
    }] })),
    reward: { ...emptyReward(), type: 'DIGITAL_RECOGNITION', object_value: "Presidents' Club 2027", resolution: 'ADD_ALL_REWARDS',
      cap_value: 1, cap_instance: 'PER_AWARD', recurrence: 'ONCE', rule: ref(P('CATEGORIES_WON')) },
    total_rewards: 'AGGREGATE',
    content: { logo: null, brochure: null, notes: "Built from user story ARVIJ-222. Its rules are named PC27_… in the rule library." },
  };
}

export const PRESIDENTS_CLUB: StoryContest = {
  bulletin: PC_BULLETIN,
  name: "2027 Presidents' Club",
  story: STORY,
  dates: { start: '2026-01-01', end: '2026-12-31', visible_until: '2027-03-31' },
  catalogue: PC_CATALOGUE,
  rules: pcRules,
  config: pcConfig,
};
export const loadPresidentsClub = (db: Db) => loadStoryContest(db, PRESIDENTS_CLUB);
