import { C, G, call, fld, kase, lit, nlit, tlit } from './model.ts';
import type { Catalogue, EnumValue, Purpose, RuleDefinition, RuleHeader } from './types.ts';

/*
 * Example data from docs/reference/Contest Column.xlsx. These are rules someone built
 * in the form, not fixed logic: the seed loads them so there is something to edit.
 */

const same = (arr: string[]): EnumValue[] => arr.map(v => ({ value: v, label: v }));
const YN: EnumValue[] = [{ value: 'Y', label: 'Yes' }, { value: 'N', label: 'No' }];

export function sampleCatalogue(): Catalogue {
  return { tables: [
    { code: 'AGENT_FACT', label: 'Agent facts', physical_name: 'gold.contest.agent_fact', grain: 'One row per agent', role: 'AGENT', fields: [
      { name: 'AGENT_CODE', label: 'Agent code', type: 'STRING', description: 'Join key for every table' },
      { name: 'AGENT_NAME', label: 'Agent name', type: 'STRING' },
      { name: 'APPOINTMENT_DATE', label: 'Appointment date', type: 'DATE', description: 'Date the agent was contracted' },
      { name: 'AGENT_LEVEL', label: 'Agent level', type: 'ENUM', values: [{ value: 'UM1', label: 'UM1' }, { value: 'UM2', label: 'UM2' }, { value: 'AM', label: 'AM' }, { value: 'SAM', label: 'SAM' }, { value: 'AGENT', label: 'Agent' }, { value: 'GM', label: 'GM' }], description: 'Codes from the Agent level list. Segments filter on it.' },
    ] },
    { code: 'METRIC_STORE', label: 'Metric store', physical_name: 'gold.metric_store.agent_tpc', grain: 'One row per agent', role: 'AGENT', fields: [
      { name: 'PART_A_WITH_REPRICING', label: 'TPC part A (with repricing)', type: 'NUMBER', description: 'From the metric store' },
      { name: 'PART_B_WITH_REPRICING', label: 'TPC part B (with repricing)', type: 'NUMBER', description: 'From the metric store' },
      { name: 'PART_A_WITHOUT_REPRICING', label: 'TPC part A (without repricing)', type: 'NUMBER', description: 'From the metric store' },
      { name: 'PART_B_WITHOUT_REPRICING', label: 'TPC part B (without repricing)', type: 'NUMBER', description: 'From the metric store' },
    ] },
    { code: 'PRODUCTION_FACT', label: 'Production', physical_name: 'gold.contest.production_fact', grain: 'One row per policy event', role: 'FACT', fields: [
      { name: 'AGENT_CODE', label: 'Agent code', type: 'STRING' },
      { name: 'BUSINESS_DATE', label: 'Business date', type: 'DATE' },
      { name: 'EVENTTYPEID', label: 'Event type', type: 'ENUM', values: same(['NEW_BUSINESS', 'TOP_UP', 'REVERSAL']) },
      { name: 'PRODUCT_NAME', label: 'Product name', type: 'ENUM', values: same(['PRUallocator', 'MedicAllocator', 'PruBSN Aspirasi', 'PruBSN WarisanGold Allocator']) },
      { name: 'PRODUCT_TYPE', label: 'Product type', type: 'ENUM', values: same(['Individual Life', 'Individual Life PSA', 'Group Life', 'Unit Trust']) },
      { name: 'PREMIUM_TYPE', label: 'Premium type', type: 'ENUM', values: same(['Regular', 'Single']) },
      { name: 'FYP', label: 'FYP', type: 'NUMBER', description: 'First-year premium' },
      { name: 'API', label: 'API', type: 'NUMBER', description: 'Annualised premium income' },
      { name: 'PSA_FLAG', label: 'PSA flag', type: 'ENUM', values: YN },
      { name: 'REPRICING_FLAG', label: 'Repricing flag', type: 'ENUM', values: YN },
    ] },
    { code: 'MDRT_FYC_FACT', label: 'MDRT FYC', physical_name: 'gold.contest.mdrt_fyc_fact', grain: 'One row per commission line', role: 'FACT', fields: [
      { name: 'AGENT_CODE', label: 'Agent code', type: 'STRING' },
      { name: 'BUSINESS_DATE', label: 'Business date', type: 'DATE' },
      { name: 'FYC', label: 'FYC', type: 'NUMBER', description: 'First-year commission' },
    ] },
    { code: 'INCOME_FACT', label: 'Income', physical_name: 'gold.contest.income_fact', grain: 'One row per income line', role: 'FACT', fields: [
      { name: 'AGENT_CODE', label: 'Agent code', type: 'STRING' },
      { name: 'BUSINESS_DATE', label: 'Business date', type: 'DATE' },
      { name: 'QUALIFYING_INCOME', label: 'Qualifying income', type: 'NUMBER' },
    ] },
  ] };
}

