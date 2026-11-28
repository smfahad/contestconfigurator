import { C, G, call, fld, kase, lit, nlit, tlit, type Expr, type RuleDefinition } from '@cc/rule-engine';
import { emptyReward, emptyRoute, newId, type ContestConfig } from '@cc/contest';
import type { Db } from '../../db.ts';
import { def, eq, gte, loadStoryContest, ruleMaker, type Ref, type StoryCatalogue, type StoryContest, type StoryRule } from './loader.ts';

/*
 * 2027 MDRT Series, from user story ARVIJ-221 (signed off 5 Nov 2026), replacing the earlier choice to
 * stand MDRT 2026 (765) in for it (D-067, D-072). New rules are named MDRT27_…; rules that are already the
 * story's are reused as they are: FYP (RUL-029, built in the app from the story's metric store formula) and
 * the four YTD totals it reads, FYC and income (Rules 4 and 5), and their six milestone rules.
 *
 * Read from the story, where it was unclear:
 *   - FYP (Rule 3) follows its metric store formula: part A is YTD FYP combined (taken to be regular, linked
 *     and PSA) plus 10% of group insurance and 6% of single premium; part B is 6% of unit trust, and counts
 *     only when part A is at least 50% of the MDRT value. Reversals and ROP are left out when the metric
 *     store loads. The YTD columns are added up over the contest period, as the library's totals do; that
 *     is only right if the table has one row per agent per period (open question 20).
 *   - TPC (Rules 6 and 7) is the metric store's parts, with an empty part B counted as 0 (open question 26).
 *   - The reward (Rule 18) also needs Minimum TPC (Rule 8): the story's Rule 18 doesn't mention it, but
 *     the contest's common qualification does, and without it an agent who fails it would still show a
 *     milestone (D-072).
 *   - The contest period isn't given; it runs 1 Jan to 31 Dec 2026, visible until 31 Mar 2027.
 */

export const MDRT27_BULLETIN = 'MDRT_2027';
const STORY = '2027 MDRT Series (ARVIJ-221)';
const r = ruleMaker(STORY);
const P = (s: string) => `MDRT27_${s}`;

export const MDRT27_CATALOGUE: StoryCatalogue = {
  // Already in the production catalogue (added 19 Nov 2026); listed so a fresh database has it too
  tables: [{
    code: 'AGENT_PRODUCTION_CONTEST', label: 'Agent Production Contest', physical_name: 'dev_curated_catalog.metric_store.agent_production_contest',
    grain: 'One row per policy event', role: 'FACT', description: '',
    fields: [
      { name: 'AGENT_ID', label: 'Agent ID', type: 'STRING' },
      { name: 'ENTITY', label: 'Entity', type: 'STRING' },
      { name: 'PRODUCTION_DATE', label: 'Production Date', type: 'DATE' },
      { name: 'YTD_FYP_COMBINED', label: 'YTD FYP Combined', type: 'NUMBER' },
      { name: 'YTD_FYP_SP', label: 'YTD FYP SP', type: 'NUMBER' },
      { name: 'FYP_YTD_GROUP_INSURANCE', label: 'FYP YTD Group Insurance', type: 'NUMBER' },
      { name: 'YTD_FYP_UNIT_TRUST', label: 'YTD FYP Unit Trust', type: 'NUMBER' },
    ],
  }],
};

/** The YTD totals the library already has (RUL-032 to RUL-035), with their own names and descriptions */
const ytdTotal = (out: string, col: string, what: string): StoryRule => ({
  purpose: 'GENERAL', name: out, output_column: out,
  description: `Each agent's ${what} (${col}) added up over the contest period. Read by DERIVED_MDRT_FYP.`,
  definition: def('AGGREGATE', { source: 'AGENT_PRODUCTION_CONTEST', aggregate: { fn: 'SUM', expr: fld(col), filter: G('ALL', [C('PRODUCTION_DATE', 'IN_CONTEST_PERIOD', null)]) } }),
});
const z = (f: string) => call('COALESCE', [fld(f), nlit(0)]);
const tpc = (a: string, b: string) => call('ADD', [fld(a), call('LEAST', [z(b), call('MULTIPLY', [fld(a), nlit(0.25)])])]);
/** Rule 3, as the library already has it (RUL-029 MDRT_FYP, built in the app on 19 Nov 2026 with "% of"): part B (unit trust)
 *  counts only when part A is at least 50% of 398,400. Its "at least 0" for part B gives the same answer as the story's "above 0". */
