import { C, G, call, fld, kase, lit, nlit, rankOrder, tlit, type CondNode, type Expr } from '@cc/rule-engine';
import { emptyReward, emptyRoute, newId, type ContestConfig } from '@cc/contest';
import type { Db } from '../../db.ts';
import { def, eq, gte, isIn, loadStoryContest, ruleMaker, type Ref, type StoryCatalogue, type StoryContest, type StoryRule } from './loader.ts';

/*
 * 2026 Top Achievers (PAMB), from user story ARVIJ-2424 (signed off 25 Nov 2026, except Top 5 MDRT
 * Builder). Every rule is named and output as TA26_… and is complete (D-066). It uses the Ranking and
 * Team total rule types (D-068): each award category is a Reward Definition whose route uses a winner
 * rule (place ≤ N among the candidates), and the one Reward rule lists the categories won (D-069).
 *
 * Read from the story, where it was unclear:
 *   - Personal TPC, IPR and case count are PAMB figures from the metric store, as the comments say:
 *     TPC part A and B with repricing, and new agent-level columns for first-year and current-year
 *     IPR and the 1,800 case count. Unit and group TPC and case counts are team totals by UNIT_LEADER_ID
 *     and AM_UPLINE_ID, as the rules write them; unit and group IPR are the metric store's (D-067).
 *   - Validated new agents are counted by UPLINE_ID (the recruiter). Whether an agent is a validated new
 *     agent (contract month + 1 case window, 1,800 case) is an agent-level column from the data team.
 *   - Rule 38's tie-break, VNA aggregated TPC, isn't defined; it is the qualified recruits' TPC added up.
 *   - Emerging entrepreneurs are aged 35 or under at the contest end (age at last birthday).
 *   - "Rank 1 shall be the Winner" for the single-winner categories; top N for the others. Ties share a place.
 *   - Left out: Top 5 MDRT Builder (Rules 16, 34 and 39), not signed off and reading another contest's results.
 */

export const TA_BULLETIN = 'TA_2026';
const STORY = 'Top Achievers 2026 (ARVIJ-2424)';
const r = ruleMaker(STORY);
const P = (s: string) => `TA26_${s}`;
const YN = ['Y', 'N'];
const LEVELS = ['AGENT', 'UM1', 'UM2', 'AM', 'SAM', 'GM'];

export const TA_CATALOGUE: StoryCatalogue = {
  fields: {
    AGENT_FACT: [
      { name: 'UNIT_LEADER_ID', label: 'Unit leader', type: 'STRING', description: "The agent code of the agent's direct unit leader" },
      { name: 'AM_UPLINE_ID', label: 'AM upline', type: 'STRING', description: "The agent code of the agency manager whose group the agent is in" },
      { name: 'UPLINE_ID', label: 'Recruiter', type: 'STRING', description: 'The agent code of the leader who recruited the agent' },
      { name: 'DATE_OF_BIRTH', label: 'Date of birth', type: 'DATE' },
      { name: 'PREVIOUS_AGENT_TIER', label: 'Previous agent tier', type: 'ENUM', values: LEVELS, description: 'Tier before the latest promotion, from hierarchy history' },
      { name: 'POSITION_EFFECTIVE_DATE', label: 'Position effective date', type: 'DATE', description: 'When the current tier took effect' },
      { name: 'REJOIN_AGENT', label: 'Rejoined agent', type: 'ENUM', values: YN },
      { name: 'TOP_5_Y1Y2_WINNER_2025_FLAG', label: '2025 Top 5 Y1/Y2 winner', type: 'ENUM', values: YN },
      { name: 'VALIDATED_NEW_AGENT', label: 'Validated new agent', type: 'ENUM', values: YN, description: 'Contracted, with a 1,800 case submitted within the contract month + 1, and not rejoined' },
    ],
    METRIC_STORE: [
      { name: 'FIRST_YEAR_IPR', label: 'First-year IPR', type: 'NUMBER', description: "The agent's first-year IPR (%), PAMB, from the metric store" },
      { name: 'CURRENT_YEAR_IPR', label: 'Current-year IPR', type: 'NUMBER', description: "The agent's current-year IPR (%), PAMB, from the metric store" },
      { name: 'CASE_COUNT_1800', label: 'Case count (1,800)', type: 'NUMBER', description: "The agent's total case count at 1,800, PAMB, from the metric store" },
    ],
  },
  baseMetrics: [['AGENT_FACT.VALIDATED_NEW_AGENT', 'Validated new agents', { parent: 'AGENT_FACT', attribute: 'VALIDATED_NEW_AGENT' }]],
};

