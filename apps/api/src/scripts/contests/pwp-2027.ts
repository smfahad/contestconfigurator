import { C, G, call, fld, kase, lit, nlit, tlit } from '@cc/rule-engine';
import { emptyReward, emptyRoute, newId, type ContestConfig } from '@cc/contest';
import type { Db } from '../../db.ts';
import { def, eq, gte, isIn, loadStoryContest, money, ruleMaker, type Ref, type StoryCatalogue, type StoryContest, type StoryRule } from './loader.ts';

/*
 * Prudential Wealth Planner (PWP) 2027, from user story ARVIJ-225 (signed off 20 Nov 2026).
 * Every rule is named and output as PWP_… so the rule library shows which contest it belongs to.
 * Like the MDRT example in seed.ts, this is data someone could build in the form, not fixed logic.
 *
 * Every rule is complete: its SQL runs on its own and gives each agent's answer, with no
 * placeholders for the contest to fill in (D-065). The four tier rules are the story's Rules 7 to 10.
 * The contest has one reward, whose rule (Rule 11) gives each agent's highest level.
 *
 * Read from the story, where it was unclear (see docs/decisions.md, D-063):
 *   - PWP_AGENT_ELIGIBILITY_RULE starts "WHEN ROOKIE_AGENT_FLAG = 'N'", but the IPR rule and the
 *     sign-off comments let rookies qualify, so rookies aren't excluded.
 *   - AGENT_TIER is the catalogue's AGENT_LEVEL (same codes); PRODUCTION_DATE is BUSINESS_DATE.
 *   - The contest period isn't given. Rookies are appointed up to 31 Dec 2026 and the recognition
 *     is for 2027, so the contest runs 1 Jan to 31 Dec 2026.
 */

export const PWP_BULLETIN = 'PWP_2027';
const STORY = 'PWP 2027 (ARVIJ-225)';

/** Catalogue the PWP rules read that the example catalogue didn't have */
export const PWP_CATALOGUE: StoryCatalogue = {
  tables: [{
    code: 'PERSISTENCY_FACT', label: 'Persistency', physical_name: 'gold.contest.persistency_fact', grain: 'One row per policy', role: 'FACT',
    description: 'Premium and contribution amounts for IPR. The metric store is the source of truth.',
    fields: [
      { name: 'AGENT_CODE', label: 'Agent code', type: 'STRING' },
      { name: 'PERSISTENCY_PREMIUM_CONTRIBUTION', label: 'Persistency premium / contribution', type: 'NUMBER', description: 'First-year IPR: premium or contribution collected' },
      { name: 'ANNUAL_MODAL_PREMIUM_CONTRIBUTION', label: 'Annual modal premium / contribution', type: 'NUMBER', description: 'First-year IPR: premium or contribution due' },
      { name: 'CURRENT_YEAR_PP_PC', label: 'Current year persistency premium / contribution', type: 'NUMBER', description: 'Current-year IPR: collected' },
      { name: 'CURRENT_YEAR_AMP_AMC', label: 'Current year annual modal premium / contribution', type: 'NUMBER', description: 'Current-year IPR: due' },
      { name: 'TAX_AMOUNT', label: 'Tax amount', type: 'NUMBER', description: 'Taken off both sides of the IPR' },
      { name: 'PSA_FLAG', label: 'PSA flag', type: 'ENUM', values: ['Y', 'N'] },
    ],
  }],
  fields: {
    AGENT_FACT: [
      { name: 'STATUS', label: 'Agent status', type: 'ENUM', values: ['ACTIVE', 'INACTIVE', 'TERMINATED'] },
      { name: 'BUSINESSUNITNAME', label: 'Business unit', type: 'ENUM', values: ['PAMB', 'PBTB'] },
    ],
    PRODUCTION_FACT: [
      { name: 'BUSINESS_TYPE', label: 'Business type', type: 'ENUM', values: ['NEW BUSINESS', 'RENEWAL'], description: 'Group business counts only new business' },
    ],
  },
  /** Values the PWP rules pick that existing columns didn't list */
  values: {
    'PRODUCTION_FACT.PRODUCT_NAME': ['PruBSN Anugerah MedicAllocator'],
    'PRODUCTION_FACT.PRODUCT_TYPE': ['Conventional Life', 'Family Takaful', 'Group Business'],
    'PRODUCTION_FACT.PREMIUM_TYPE': ['Single Premium'],
  },
  baseMetrics: [
    ['PERSISTENCY_FACT.PERSISTENCY_PREMIUM_CONTRIBUTION', 'IPR (Persistency)', { parent: 'PERSISTENCY_FACT', attribute: 'PERSISTENCY_PREMIUM_CONTRIBUTION' }],
  ],
};

