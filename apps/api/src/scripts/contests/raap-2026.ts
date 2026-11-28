import { C, G, call, fld, kase, lit, nlit, tlit, type CondNode, type Expr } from '@cc/rule-engine';
import { emptyReward, emptyRoute, newId, type ContestConfig } from '@cc/contest';
import type { Db } from '../../db.ts';
import { AGENT_STATUS, HIERARCHY, PAMB_STORE, PAMB_TEAM_IPR, RECRUITMENT, VNA_BASE_METRIC } from './catalogue.ts';
import { categoriesWon, def, eq, gte, isIn, loadStoryContest, rankAmong, ruleMaker, withinTop, type Ref, type StoryCatalogue, type StoryContest, type StoryRule } from './loader.ts';

/*
 * 2026 RAAP (PAMB), from user story ARVIJ-2425 (signed off 25 Nov 2026, except the Health TPC rules).
 * Every rule is named and output as RAAP26_… and is complete (D-066). Like Top Achievers (D-069), each
 * award category is a Reward Definition with a winner rule, and the Reward rule lists the categories won.
 * Every category is ranked within each of four regions.
 *
 * Read from the story, where it was unclear:
 *   - Only candidates are ranked, as in Top Achievers and Presidents' Club. The story ranks everyone in the
 *     region and keeps candidates afterwards, which lets a non-candidate take a place (open question 21).
 *   - GROUP_ELIGIBLE_FLAG isn't defined; it is the agency manager flag (AM, SAM, GM), as group means an AM's group.
 *   - Rules 21b and 22 compare the flag with 80 and 85; they test the group and direct unit IPR.
 *   - The comment of 25 Nov 2026 and the story's note say Top 3 Rookie Agent and Top 10 Wealth Planner use
 *     the personal IPR qualification (Rule 21), so the separate rookie and first-year IPR rules aren't used.
 *   - Personal TPC follows the story's alternate rule: part A alone when part A or part B is 0 or less (or
 *     part B is empty), otherwise part A plus part B capped at 25% of part A.
 *   - Validated new agents (with the 1,800 case window and immediate-family exclusion) are an agent-level
 *     column from the data team, as in Top Achievers. Region codes that the mapping doesn't list are ranked
 *     together as "Not mapped", as the story's CASE without ELSE would.
 *   - Left out: the Health categories (Rules 13 to 15, 26, 29, 34, 37, 40 and 45), not signed off.
 *   - The contest period isn't given; it runs 1 Jan to 31 Dec 2026.
 */

export const RAAP_BULLETIN = 'RAAP_2026';
const STORY = 'RAAP 2026 (ARVIJ-2425)';
const r = ruleMaker(STORY);
const P = (s: string) => `RAAP26_${s}`;

export const RAAP_CATALOGUE: StoryCatalogue = {
  baseMetrics: [VNA_BASE_METRIC],
  fields: {
    METRIC_STORE: [...PAMB_STORE, ...PAMB_TEAM_IPR],
    AGENT_FACT: [...AGENT_STATUS, ...HIERARCHY, ...RECRUITMENT,
      { name: 'REGION_CODE', label: 'Region code', type: 'ENUM', values: ['S', 'N', 'SWK', 'SBH', 'EC', 'C', 'C2'], description: "The agent's region, mapped to four regions for RAAP" },
    ],
  },
};

const TPC = { personal: P('PERSONAL_INSURANCE_TPC'), du: P('DIRECT_UNIT_INSURANCE_TPC'), group: P('GROUP_INSURANCE_TPC') };
const CASES = { personal: P('PERSONAL_TOTAL_CASE_COUNT'), du: P('DIRECT_UNIT_TOTAL_CASE_COUNT'), group: P('GROUP_TOTAL_CASE_COUNT') };
const VNA = { count: P('QUALIFIED_VNA_COUNT'), tpc: P('TOTAL_VNA_TPC') };
const REGION = P('REGION');
type Seg = 'agent' | 'rookie' | 'um' | 'am' | 'du';