/* The output columns the categories read */
const TPC = { personal: P('PERSONAL_INSURANCE_TPC'), du: P('DIRECT_UNIT_INSURANCE_TPC'), group: P('GROUP_INSURANCE_TPC') };
const CASES = { personal: P('PERSONAL_CASE_COUNT_1800'), du: P('DIRECT_UNIT_CASE_COUNT_1800'), group: P('GROUP_CASE_COUNT_1800') };
const VNA = { count: P('VALIDATED_NEW_AGENT_COUNT'), tpc: P('VNA_AGGREGATED_TPC') };
type Seg = 'agent' | 'rookie' | 'um' | 'am' | 'leader';

/** The award categories: candidate rule (from the story), what they're ranked by, and how many win */
const CATEGORIES: { key: string; name: string; candidate: [number, string]; when: CondNode[]; by: string; tie: string; top: number; seg: Seg; base: string; rankRule: number }[] = [
  { key: 'TOP_10_AGENT', name: 'Top 10 Agent', candidate: [22, 'TOP_10_AGENT_CANDIDATE'], seg: 'agent', top: 10, by: TPC.personal, tie: CASES.personal, rankRule: 35,
    when: [eq(P('AGENT_ELIGIBLE_FLAG'), 'Y'), gte(TPC.personal, 500000), eq(P('AGENT_IPR_QUALIFIED_FLAG'), 'Y')], base: 'METRIC_STORE.TPC_WITH_REPRICING' },
  { key: 'TOP_5_ROOKIE_AGENT', name: 'Top 5 Rookie Agent', candidate: [23, 'TOP_5_ROOKIE_AGENT_CANDIDATE'], seg: 'rookie', top: 5, by: TPC.personal, tie: CASES.personal, rankRule: 36,
    when: [eq(P('ROOKIE_AGENT_FLAG'), 'Y'), gte(TPC.personal, 300000), gte(P('CURRENT_YEAR_IPR'), 90)], base: 'METRIC_STORE.TPC_WITH_REPRICING' },
  { key: 'TOP_3_GROUP_AM', name: 'Top 3 Group Agency Manager', candidate: [24, 'TOP_3_GROUP_AM_CANDIDATE'], seg: 'am', top: 3, by: TPC.group, tie: CASES.group, rankRule: 37,
    when: [eq(P('AGENCY_MANAGER_ELIGIBLE_FLAG'), 'Y'), gte(TPC.group, 10000000), eq(P('GROUP_IPR_QUALIFIED_FLAG'), 'Y')], base: 'METRIC_STORE.TPC_WITH_REPRICING' },
  { key: 'TOP_ROOKIE_GROUP_AM', name: 'Top Rookie Group Agency Manager', candidate: [25, 'TOP_ROOKIE_GROUP_AM_CANDIDATE'], seg: 'am', top: 1, by: TPC.group, tie: CASES.group, rankRule: 40,
    when: [eq(P('ROOKIE_LEADER_TYPE'), 'ROOKIE_AM'), gte(TPC.group, 3000000), eq(P('GROUP_IPR_QUALIFIED_FLAG'), 'Y')], base: 'METRIC_STORE.TPC_WITH_REPRICING' },
  { key: 'TOP_EMERGING_GROUP', name: 'Top Emerging Group Entrepreneur', candidate: [26, 'TOP_EMERGING_GROUP_CANDIDATE'], seg: 'am', top: 1, by: TPC.group, tie: CASES.group, rankRule: 41,
    when: [eq(P('EMERGING_ENTREPRENEUR_ELIGIBLE_FLAG'), 'Y'), eq('AGENT_LEVEL', 'AM'), gte(TPC.group, 5000000), eq(P('GROUP_IPR_QUALIFIED_FLAG'), 'Y')], base: 'METRIC_STORE.TPC_WITH_REPRICING' },
  { key: 'TOP_3_UNIT_MANAGER', name: 'Top 3 Unit Manager', candidate: [27, 'TOP_3_UNIT_MANAGER_CANDIDATE'], seg: 'um', top: 3, by: TPC.du, tie: CASES.du, rankRule: 42,
    when: [eq(P('UNIT_MANAGER_ELIGIBLE_FLAG'), 'Y'), gte(TPC.du, 3000000), eq(P('DIRECT_UNIT_IPR_QUALIFIED_FLAG'), 'Y')], base: 'METRIC_STORE.TPC_WITH_REPRICING' },
  { key: 'TOP_ROOKIE_UM', name: 'Top Rookie Unit Manager', candidate: [28, 'TOP_ROOKIE_UM_CANDIDATE'], seg: 'um', top: 1, by: TPC.du, tie: CASES.du, rankRule: 43,
    when: [eq(P('ROOKIE_LEADER_TYPE'), 'ROOKIE_UM'), gte(TPC.du, 1000000), eq(P('DIRECT_UNIT_IPR_QUALIFIED_FLAG'), 'Y')], base: 'METRIC_STORE.TPC_WITH_REPRICING' },
  { key: 'TOP_EMERGING_DU_UM', name: 'Top Emerging Direct Unit Manager', candidate: [29, 'TOP_EMERGING_DU_UM_CANDIDATE'], seg: 'um', top: 1, by: TPC.du, tie: CASES.du, rankRule: 44,
    when: [eq(P('EMERGING_ENTREPRENEUR_ELIGIBLE_FLAG'), 'Y'), isIn('AGENT_LEVEL', ['UM1', 'UM2']), gte(TPC.du, 2000000), eq(P('DIRECT_UNIT_IPR_QUALIFIED_FLAG'), 'Y')], base: 'METRIC_STORE.TPC_WITH_REPRICING' },
  { key: 'TOP_EMERGING_DU_AM', name: 'Top Emerging Direct Unit Agency Manager', candidate: [30, 'TOP_EMERGING_DU_AM_CANDIDATE'], seg: 'am', top: 1, by: TPC.du, tie: CASES.du, rankRule: 45,
    when: [eq(P('EMERGING_ENTREPRENEUR_ELIGIBLE_FLAG'), 'Y'), isIn('AGENT_LEVEL', ['AM', 'SAM', 'GM']), gte(TPC.du, 3000000), eq(P('DIRECT_UNIT_IPR_QUALIFIED_FLAG'), 'Y')], base: 'METRIC_STORE.TPC_WITH_REPRICING' },
  { key: 'TOP_3_DU_AM', name: 'Top 3 Direct Unit Agency Manager', candidate: [31, 'TOP_3_DU_AM_CANDIDATE'], seg: 'am', top: 3, by: TPC.du, tie: CASES.du, rankRule: 46,
    when: [eq(P('AGENCY_MANAGER_ELIGIBLE_FLAG'), 'Y'), gte(TPC.du, 5000000), eq(P('DIRECT_UNIT_IPR_QUALIFIED_FLAG'), 'Y')], base: 'METRIC_STORE.TPC_WITH_REPRICING' },
  { key: 'TOP_ROOKIE_DU_AM', name: 'Top Rookie Direct Unit Agency Manager', candidate: [32, 'TOP_ROOKIE_DU_AM_CANDIDATE'], seg: 'am', top: 1, by: TPC.du, tie: CASES.du, rankRule: 47,
    when: [eq(P('ROOKIE_LEADER_TYPE'), 'ROOKIE_AM'), gte(TPC.du, 1000000), eq(P('DIRECT_UNIT_IPR_QUALIFIED_FLAG'), 'Y')], base: 'METRIC_STORE.TPC_WITH_REPRICING' },
  { key: 'TOP_5_RECRUITER', name: 'Top 5 Recruiter', candidate: [33, 'TOP_5_RECRUITER_CANDIDATE'], seg: 'leader', top: 5, by: VNA.count, tie: VNA.tpc, rankRule: 38,
    when: [eq(P('AGENCY_LEADER_ELIGIBLE_FLAG'), 'Y'), gte(VNA.count, 3)], base: 'AGENT_FACT.VALIDATED_NEW_AGENT' },
];
const rankCol = (c: (typeof CATEGORIES)[number]) => P(`${c.key}_RANK`);
const winCol = (c: (typeof CATEGORIES)[number]) => P(`${c.key}_WINNER_FLAG`);