const MDRT_FYP_FROM_LIBRARY: StoryRule = {
  purpose: 'DERIVATION', name: 'MDRT_FYP', output_column: 'DERIVED_MDRT_FYP',
  description: "IF\n \n(\n(ytd_fyp_combined*100%) + (fyp_ytd_group_insurance * 10%) +\n(ytd_fyp_sp * 6%)\n>= (398400* 50%))\nAND\n(fyp_ytd_unit_trust * 6%) >=0\n)\nTHEN\n(ytd_fyp_combined*100%) + (fyp_ytd_group_insurance * 10%) +\n(ytd_fyp_sp * 6%)\n \n(fyp_ytd_unit_trust * 6%)\nELSE\n(ytd_fyp_combined*100%) + (fyp_ytd_group_insurance * 10%) +\n(ytd_fyp_sp * 6%)",
  definition: {"kind": "CALC", "source": null, "aggregate": null, "condition": null, "expression": {"id": "f13", "else": {"fn": "ADD", "id": "f24", "args": [{"fn": "ADD", "id": "f20", "args": [{"fn": "PERCENT_OF", "id": "f16", "args": [{"id": "f15", "kind": "NUMBER", "type": "literal", "value": 100}, {"id": "f14", "type": "field", "field": "TOTAL_YTD_FYP_COMBINED"}], "type": "call"}, {"fn": "PERCENT_OF", "id": "f19", "args": [{"id": "f18", "kind": "NUMBER", "type": "literal", "value": 10}, {"id": "f17", "type": "field", "field": "TOTAL_FYP_YTD_GROUP_INSURANCE"}], "type": "call"}], "type": "call"}, {"fn": "PERCENT_OF", "id": "f23", "args": [{"id": "f22", "kind": "NUMBER", "type": "literal", "value": 6}, {"id": "f21", "type": "field", "field": "TOTAL_YTD_FYP_SP"}], "type": "call"}], "type": "call"}, "type": "case", "whens": [{"id": "f25", "then": {"fn": "ADD", "id": "f61", "args": [{"fn": "ADD", "id": "f57", "args": [{"fn": "ADD", "id": "f53", "args": [{"fn": "PERCENT_OF", "id": "f49", "args": [{"id": "f48", "kind": "NUMBER", "type": "literal", "value": 100}, {"id": "f47", "type": "field", "field": "TOTAL_YTD_FYP_COMBINED"}], "type": "call"}, {"fn": "PERCENT_OF", "id": "f52", "args": [{"id": "f51", "kind": "NUMBER", "type": "literal", "value": 10}, {"id": "f50", "type": "field", "field": "TOTAL_FYP_YTD_GROUP_INSURANCE"}], "type": "call"}], "type": "call"}, {"fn": "PERCENT_OF", "id": "f56", "args": [{"id": "f55", "kind": "NUMBER", "type": "literal", "value": 6}, {"id": "f54", "type": "field", "field": "TOTAL_YTD_FYP_SP"}], "type": "call"}], "type": "call"}, {"fn": "PERCENT_OF", "id": "f60", "args": [{"id": "f59", "kind": "NUMBER", "type": "literal", "value": 6}, {"id": "f58", "type": "field", "field": "TOTAL_YTD_FYP_UNIT_TRUST"}], "type": "call"}], "type": "call"}, "when": {"id": "f46", "mode": "ALL", "type": "group", "children": [{"id": "f40", "left": {"fn": "ADD", "id": "f36", "args": [{"fn": "ADD", "id": "f32", "args": [{"fn": "PERCENT_OF", "id": "f28", "args": [{"id": "f27", "kind": "NUMBER", "type": "literal", "value": 100}, {"id": "f26", "type": "field", "field": "TOTAL_YTD_FYP_COMBINED"}], "type": "call"}, {"fn": "PERCENT_OF", "id": "f31", "args": [{"id": "f30", "kind": "NUMBER", "type": "literal", "value": 10}, {"id": "f29", "type": "field", "field": "TOTAL_FYP_YTD_GROUP_INSURANCE"}], "type": "call"}], "type": "call"}, {"fn": "PERCENT_OF", "id": "f35", "args": [{"id": "f34", "kind": "NUMBER", "type": "literal", "value": 6}, {"id": "f33", "type": "field", "field": "TOTAL_YTD_FYP_SP"}], "type": "call"}], "type": "call"}, "type": "compare", "right": {"fn": "PERCENT_OF", "id": "f39", "args": [{"id": "f38", "kind": "NUMBER", "type": "literal", "value": 50}, {"id": "f37", "kind": "NUMBER", "type": "literal", "value": 398400}], "type": "call"}, "operator": "GTE"}, {"id": "f45", "left": {"fn": "PERCENT_OF", "id": "f43", "args": [{"id": "f42", "kind": "NUMBER", "type": "literal", "value": 6}, {"id": "f41", "type": "field", "field": "TOTAL_YTD_FYP_UNIT_TRUST"}], "type": "call"}, "type": "compare", "right": {"id": "f44", "kind": "NUMBER", "type": "literal", "value": 0}, "operator": "GTE"}]}}]}, "schema_version": 1} as RuleDefinition,
};
const TIERS = [
  { priority: 1, name: 'TOT', fyp: 2390400, fyc: 796800, income: 1380600 },
  { priority: 2, name: 'COT', fyp: 1195200, fyc: 398400, income: 690300 },
  { priority: 3, name: 'MDRT', fyp: 398400, fyc: 132800, income: 230100 },
];