const CATEGORIES: { key: string; name: string; no: [number, number]; when: CondNode[]; by: string; tie: string; top: number; seg: Seg; base: string }[] = [
  { key: 'GROUP_TOP_3_AGENCY_MANAGER', name: 'Group Top 3 Agency Manager', no: [25, 36], seg: 'am', top: 3, by: TPC.group, tie: CASES.group, base: 'METRIC_STORE.TPC_WITH_REPRICING',
    when: [eq(P('AGENCY_MANAGER_ELIGIBLE_FLAG'), 'Y'), gte(TPC.group, 1000000), eq(P('GROUP_IPR_QUALIFIED_FLAG'), 'Y')] },
  { key: 'DU_TOP_3_AGENCY_MANAGER', name: 'Direct Unit Top 3 Agency Manager', no: [27, 38], seg: 'am', top: 3, by: TPC.du, tie: CASES.du, base: 'METRIC_STORE.TPC_WITH_REPRICING',
    when: [eq(P('AGENCY_MANAGER_ELIGIBLE_FLAG'), 'Y'), gte(TPC.du, 500000), eq(P('DIRECT_UNIT_IPR_QUALIFIED_FLAG'), 'Y')] },
  { key: 'TOP_3_UNIT_MANAGER', name: 'Top 3 Unit Manager', no: [28, 39], seg: 'um', top: 3, by: TPC.du, tie: CASES.du, base: 'METRIC_STORE.TPC_WITH_REPRICING',
    when: [eq(P('UNIT_MANAGER_ELIGIBLE_FLAG'), 'Y'), gte(TPC.du, 500000), eq(P('DIRECT_UNIT_IPR_QUALIFIED_FLAG'), 'Y')] },
  { key: 'GROUP_TOP_3_RECRUITER', name: 'Group Top 3 Recruiter', no: [30, 41], seg: 'am', top: 3, by: VNA.count, tie: VNA.tpc, base: 'AGENT_FACT.VALIDATED_NEW_AGENT',
    when: [eq(P('AGENCY_MANAGER_ELIGIBLE_FLAG'), 'Y'), gte(VNA.count, 2)] },
  { key: 'DU_TOP_3_RECRUITER', name: 'Direct Unit Top 3 Recruiter', no: [31, 42], seg: 'du', top: 3, by: VNA.count, tie: VNA.tpc, base: 'AGENT_FACT.VALIDATED_NEW_AGENT',
    when: [eq(P('DIRECT_UNIT_ELIGIBLE_FLAG'), 'Y'), gte(VNA.count, 2)] },
  { key: 'TOP_3_ROOKIE_AGENT', name: 'Top 3 Rookie Agent', no: [32, 43], seg: 'rookie', top: 3, by: TPC.personal, tie: CASES.personal, base: 'METRIC_STORE.TPC_WITH_REPRICING',
    when: [eq(P('ROOKIE_AGENT_FLAG'), 'Y'), gte(TPC.personal, 125000), eq(P('PERSONAL_IPR_QUALIFIED_FLAG'), 'Y')] },
  { key: 'TOP_10_WEALTH_PLANNER', name: 'Top 10 Wealth Planner', no: [33, 44], seg: 'agent', top: 10, by: TPC.personal, tie: CASES.personal, base: 'METRIC_STORE.TPC_WITH_REPRICING',
    when: [eq(P('AGENT_ELIGIBLE_FLAG'), 'Y'), gte(TPC.personal, 250000), eq(P('PERSONAL_IPR_QUALIFIED_FLAG'), 'Y')] },
];
const candCol = (c: (typeof CATEGORIES)[number]) => P(`${c.key}_CANDIDATE_FLAG`);
const rankCol = (c: (typeof CATEGORIES)[number]) => P(`${c.key}_RANK`);
const winCol = (c: (typeof CATEGORIES)[number]) => P(`${c.key}_WINNER_FLAG`);

const level = (no: number, key: string, levels: string[], what: string) =>
  r('ELIGIBILITY', P(`${key}_ELIGIBILITY_RULE`), P(`${key}_ELIGIBLE_FLAG`), `Rule ${no}: ${what}.`, def('FLAG', { condition: G('ALL', [levels.length === 1 ? eq('AGENT_LEVEL', levels[0]) : isIn('AGENT_LEVEL', levels), eq('STATUS', 'ACTIVE')]) }));