const level = (no: number, key: string, levels: string[], what: string) =>
  r('ELIGIBILITY', P(`${key}_ELIGIBILITY_RULE`), P(`${key}_ELIGIBLE_FLAG`), `Rule ${no}: ${what}.`, def('FLAG', { condition: G('ALL', [levels.length === 1 ? eq('AGENT_LEVEL', levels[0]) : isIn('AGENT_LEVEL', levels)]) }));
const fromStore = (no: string, out: string, col: string, what: string) =>
  r('DERIVATION', P(`${out}_RULE`), P(out), `Rule ${no}: ${what} from the metric store.`, def('CALC', { expression: fld(col) }));
const teamTotal = (purpose: 'DERIVATION' | 'GENERAL', no: string, out: string, fn: 'SUM' | 'COUNT', expr: Expr, by: string, what: string, filter: CondNode[] | null = null) =>
  r(purpose, P(`${out}_RULE`), P(out), `Rule ${no}: ${what}.`, def('ROLLUP', { rollup: { fn, by, expr, filter: filter && G('ALL', filter) } }));
const ifYes = (flag: string, text: string) => call('IF_YES', [fld(flag), tlit(text)]);

export function taRules(): StoryRule[] {
  return [
    // AC1: eligibility, Rules 1 to 7
    level(1, 'AGENT', ['AGENT'], 'agents (tier AGENT)'),
    level(2, 'UNIT_MANAGER', ['UM1', 'UM2'], 'unit managers (UM1, UM2)'),
    level(3, 'AGENCY_MANAGER', ['AM', 'SAM', 'GM'], 'agency managers (AM, SAM, GM)'),
    level(4, 'AGENCY_LEADER', ['UM1', 'UM2', 'AM', 'SAM', 'GM'], 'agency leaders (UM1 to GM)'),
    r('ELIGIBILITY', P('ROOKIE_AGENT_ELIGIBILITY_RULE'), P('ROOKIE_AGENT_FLAG'), 'Rule 5: agents appointed 1 Oct 2025 to 31 Dec 2026 who did not rejoin and were not a 2025 Top 5 Y1/Y2 winner.',
      def('FLAG', { condition: G('ALL', [eq('AGENT_LEVEL', 'AGENT'), C('APPOINTMENT_DATE', 'BETWEEN', lit(['2025-10-01', '2026-12-31'])), eq('REJOIN_AGENT', 'N'), eq('TOP_5_Y1Y2_WINNER_2025_FLAG', 'N')]) })),
    r('GENERAL', P('ROOKIE_LEADER_CLASSIFICATION_RULE'), P('ROOKIE_LEADER_TYPE'), 'Rule 6: leaders promoted in 2026, UM2 to AM (rookie AM) or agent to UM1 (rookie UM).',
      def('CALC', { expression: kase([
        [G('ALL', [eq('AGENT_LEVEL', 'AM'), eq('PREVIOUS_AGENT_TIER', 'UM2'), C('POSITION_EFFECTIVE_DATE', 'BETWEEN', lit(['2026-01-01', '2026-12-31']))]), tlit('ROOKIE_AM')],
        [G('ALL', [eq('AGENT_LEVEL', 'UM1'), eq('PREVIOUS_AGENT_TIER', 'AGENT'), C('POSITION_EFFECTIVE_DATE', 'BETWEEN', lit(['2026-01-01', '2026-12-31']))]), tlit('ROOKIE_UM')],
      ], tlit('NOT_ROOKIE_LEADER')) })),
    r('ELIGIBILITY', P('EMERGING_ENTREPRENEUR_ELIGIBILITY_RULE'), P('EMERGING_ENTREPRENEUR_ELIGIBLE_FLAG'), 'Rule 7: aged 35 or under at the contest end (born after the date 36 years before it).',
      def('FLAG', { condition: G('ALL', [C('DATE_OF_BIRTH', 'GT', { type: 'relative_date', amount: 36, unit: 'years', dir: 'before', anchor: 'contest.end_date' })]) })),

    // AC2: derived metrics, Rules 8 to 17B
    // An empty part B counts as 0: "Smaller of" skips empty values, which would otherwise give 125% of part A
    r('DERIVATION', P('PERSONAL_INSURANCE_TPC_RULE'), TPC.personal, 'Rule 8: PAMB TPC from the metric store, part A plus part B, with part B capped at 25% of part A. An empty part B counts as 0.',
      def('CALC', { expression: call('ADD', [fld('PART_A_WITH_REPRICING'), call('LEAST', [call('COALESCE', [fld('PART_B_WITH_REPRICING'), nlit(0)]), call('MULTIPLY', [fld('PART_A_WITH_REPRICING'), nlit(0.25)])])]) })),
    teamTotal('DERIVATION', '9', 'DIRECT_UNIT_INSURANCE_TPC', 'SUM', fld(TPC.personal), 'UNIT_LEADER_ID', "personal insurance TPC added up over each unit leader's direct unit"),
    teamTotal('DERIVATION', '10', 'GROUP_INSURANCE_TPC', 'SUM', fld(TPC.personal), 'AM_UPLINE_ID', "personal insurance TPC added up over each agency manager's group"),
    fromStore('11', 'FIRST_YEAR_IPR', 'FIRST_YEAR_IPR', "the agent's PAMB first-year IPR"),
    fromStore('12', 'CURRENT_YEAR_IPR', 'CURRENT_YEAR_IPR', "the agent's PAMB current-year IPR"),
    fromStore('13', 'DIRECT_UNIT_IPR', 'DIRECT_UNIT_IPR', "the leader's direct unit first-year IPR"),
    fromStore('14', 'GROUP_IPR', 'GROUP_IPR', "the leader's group first-year IPR"),
    fromStore('17', 'PERSONAL_CASE_COUNT_1800', 'CASE_COUNT_1800', "the agent's PAMB 1,800 case count"),
    teamTotal('DERIVATION', '17A', 'GROUP_CASE_COUNT_1800', 'SUM', fld(CASES.personal), 'AM_UPLINE_ID', "1,800 case counts added up over each agency manager's group"),
    teamTotal('DERIVATION', '17B', 'DIRECT_UNIT_CASE_COUNT_1800', 'SUM', fld(CASES.personal), 'UNIT_LEADER_ID', "1,800 case counts added up over each unit leader's direct unit"),

    // AC3: IPR and VNA qualifications, Rules 18 to 21, as signed off (same as PWP's)
    r('MILESTONE', P('AGENT_IPR_QUALIFICATION_RULE'), P('AGENT_IPR_QUALIFIED_FLAG'), 'Rule 18: first-year IPR of at least 85%, or, for rookies and agents appointed 1 Jan to 30 Sep 2025, current-year IPR of at least 90%.',
      def('FLAG', { condition: G('ANY', [
        gte(P('FIRST_YEAR_IPR'), 85),
        G('ALL', [G('ANY', [eq(P('ROOKIE_AGENT_FLAG'), 'Y'), C('APPOINTMENT_DATE', 'BETWEEN', lit(['2025-01-01', '2025-09-30']))]), gte(P('CURRENT_YEAR_IPR'), 90)]),
      ]) })),
    r('MILESTONE', P('GROUP_IPR_QUALIFIED_RULE'), P('GROUP_IPR_QUALIFIED_FLAG'), 'Rule 19: group IPR of at least 80%.', def('FLAG', { condition: G('ALL', [gte(P('GROUP_IPR'), 80)]) })),
    r('MILESTONE', P('DIRECT_UNIT_IPR_QUALIFIED_RULE'), P('DIRECT_UNIT_IPR_QUALIFIED_FLAG'), 'Rule 20: direct unit IPR of at least 85%.', def('FLAG', { condition: G('ALL', [gte(P('DIRECT_UNIT_IPR'), 85)]) })),
    r('MILESTONE', P('VNA_QUALIFIED_RULE'), P('VNA_QUALIFIED_FLAG'), 'Rule 21: a validated new agent with personal TPC of at least RM25,000 and current-year IPR of at least 90%.',
      def('FLAG', { condition: G('ALL', [eq('VALIDATED_NEW_AGENT', 'Y'), gte(TPC.personal, 25000), gte(P('CURRENT_YEAR_IPR'), 90)]) })),
    teamTotal('DERIVATION', '15', 'VALIDATED_NEW_AGENT_COUNT', 'COUNT', fld('AGENT_CODE'), 'UPLINE_ID', "qualified validated new agents counted for each recruiter", [eq(P('VNA_QUALIFIED_FLAG'), 'Y')]),
    teamTotal('GENERAL', '38 (tie-break)', 'VNA_AGGREGATED_TPC', 'SUM', fld(TPC.personal), 'UPLINE_ID', "the qualified validated new agents' personal TPC added up for each recruiter", [eq(P('VNA_QUALIFIED_FLAG'), 'Y')]),

    // AC3: candidates, Rules 22 to 33
    ...CATEGORIES.map(c => r('MILESTONE', P(`${c.candidate[1]}_RULE`), P(`${c.candidate[1]}_FLAG`), `Rule ${c.candidate[0]}: a candidate for ${c.name}.`,
      def('FLAG', { condition: G('ALL', c.when) }))),

    // AC4: rankings among the candidates, then the winners (place within the top N)
    ...CATEGORIES.map(c => r('DERIVATION', P(`${c.key}_RANKING_RULE`), rankCol(c), `Rule ${c.rankRule}: place among the ${c.name} candidates.`,
      def('RANK', { rank: { among: G('ALL', [eq(P(`${c.candidate[1]}_FLAG`), 'Y')]), partition: null, order: [rankOrder(fld(c.by)), rankOrder(fld(c.tie))] } }))),
    ...CATEGORIES.map(c => r('MILESTONE', P(`${c.key}_WINNER_RULE`), winCol(c), `Rule ${c.rankRule}: ${c.top === 1 ? 'the winner is place 1' : `winners are places 1 to ${c.top}`}.`,
      def('FLAG', { condition: G('ALL', [C(rankCol(c), 'LTE', lit(c.top))]) }))),

    // The contest's Reward rule: every category won (D-069)
    r('REWARD', P('CATEGORIES_WON_RULE'), P('CATEGORIES_WON'), 'The categories the agent won, joined with commas, otherwise NOT A WINNER.',
      def('CALC', { expression: kase([[G('ANY', CATEGORIES.map(c => eq(winCol(c), 'Y'))),
        CATEGORIES.slice(1).reduce<Expr>((acc, c) => call('JOIN_LIST', [acc, ifYes(winCol(c), c.name.toUpperCase())]), ifYes(winCol(CATEGORIES[0]), CATEGORIES[0].name.toUpperCase()))]],
      tlit('NOT A WINNER')) })),
  ];
}