const r = ruleMaker(STORY);
const api = () => fld('API');
const tenPct = () => call('MULTIPLY', [api(), nlit(0.1)]);
const minus = (a: string, b: string) => call('SUBTRACT', [fld(a), fld(b)]);
const notPsa = () => G('ALL', [C('PSA_FLAG', 'NEQ', lit('Y'))]);
const ipr = (top: string, bottom: string) => call('MULTIPLY', [call('DIVIDE', [fld(top), fld(bottom)]), nlit(100)]);

export const PWP_TIERS = [
  { priority: 1, name: 'Premier Wealth Planner', tpc: 500000, rule: 'PWP_PREMIER_WEALTH_PLANNER_RULE', flag: 'PWP_PREMIER_WP_QUALIFIED_FLAG' },
  { priority: 2, name: 'Senior Wealth Planner', tpc: 375000, rule: 'PWP_SENIOR_WEALTH_PLANNER_RULE', flag: 'PWP_SENIOR_WP_QUALIFIED_FLAG' },
  { priority: 3, name: 'Executive Wealth Planner', tpc: 250000, rule: 'PWP_EXECUTIVE_WEALTH_PLANNER_RULE', flag: 'PWP_EXECUTIVE_WP_QUALIFIED_FLAG' },
  { priority: 4, name: 'Prudential Wealth Planner', tpc: 125000, rule: 'PWP_PRUDENTIAL_WEALTH_PLANNER_RULE', flag: 'PWP_QUALIFIED_FLAG' },
];
/** Per-tier reward rules from the first load (D-063), not needed with one reward (D-065). Archived. */
export const PWP_RETIRED = ['PWP_PREMIER_WP_REWARD', 'PWP_SENIOR_WP_REWARD', 'PWP_EXECUTIVE_WP_REWARD', 'PWP_PRUDENTIAL_WP_REWARD'];