const fromStore = (no: string, out: string, col: string, what: string) =>
  r('DERIVATION', P(`${out}_RULE`), P(out), `Rule ${no}: ${what} from the metric store.`, def('CALC', { expression: fld(col) }));
const teamTotal = (purpose: 'DERIVATION' | 'GENERAL', no: string, out: string, fn: 'SUM' | 'COUNT', expr: Expr, by: string, what: string, filter: CondNode[] | null = null) =>
  r(purpose, P(`${out}_RULE`), P(out), `Rule ${no}: ${what}.`, def('ROLLUP', { rollup: { fn, by, expr, filter: filter && G('ALL', filter) } }));

export function raapRules(): StoryRule[] {
  const A = 'PART_A_WITH_REPRICING', B = 'PART_B_WITH_REPRICING';
  return [
    // AC1: eligibility, Rules 1 to 5
    level(1, 'AGENT', ['AGENT'], 'active agents (tier AGENT)'),
    level(2, 'AGENCY_MANAGER', ['AM', 'SAM', 'GM'], 'active agency managers (AM, SAM, GM)'),
    level(3, 'UNIT_MANAGER', ['UM1', 'UM2'], 'active unit managers (UM1, UM2)'),
    level(4, 'DIRECT_UNIT', ['AM', 'SAM', 'UM1', 'UM2', 'GM'], 'active direct unit leaders (UM1 to GM)'),
    r('ELIGIBILITY', P('ROOKIE_AGENT_RULE'), P('ROOKIE_AGENT_FLAG'), 'Rule 5: active agents appointed 1 Oct 2025 to 31 Dec 2026.',
      def('FLAG', { condition: G('ALL', [eq('AGENT_LEVEL', 'AGENT'), C('APPOINTMENT_DATE', 'BETWEEN', lit(['2025-10-01', '2026-12-31'])), eq('STATUS', 'ACTIVE')]) })),
    // Rule 35: the four regions every category is ranked within
    r('GENERAL', P('REGION_MAPPING_RULE'), REGION, 'Rule 35: the region each agent is ranked in.',
      def('CALC', { expression: kase([
        [G('ALL', [eq('REGION_CODE', 'S')]), tlit('Southern')],
        [G('ALL', [eq('REGION_CODE', 'N')]), tlit('Northern')],
        [G('ALL', [isIn('REGION_CODE', ['SWK', 'SBH'])]), tlit('East Malaysia')],
        [G('ALL', [isIn('REGION_CODE', ['EC', 'C', 'C2'])]), tlit('Central and East Coast')],
      ], tlit('Not mapped')) })),

    // AC2: derived metrics. Rule 6 is the story's alternate rule on the metric store's PAMB part A and B.
    r('DERIVATION', P('PERSONAL_INSURANCE_TPC_RULE'), TPC.personal, 'Rule 6: PAMB TPC from the metric store. Part A alone when part A or part B is 0 or less (or part B is empty), otherwise part A plus part B capped at 25% of part A.',
      def('CALC', { expression: kase([[G('ANY', [C(A, 'LTE', lit(0)), C(B, 'LTE', lit(0)), C(B, 'IS_NULL', null)]), fld(A)]],
        call('ADD', [fld(A), call('LEAST', [fld(B), call('MULTIPLY', [fld(A), nlit(0.25)])])])) })),
    teamTotal('DERIVATION', '7', 'GROUP_INSURANCE_TPC', 'SUM', fld(TPC.personal), 'AM_UPLINE_ID', "personal insurance TPC added up over each agency manager's group"),
    teamTotal('DERIVATION', '8', 'DIRECT_UNIT_INSURANCE_TPC', 'SUM', fld(TPC.personal), 'UNIT_LEADER_ID', "personal insurance TPC added up over each unit leader's direct unit"),
    fromStore('9', 'CURRENT_YEAR_IPR', 'CURRENT_YEAR_IPR', "the agent's PAMB current-year IPR"),
    fromStore('10', 'FIRST_YEAR_IPR', 'FIRST_YEAR_IPR', "the agent's PAMB first-year IPR"),
    fromStore('11', 'GROUP_IPR', 'PAMB_GROUP_IPR', "the leader's PAMB group first-year IPR"),
    fromStore('12', 'DIRECT_UNIT_IPR', 'PAMB_DIRECT_UNIT_IPR', "the leader's PAMB direct unit first-year IPR"),
    fromStore('18', 'PERSONAL_TOTAL_CASE_COUNT', 'CASE_COUNT_1800', "the agent's PAMB 1,800 case count"),
    teamTotal('DERIVATION', '19', 'GROUP_TOTAL_CASE_COUNT', 'SUM', fld(CASES.personal), 'AM_UPLINE_ID', "1,800 case counts added up over each agency manager's group"),
    teamTotal('DERIVATION', '20', 'DIRECT_UNIT_TOTAL_CASE_COUNT', 'SUM', fld(CASES.personal), 'UNIT_LEADER_ID', "1,800 case counts added up over each unit leader's direct unit"),

    // Rules 16 and 17: qualified validated new agents, counted and added up for each recruiter
    r('MILESTONE', P('VNA_QUALIFIED_RULE'), P('VNA_QUALIFIED_FLAG'), 'Rule 16: a PAMB validated new agent with personal TPC of at least RM25,000 and current-year IPR of at least 90%.',
      def('FLAG', { condition: G('ALL', [eq('VALIDATED_NEW_AGENT', 'Y'), eq('BUSINESSUNITNAME', 'PAMB'), gte(TPC.personal, 25000), gte(P('CURRENT_YEAR_IPR'), 90)]) })),
    teamTotal('DERIVATION', '16', 'QUALIFIED_VNA_COUNT', 'COUNT', fld('AGENT_CODE'), 'UPLINE_ID', 'qualified validated new agents counted for each recruiter', [eq(P('VNA_QUALIFIED_FLAG'), 'Y')]),
    teamTotal('GENERAL', '17', 'TOTAL_VNA_TPC', 'SUM', fld(TPC.personal), 'UPLINE_ID', "the qualified validated new agents' personal TPC added up for each recruiter", [eq(P('VNA_QUALIFIED_FLAG'), 'Y')]),

    // AC3: IPR qualifications, Rules 21 to 22
    r('MILESTONE', P('PERSONAL_IPR_QUALIFICATION_RULE'), P('PERSONAL_IPR_QUALIFIED_FLAG'), 'Rule 21: first-year IPR of at least 85%, or, for rookies and agents appointed 1 Jan to 30 Sep 2025, current-year IPR of at least 90%.',
      def('FLAG', { condition: G('ANY', [
        gte(P('FIRST_YEAR_IPR'), 85),
        G('ALL', [G('ANY', [eq(P('ROOKIE_AGENT_FLAG'), 'Y'), C('APPOINTMENT_DATE', 'BETWEEN', lit(['2025-01-01', '2025-09-30']))]), gte(P('CURRENT_YEAR_IPR'), 90)]),
      ]) })),
    r('MILESTONE', P('GROUP_IPR_QUALIFIED_RULE'), P('GROUP_IPR_QUALIFIED_FLAG'), 'Rule 21: group IPR of at least 80%.', def('FLAG', { condition: G('ALL', [gte(P('GROUP_IPR'), 80)]) })),
    r('MILESTONE', P('DIRECT_UNIT_IPR_QUALIFIED_RULE'), P('DIRECT_UNIT_IPR_QUALIFIED_FLAG'), 'Rule 22: direct unit IPR of at least 85%.', def('FLAG', { condition: G('ALL', [gte(P('DIRECT_UNIT_IPR'), 85)]) })),

    // AC3: candidates; AC4: rankings within each region, then the winners
    ...CATEGORIES.map(c => r('MILESTONE', P(`${c.key}_CANDIDATE_RULE`), candCol(c), `Rule ${c.no[0]}: a candidate for ${c.name}.`, def('FLAG', { condition: G('ALL', c.when) }))),
    ...CATEGORIES.map(c => r('DERIVATION', P(`${c.key}_RANKING_RULE`), rankCol(c), `Rule ${c.no[1]}: place among the ${c.name} candidates in the same region.`,
      rankAmong(candCol(c), c.by, c.tie, REGION))),
    ...CATEGORIES.map(c => r('MILESTONE', P(`${c.key}_WINNER_RULE`), winCol(c), `Rule ${c.no[1]}: winners are places 1 to ${c.top} in each region.`, withinTop(rankCol(c), c.top))),

    // The contest's Reward rule: every category won (D-069)
    r('REWARD', P('CATEGORIES_WON_RULE'), P('CATEGORIES_WON'), 'The categories the agent won, joined with commas, otherwise NOT A WINNER.',
      categoriesWon(CATEGORIES.map(c => ({ flag: winCol(c), name: c.name })))),
  ];
}