export function mdrt27Rules(): StoryRule[] {
  return [
    // AC1: Rules 1 and 2
    r('ELIGIBILITY', P('ROOKIE_AGENT_RULE'), P('ROOKIE_AGENT'), 'Rule 1: agents appointed 1 Oct to 31 Dec 2026 are rookies.',
      def('FLAG', { condition: G('ALL', [C('APPOINTMENT_DATE', 'BETWEEN', lit(['2026-10-01', '2026-12-31']))]) })),
    r('ELIGIBILITY', P('NON_ROOKIE_RULE'), P('NON_ROOKIE'), 'Rule 2: agents appointed before 1 Oct 2026.',
      def('FLAG', { condition: G('ALL', [C('APPOINTMENT_DATE', 'LT', lit('2026-10-01'))]) })),

    // AC2: Rule 3, FYP from the metric store's YTD figures
    ytdTotal('TOTAL_YTD_FYP_COMBINED', 'YTD_FYP_COMBINED', 'YTD FYP combined'),
    ytdTotal('TOTAL_FYP_YTD_GROUP_INSURANCE', 'FYP_YTD_GROUP_INSURANCE', 'FYP YTD group insurance'),
    ytdTotal('TOTAL_YTD_FYP_SP', 'YTD_FYP_SP', 'YTD FYP SP'),
    ytdTotal('TOTAL_YTD_FYP_UNIT_TRUST', 'YTD_FYP_UNIT_TRUST', 'YTD FYP unit trust'),
    MDRT_FYP_FROM_LIBRARY,

    // AC2: Rules 6 and 7, TPC from the metric store's parts
    r('DERIVATION', P('TPC_WITH_REPRICING_RULE'), P('DERIVED_TPC_WITH_REPRICING'), 'Rule 6: part A plus part B capped at 25% of part A, with repricing. An empty part B counts as 0.',
      def('CALC', { expression: tpc('PART_A_WITH_REPRICING', 'PART_B_WITH_REPRICING') })),
    r('DERIVATION', P('TPC_WITHOUT_REPRICING_RULE'), P('DERIVED_TPC_WITHOUT_REPRICING'), 'Rule 7: the same, using the parts without repricing.',
      def('CALC', { expression: tpc('PART_A_WITHOUT_REPRICING', 'PART_B_WITHOUT_REPRICING') })),

    // AC3: Rule 8 and the FYP milestones (Rules 9, 12 and 15)
    r('MILESTONE', P('MINIMUM_TPC_RULE'), P('MINIMUM_TPC'), 'Rule 8: rookies need TPC of 240,000 with repricing or 200,000 without; other agents 340,000 or 280,000.',
      def('FLAG', { condition: G('ANY', [
        G('ALL', [eq(P('ROOKIE_AGENT'), 'Y'), G('ANY', [gte(P('DERIVED_TPC_WITH_REPRICING'), 240000), gte(P('DERIVED_TPC_WITHOUT_REPRICING'), 200000)])]),
        G('ALL', [eq(P('NON_ROOKIE'), 'Y'), G('ANY', [gte(P('DERIVED_TPC_WITH_REPRICING'), 340000), gte(P('DERIVED_TPC_WITHOUT_REPRICING'), 280000)])]),
      ]) })),
    ...TIERS.slice().reverse().map((t, i) => r('MILESTONE', P(`${t.name}_FYP_RULE`), P(`${t.name}_FYP`), `Rule ${9 + 3 * i}: FYP of at least ${t.fyp.toLocaleString('en-NZ')}.`,
      def('FLAG', { condition: G('ALL', [gte('DERIVED_MDRT_FYP', t.fyp)]) }))),

    // AC4: Rule 18, the contest's Reward rule
    r('REWARD', P('HIGHEST_MILESTONE_RULE'), P('FINAL_MILESTONE'), 'Rule 18: the highest milestone reached, TOT, COT or MDRT, for agents who meet the minimum TPC; otherwise NOT QUALIFIED.',
      def('CALC', { expression: kase([
        [G('ALL', [C(P('MINIMUM_TPC'), 'NEQ', lit('Y'))]), tlit('NOT QUALIFIED')],
        ...TIERS.map(t => [G('ANY', [eq(P(`${t.name}_FYP`), 'Y'), eq(`${t.name}_FYC`, 'Y'), eq(`${t.name}_INCOME`, 'Y')]), tlit(t.name)] as [ReturnType<typeof G>, Expr]),
      ], tlit('NOT QUALIFIED')) })),
  ];
}