/** In dependency order, so each can be published after the ones it reads */
export function pwpRules(): StoryRule[] {
  return [
    // AC1: eligibility
    r('ELIGIBILITY', 'PWP_ROOKIE_AGENT_RULE', 'PWP_ROOKIE_AGENT_FLAG', 'Rule 2: agents appointed from 1 Oct 2025 to 31 Dec 2026 are rookies.',
      def('FLAG', { condition: G('ALL', [C('APPOINTMENT_DATE', 'BETWEEN', lit(['2025-10-01', '2026-12-31']))]) })),
    r('ELIGIBILITY', 'PWP_AGENT_ELIGIBILITY_RULE', 'PWP_ELIGIBLE_FLAG', 'Rule 1: active Agent, UM1 and UM2 agents in PAMB or PBTB.',
      def('FLAG', { condition: G('ALL', [isIn('AGENT_LEVEL', ['AGENT', 'UM1', 'UM2']), eq('STATUS', 'ACTIVE'), isIn('BUSINESSUNITNAME', ['PAMB', 'PBTB'])]) })),

    // AC2: TPC = PART_A + LEAST(PART_B, PART_A × 0.25), over the contest period
    r('GENERAL', 'PWP_TPC_PART_A_RULE', 'PWP_TPC_PART_A', 'Rule 3, part A: API of the allocator products and of conventional life and family takaful business.',
      def('AGGREGATE', { source: 'PRODUCTION_FACT', aggregate: { fn: 'SUM', filter: G('ALL', [C('BUSINESS_DATE', 'IN_CONTEST_PERIOD', null)]), expr: kase([
        [G('ALL', [isIn('PRODUCT_NAME', ['PRUallocator', 'PruBSN Anugerah MedicAllocator', 'PruBSN Aspirasi', 'PruBSN WarisanGold Allocator'])]), api()],
        [G('ALL', [isIn('PRODUCT_TYPE', ['Conventional Life', 'Family Takaful'])]), api()],
      ], nlit(0)) } })),
    r('GENERAL', 'PWP_TPC_PART_B_RULE', 'PWP_TPC_PART_B', 'Rule 3, part B: 10% of single premium and PSA API, plus new group business API.',
      def('AGGREGATE', { source: 'PRODUCTION_FACT', aggregate: { fn: 'SUM', filter: G('ALL', [C('BUSINESS_DATE', 'IN_CONTEST_PERIOD', null)]), expr: kase([
        [G('ALL', [eq('PREMIUM_TYPE', 'Single Premium')]), tenPct()],
        [G('ALL', [eq('PSA_FLAG', 'Y')]), tenPct()],
        [G('ALL', [eq('PRODUCT_TYPE', 'Group Business'), eq('BUSINESS_TYPE', 'NEW BUSINESS')]), api()],
      ], nlit(0)) } })),
    r('DERIVATION', 'PWP_ELIGIBLE_TPC_RULE', 'PWP_ELIGIBLE_TPC', 'Rule 3: part A plus part B, with part B capped at 25% of part A.',
      def('CALC', { expression: call('ADD', [fld('PWP_TPC_PART_A'), call('LEAST', [fld('PWP_TPC_PART_B'), call('MULTIPLY', [fld('PWP_TPC_PART_A'), nlit(0.25)])])]) })),

    // AC2: IPR = SUM(collected − tax) ÷ SUM(due − tax) × 100, leaving out PSA business; empty when nothing is due
    r('GENERAL', 'PWP_FIRST_YEAR_IPR_COLLECTED_RULE', 'PWP_FY_IPR_COLLECTED', 'Rule 4, top: persistency premium less tax, without PSA business.',
      def('AGGREGATE', { source: 'PERSISTENCY_FACT', aggregate: { fn: 'SUM', filter: notPsa(), expr: minus('PERSISTENCY_PREMIUM_CONTRIBUTION', 'TAX_AMOUNT') } })),
    r('GENERAL', 'PWP_FIRST_YEAR_IPR_DUE_RULE', 'PWP_FY_IPR_DUE', 'Rule 4, bottom: annual modal premium less tax, without PSA business.',
      def('AGGREGATE', { source: 'PERSISTENCY_FACT', aggregate: { fn: 'SUM', filter: notPsa(), expr: minus('ANNUAL_MODAL_PREMIUM_CONTRIBUTION', 'TAX_AMOUNT') } })),
    r('GENERAL', 'PWP_CURRENT_YEAR_IPR_COLLECTED_RULE', 'PWP_CY_IPR_COLLECTED', 'Rule 5, top: current year persistency premium less tax, without PSA business.',
      def('AGGREGATE', { source: 'PERSISTENCY_FACT', aggregate: { fn: 'SUM', filter: notPsa(), expr: minus('CURRENT_YEAR_PP_PC', 'TAX_AMOUNT') } })),
    r('GENERAL', 'PWP_CURRENT_YEAR_IPR_DUE_RULE', 'PWP_CY_IPR_DUE', 'Rule 5, bottom: current year annual modal premium less tax, without PSA business.',
      def('AGGREGATE', { source: 'PERSISTENCY_FACT', aggregate: { fn: 'SUM', filter: notPsa(), expr: minus('CURRENT_YEAR_AMP_AMC', 'TAX_AMOUNT') } })),
    r('DERIVATION', 'PWP_FIRST_YEAR_IPR_RULE', 'PWP_FIRST_YEAR_IPR', 'Rule 4: first-year IPR as a percentage. Empty when nothing is due.',
      def('CALC', { expression: ipr('PWP_FY_IPR_COLLECTED', 'PWP_FY_IPR_DUE') })),
    r('DERIVATION', 'PWP_CURRENT_YEAR_IPR_RULE', 'PWP_CURRENT_YEAR_IPR', 'Rule 5: current-year IPR as a percentage. Empty when nothing is due.',
      def('CALC', { expression: ipr('PWP_CY_IPR_COLLECTED', 'PWP_CY_IPR_DUE') })),

    // Rule 6, as signed off on 20 Nov 2026: first-year IPR ≥ 85 for everyone, or current-year IPR ≥ 90
    // for rookies and agents appointed 1 Jan to 30 Sep 2025. Same results as the story's nested CASE.
    r('MILESTONE', 'PWP_IPR_QUALIFICATION_RULE', 'PWP_IPR_QUALIFIED_FLAG', 'Rule 6: first-year IPR of at least 85%, or, for rookies and agents appointed 1 Jan to 30 Sep 2025, current-year IPR of at least 90%.',
      def('FLAG', { condition: G('ANY', [
        gte('PWP_FIRST_YEAR_IPR', 85),
        G('ALL', [
          G('ANY', [eq('PWP_ROOKIE_AGENT_FLAG', 'Y'), C('APPOINTMENT_DATE', 'BETWEEN', lit(['2025-01-01', '2025-09-30']))]),
          gte('PWP_CURRENT_YEAR_IPR', 90),
        ]),
      ]) })),

    // AC3: Rules 7 to 10, one per tier, complete with the story's thresholds
    ...PWP_TIERS.slice().reverse().map((t, i) => r('MILESTONE', t.rule, t.flag,
      `Rule ${7 + i}: ${t.name} needs eligibility, TPC of at least ${money(t.tpc)} and the IPR qualification.`,
      def('FLAG', { condition: G('ALL', [eq('PWP_ELIGIBLE_FLAG', 'Y'), gte('PWP_ELIGIBLE_TPC', t.tpc), eq('PWP_IPR_QUALIFIED_FLAG', 'Y')]) }))),

    // AC4: Rule 11, the contest's Reward Rule: the highest level reached
    r('REWARD', 'PWP_HIGHEST_RECOGNITION_RULE', 'PWP_WEALTH_PLANNER_QUALIFICATION_LEVEL', 'Rule 11: the highest level reached, from Premier down to Prudential Wealth Planner, otherwise NOT QUALIFIED.',
      def('CALC', { expression: kase(PWP_TIERS.map(t => [G('ALL', [eq(t.flag, 'Y')]), tlit(t.name.toUpperCase())]), tlit('NOT QUALIFIED')) })),
  ];
}