const SEGMENTS: { key: Seg; name: string; levels: string[]; rule: string }[] = [
  { key: 'agent', name: 'Agent', levels: ['AGENT'], rule: P('AGENT_ELIGIBLE_FLAG') },
  { key: 'rookie', name: 'Rookie Agent', levels: ['AGENT'], rule: P('ROOKIE_AGENT_FLAG') },
  { key: 'um', name: 'Unit Manager', levels: ['UM1', 'UM2'], rule: P('UNIT_MANAGER_ELIGIBLE_FLAG') },
  { key: 'am', name: 'Agency Manager', levels: ['AM', 'SAM', 'GM'], rule: P('AGENCY_MANAGER_ELIGIBLE_FLAG') },
  { key: 'du', name: 'Direct Unit Leader', levels: ['UM1', 'UM2', 'AM', 'SAM', 'GM'], rule: P('DIRECT_UNIT_ELIGIBLE_FLAG') },
];

export function raapConfig(ref: (output: string) => Ref): ContestConfig {
  const seg = Object.fromEntries(SEGMENTS.map(s => [s.key, newId()])) as Record<Seg, string>;
  const card = (name: string, base: string, rule: string, segs: Seg[]) => ({ id: newId(), base_metric: base, derived_name: name, rule: ref(rule), segment_ids: segs.map(k => seg[k]) });
  const rankName = (c: (typeof CATEGORIES)[number]) => `${c.name} Rank`;
  return {
    segments: SEGMENTS.map(s => ({ id: seg[s.key], name: s.name, levels: s.levels, as_on_date: '2026-12-31', agent_rule: ref(s.rule), participants: null })),
    metrics: [
      card('Derived Personal Insurance TPC', 'METRIC_STORE.TPC_WITH_REPRICING', TPC.personal, ['agent', 'rookie']),
      card('Derived Direct Unit Insurance TPC', 'METRIC_STORE.TPC_WITH_REPRICING', TPC.du, ['um', 'am']),
      card('Derived Group Insurance TPC', 'METRIC_STORE.TPC_WITH_REPRICING', TPC.group, ['am']),
      card('Derived Qualified VNA Count', 'AGENT_FACT.VALIDATED_NEW_AGENT', VNA.count, ['du']),
      ...CATEGORIES.map(c => card(rankName(c), c.base, rankCol(c), [c.seg])),
    ],
    gates: [],
    reward_definitions: CATEGORIES.map(c => ({ id: newId(), milestones: [{
      id: newId(), priority: 1, name: c.name,
      routes: [{ ...emptyRoute(), segment_ids: [seg[c.seg]], derived_names: [rankName(c)], value: c.top, rule: ref(winCol(c)) }],
    }] })),
    reward: { ...emptyReward(), type: 'DIGITAL_RECOGNITION', object_value: 'RAAP 2026 Award', resolution: 'ADD_ALL_REWARDS',
      cap_value: 1, cap_instance: 'PER_AWARD', recurrence: 'ONCE', rule: ref(P('CATEGORIES_WON')) },
    total_rewards: 'AGGREGATE',
    content: { logo: null, brochure: null, notes: 'Built from user story ARVIJ-2425. Its rules are named RAAP26_… in the rule library. Every category is ranked within each region.' },
  };
}

export const RAAP: StoryContest = {
  bulletin: RAAP_BULLETIN,
  name: '2026 RAAP',
  story: STORY,
  dates: { start: '2026-01-01', end: '2026-12-31', visible_until: '2027-03-31' },
  catalogue: RAAP_CATALOGUE,
  rules: raapRules,
  config: raapConfig,
};
export const loadRaap = (db: Db) => loadStoryContest(db, RAAP);