export function mdrt27Config(ref: (output: string) => Ref): ContestConfig {
  const rookie = newId(), nonRookie = newId(), both = [rookie, nonRookie];
  const card = (base: string, name: string, rule: string) => ({ id: newId(), base_metric: base, derived_name: name, rule: ref(rule), segment_ids: both });
  const milestones = TIERS.map(t => ({
    id: newId(), priority: t.priority, name: t.name,
    routes: ([['Derived FYP', t.fyp, P(`${t.name}_FYP`)], ['Derived FYC', t.fyc, `${t.name}_FYC`], ['Derived Total Income', t.income, `${t.name}_INCOME`]] as const)
      .map(([m, value, rule]) => ({ ...emptyRoute(), segment_ids: both, derived_names: [m], value, rule: ref(rule) })),
  }));
  return {
    segments: [
      { id: nonRookie, name: 'Non-Rookie Agent', levels: ['ALL'], as_on_date: '2026-12-31', agent_rule: ref(P('NON_ROOKIE')), participants: null },
      { id: rookie, name: 'Rookie Agent', levels: ['ALL'], as_on_date: '2026-12-31', agent_rule: ref(P('ROOKIE_AGENT')), participants: null },
    ],
    metrics: [
      card('PRODUCTION_FACT.FYP', 'Derived FYP', 'DERIVED_MDRT_FYP'),
      card('MDRT_FYC_FACT.FYC', 'Derived FYC', 'DERIVED_FYC'),
      card('INCOME_FACT.QUALIFYING_INCOME', 'Derived Total Income', 'DERIVED_INCOME'),
      card('METRIC_STORE.TPC_WITH_REPRICING', 'Derived TPC (With Repricing)', P('DERIVED_TPC_WITH_REPRICING')),
      card('METRIC_STORE.TPC_WITHOUT_REPRICING', 'Derived TPC (Without Repricing)', P('DERIVED_TPC_WITHOUT_REPRICING')),
    ],
    gates: [{ id: newId(), segment_ids: both, criteria_name: 'Minimum TPC', rule: ref(P('MINIMUM_TPC')) }],
    reward_definitions: [{ id: newId(), milestones }],
    reward: { ...emptyReward(), type: 'DIGITAL_RECOGNITION', object_value: 'MDRT Status Level', resolution: 'HIGHEST_TIER_WINS',
      cap_value: 1, cap_instance: 'PER_PARTICIPANT', recurrence: 'ONCE', rule: ref(P('FINAL_MILESTONE')) },
    total_rewards: 'HIGHEST',
    content: { logo: null, brochure: null, notes: 'Built from user story ARVIJ-221. Its own rules are named MDRT27_… in the rule library; FYC and income rules are shared with MDRT 2026.' },
  };
}

export const MDRT_SERIES_2027: StoryContest = {
  bulletin: MDRT27_BULLETIN,
  name: '2027 MDRT Series',
  story: STORY,
  dates: { start: '2026-01-01', end: '2026-12-31', visible_until: '2027-03-31' },
  catalogue: MDRT27_CATALOGUE,
  rules: mdrt27Rules,
  config: mdrt27Config,
};
export const loadMdrtSeries2027 = (db: Db) => loadStoryContest(db, MDRT_SERIES_2027);