type Sample = { header: RuleHeader; definition: RuleDefinition; purpose: Purpose };
const def = (kind: RuleDefinition['kind'], parts: Partial<RuleDefinition>): RuleDefinition => ({
  schema_version: 1, kind, source: null, condition: null, aggregate: null, expression: null, ...parts,
});
const rule = (purpose: Purpose, name: string, output_column: string, description: string, definition: RuleDefinition): Sample =>
  ({ header: { name, output_column, description }, definition, purpose });
const eq = (f: string, v: string) => C(f, 'EQ', lit(v));
const gte = (f: string, v: number) => C(f, 'GTE', lit(v));
const thr = (name: string, output: string, metric: string, value: number) =>
  rule('MILESTONE', name, output, `${output} is Y when ${metric} is at least ${value.toLocaleString('en-NZ')}.`, def('FLAG', { condition: G('ALL', [gte(metric, value)]) }));

/** In dependency order, so each can be published after the ones it reads */
export function sampleRules(): Sample[] {
  const fyp = () => fld('FYP');
  const period = () => G('ALL', [C('BUSINESS_DATE', 'IN_CONTEST_PERIOD', null)]);
  const tpc = (a: string, b: string) => call('ADD', [fld(a), call('LEAST', [fld(b), call('MULTIPLY', [fld(a), nlit(0.25)])])]);
  return [
    rule('ELIGIBILITY', 'ROOKIE_AGENT_RULE', 'ROOKIE_AGENT', 'Agents appointed from 1 Oct 2025 to 31 Dec 2026 are rookies.',
      def('FLAG', { condition: G('ALL', [C('APPOINTMENT_DATE', 'BETWEEN', lit(['2025-10-01', '2026-12-31']))]) })),
    rule('ELIGIBILITY', 'NON_ROOKIE_RULE', 'NON_ROOKIE', 'Example only: agents appointed before the rookie window.',
      def('FLAG', { condition: G('ALL', [C('APPOINTMENT_DATE', 'LT', lit('2025-10-01'))]) })),
    rule('DERIVATION', 'DERIVED_FYP_RULE', 'DERIVED_FYP', 'Weighted first-year premium. Reversals count as 0; single-premium, group and unit trust business is weighted down.',
      def('AGGREGATE', { source: 'PRODUCTION_FACT', aggregate: { fn: 'SUM', filter: null, expr: kase([
        [G('ALL', [eq('EVENTTYPEID', 'REVERSAL')]), nlit(0)],
        [G('ALL', [C('PRODUCT_NAME', 'IN', lit(['PRUallocator', 'MedicAllocator', 'PruBSN Aspirasi', 'PruBSN WarisanGold Allocator']))]), fyp()],
        [G('ALL', [eq('PRODUCT_TYPE', 'Individual Life'), eq('PREMIUM_TYPE', 'Regular')]), fyp()],
        [G('ALL', [eq('PRODUCT_TYPE', 'Individual Life PSA'), eq('PREMIUM_TYPE', 'Regular')]), fyp()],
        [G('ALL', [eq('PRODUCT_TYPE', 'Individual Life'), eq('PREMIUM_TYPE', 'Single')]), call('MULTIPLY', [fyp(), nlit(0.06)])],
        [G('ALL', [eq('PRODUCT_TYPE', 'Individual Life PSA'), eq('PREMIUM_TYPE', 'Single')]), call('MULTIPLY', [fyp(), nlit(0.06)])],
        [G('ALL', [eq('PRODUCT_TYPE', 'Group Life')]), call('MULTIPLY', [fyp(), nlit(0.1)])],
        [G('ALL', [eq('PRODUCT_TYPE', 'Unit Trust')]), call('MULTIPLY', [fyp(), nlit(0.06)])],
      ], nlit(0)) } })),
    rule('DERIVATION', 'DERIVED_FYC_RULE', 'DERIVED_FYC', 'First-year commission earned during the contest period.',
      def('AGGREGATE', { source: 'MDRT_FYC_FACT', aggregate: { fn: 'SUM', expr: fld('FYC'), filter: period() } })),
    rule('DERIVATION', 'DERIVED_INCOME_RULE', 'DERIVED_INCOME', 'Qualifying income earned during the contest period.',
      def('AGGREGATE', { source: 'INCOME_FACT', aggregate: { fn: 'SUM', expr: fld('QUALIFYING_INCOME'), filter: period() } })),
    rule('DERIVATION', 'TPC_WITH_REPRICING_RULE', 'DERIVED_TPC_WITH_REPRICING', 'Part A plus part B, with part B capped at 25% of part A.',
      def('CALC', { expression: tpc('PART_A_WITH_REPRICING', 'PART_B_WITH_REPRICING') })),
    rule('DERIVATION', 'TPC_WITHOUT_REPRICING_RULE', 'DERIVED_TPC_WITHOUT_REPRICING', 'Same as TPC with repricing, using the parts without repricing.',
      def('CALC', { expression: tpc('PART_A_WITHOUT_REPRICING', 'PART_B_WITHOUT_REPRICING') })),
    rule('MILESTONE', 'MINIMUM_TPC_RULE', 'MINIMUM_TPC', 'Rookies need TPC of 240,000 with repricing or 200,000 without. Other agents need 340,000 or 280,000.',
      def('FLAG', { condition: G('ANY', [
        G('ALL', [eq('ROOKIE_AGENT', 'Y'), G('ANY', [gte('DERIVED_TPC_WITH_REPRICING', 240000), gte('DERIVED_TPC_WITHOUT_REPRICING', 200000)])]),
        G('ALL', [eq('NON_ROOKIE', 'Y'), G('ANY', [gte('DERIVED_TPC_WITH_REPRICING', 340000), gte('DERIVED_TPC_WITHOUT_REPRICING', 280000)])]),
      ]) })),
    thr('MDRT_FYP_RULE', 'MDRT_FYP', 'DERIVED_FYP', 398400),
    thr('MDRT_FYC_RULE', 'MDRT_FYC', 'DERIVED_FYC', 132800),
    thr('MDRT_INCOME_RULE', 'MDRT_INCOME', 'DERIVED_INCOME', 230100),
    thr('COT_FYP_RULE', 'COT_FYP', 'DERIVED_FYP', 1195200),
    thr('COT_FYC_RULE', 'COT_FYC', 'DERIVED_FYC', 398400),
    thr('COT_INCOME_RULE', 'COT_INCOME', 'DERIVED_INCOME', 690300),
    thr('TOT_FYP_RULE', 'TOT_FYP', 'DERIVED_FYP', 2390400),
    thr('TOT_FYC_RULE', 'TOT_FYC', 'DERIVED_FYC', 796800),
    thr('TOT_INCOME_RULE', 'TOT_INCOME', 'DERIVED_INCOME', 1380600),
    // The contest's Reward Rule (story ARVIJ-221 Rule 18, D-065): gives the agent's reward as text
    rule('REWARD', 'MDRT_HIGHEST_MILESTONE_RULE', 'FINAL_MILESTONE', 'Highest milestone reached, in the order TOT, COT, MDRT, then NOT QUALIFIED.',
      def('CALC', { expression: kase([
        [G('ANY', ['TOT_FYP', 'TOT_FYC', 'TOT_INCOME'].map(f => eq(f, 'Y'))), tlit('TOT')],
        [G('ANY', ['COT_FYP', 'COT_FYC', 'COT_INCOME'].map(f => eq(f, 'Y'))), tlit('COT')],
        [G('ANY', ['MDRT_FYP', 'MDRT_FYC', 'MDRT_INCOME'].map(f => eq(f, 'Y'))), tlit('MDRT')],
      ], tlit('NOT QUALIFIED')) })),

    // Templates the contest fills in (D-029, D-034) and a reward condition (D-037)
    rule('DERIVATION', 'Production Rule', 'PRODUCTION', 'Weighted production for any base metric: reversals count as 0, single premium, group and unit trust business is weighted down. Counts rows in the contest period.',
      def('AGGREGATE', { source: 'PRODUCTION_FACT', aggregate: { fn: 'SUM', filter: period(), expr: kase([
        [G('ALL', [eq('EVENTTYPEID', 'REVERSAL')]), nlit(0)],
        [G('ALL', [C('PREMIUM_TYPE', 'EQ', lit('Single'))]), call('MULTIPLY', [fld('$BASE_METRIC'), nlit(0.06)])],
        [G('ANY', [eq('PRODUCT_TYPE', 'Group Life')]), call('MULTIPLY', [fld('$BASE_METRIC'), nlit(0.1)])],
        [G('ANY', [eq('PRODUCT_TYPE', 'Unit Trust')]), call('MULTIPLY', [fld('$BASE_METRIC'), nlit(0.06)])],
      ], fld('$BASE_METRIC')) } })),
    rule('MILESTONE', 'Milestone Threshold Rule', 'MILESTONE_REACHED', 'Y when the route\'s derived metric reaches its milestone value.',
      def('FLAG', { condition: G('ALL', [C('$DERIVED_METRIC', 'GTE', { type: 'field', field: '$MILESTONE_VALUE' })]) })),
    rule('REWARD', 'Highest MDRT Milestone', 'HIGHEST_MDRT_MILESTONE', 'Y when MDRT is the highest milestone the agent reached.',
      def('FLAG', { condition: G('ALL', [eq('FINAL_MILESTONE', 'MDRT')]) })),
  ];
}