/** The contest, built the way docs/screens.md describes */
export function pwpConfig(ref: (output: string) => Ref): ContestConfig {
  const seg = newId();
  const tpc = 'Derived PWP TPC';
  // Each tier's route uses its own complete rule; the value is the target shown to agents
  const milestones = PWP_TIERS.map(t => ({
    id: newId(), priority: t.priority, name: t.name,
    routes: [{ ...emptyRoute(), segment_ids: [seg], derived_names: [tpc], value: t.tpc, rule: ref(t.flag) }],
  }));
  return {
    segments: [{ id: seg, name: 'PWP Eligible Agent', levels: ['AGENT', 'UM1', 'UM2'], as_on_date: '2026-12-31', agent_rule: ref('PWP_ELIGIBLE_FLAG'), participants: null }],
    metrics: [
      { id: newId(), base_metric: 'METRIC_STORE.TPC_WITH_REPRICING', derived_name: tpc, rule: ref('PWP_ELIGIBLE_TPC'), segment_ids: [seg] },
      { id: newId(), base_metric: 'PERSISTENCY_FACT.PERSISTENCY_PREMIUM_CONTRIBUTION', derived_name: 'Derived First Year IPR', rule: ref('PWP_FIRST_YEAR_IPR'), segment_ids: [seg] },
      { id: newId(), base_metric: 'PERSISTENCY_FACT.PERSISTENCY_PREMIUM_CONTRIBUTION', derived_name: 'Derived Current Year IPR', rule: ref('PWP_CURRENT_YEAR_IPR'), segment_ids: [seg] },
    ],
    gates: [{ id: newId(), segment_ids: [seg], criteria_name: 'IPR Qualification', rule: ref('PWP_IPR_QUALIFIED_FLAG') }],
    reward_definitions: [{ id: newId(), milestones }],
    // One reward: its rule gives each agent's highest level (D-065)
    reward: { ...emptyReward(), type: 'DIGITAL_RECOGNITION', object_value: 'Wealth Planner Recognition', resolution: 'HIGHEST_TIER_WINS',
      cap_value: 1, cap_instance: 'PER_PARTICIPANT', recurrence: 'ONCE', rule: ref('PWP_WEALTH_PLANNER_QUALIFICATION_LEVEL') },
    total_rewards: 'HIGHEST',
    content: { logo: null, brochure: null, notes: 'Built from user story ARVIJ-225. Its rules are named PWP_… in the rule library.' },
  };
}

export const PWP: StoryContest = {
  bulletin: PWP_BULLETIN,
  name: 'Prudential Wealth Planner (PWP) 2027',
  story: STORY,
  dates: { start: '2026-01-01', end: '2026-12-31', visible_until: '2027-03-31' },
  catalogue: PWP_CATALOGUE,
  rules: pwpRules,
  retired: PWP_RETIRED,
  config: pwpConfig,
};
export const loadPwp = (db: Db) => loadStoryContest(db, PWP);