const SEGMENTS: { key: Seg; name: string; levels: string[]; rule: string }[] = [
  { key: 'agent', name: 'Agent', levels: ['AGENT'], rule: P('AGENT_ELIGIBLE_FLAG') },
  { key: 'rookie', name: 'Rookie Agent', levels: ['AGENT'], rule: P('ROOKIE_AGENT_FLAG') },
  { key: 'um', name: 'Unit Manager', levels: ['UM1', 'UM2'], rule: P('UNIT_MANAGER_ELIGIBLE_FLAG') },
  { key: 'am', name: 'Agency Manager', levels: ['AM', 'SAM', 'GM'], rule: P('AGENCY_MANAGER_ELIGIBLE_FLAG') },
  { key: 'leader', name: 'Agency Leader', levels: ['UM1', 'UM2', 'AM', 'SAM', 'GM'], rule: P('AGENCY_LEADER_ELIGIBLE_FLAG') },
];

/** The contest: one Reward Definition per award category, each with its rank on a metric card */
export function taConfig(ref: (output: string) => Ref): ContestConfig {
  const seg = Object.fromEntries(SEGMENTS.map(s => [s.key, newId()])) as Record<Seg, string>;
  const card = (name: string, base: string, rule: string, segs: Seg[]) => ({ id: newId(), base_metric: base, derived_name: name, rule: ref(rule), segment_ids: segs.map(k => seg[k]) });
  const rankName = (c: (typeof CATEGORIES)[number]) => `${c.name} Rank`;
  return {
    segments: SEGMENTS.map(s => ({ id: seg[s.key], name: s.name, levels: s.levels, as_on_date: '2026-12-31', agent_rule: ref(s.rule), participants: null })),
    metrics: [
      card('Derived Personal Insurance TPC', 'METRIC_STORE.TPC_WITH_REPRICING', TPC.personal, ['agent', 'rookie']),
      card('Derived Direct Unit Insurance TPC', 'METRIC_STORE.TPC_WITH_REPRICING', TPC.du, ['um', 'am']),
      card('Derived Group Insurance TPC', 'METRIC_STORE.TPC_WITH_REPRICING', TPC.group, ['am']),
      card('Derived Validated New Agents', 'AGENT_FACT.VALIDATED_NEW_AGENT', VNA.count, ['leader']),
      ...CATEGORIES.map(c => card(rankName(c), c.base, rankCol(c), [c.seg])),
    ],
    gates: [],
    reward_definitions: CATEGORIES.map(c => ({ id: newId(), milestones: [{
      id: newId(), priority: 1, name: c.name,
      routes: [{ ...emptyRoute(), segment_ids: [seg[c.seg]], derived_names: [rankName(c)], value: c.top, rule: ref(winCol(c)) }],
    }] })),
    // One reward: its rule lists every category won (D-069)
    reward: { ...emptyReward(), type: 'DIGITAL_RECOGNITION', object_value: 'Top Achievers 2026 Award', resolution: 'ADD_ALL_REWARDS',
      cap_value: 1, cap_instance: 'PER_AWARD', recurrence: 'ONCE', rule: ref(P('CATEGORIES_WON')) },
    total_rewards: 'AGGREGATE',
    content: { logo: null, brochure: null, notes: 'Built from user story ARVIJ-2424. Its rules are named TA26_… in the rule library.' },
  };
}

export const TOP_ACHIEVERS: StoryContest = {
  bulletin: TA_BULLETIN,
  name: '2026 Top Achievers',
  story: STORY,
  dates: { start: '2026-01-01', end: '2026-12-31', visible_until: '2027-03-31' },
  catalogue: TA_CATALOGUE,
  rules: taRules,
  config: taConfig,
};
export const loadTopAchievers = (db: Db) => loadStoryContest(db, TOP_ACHIEVERS);
