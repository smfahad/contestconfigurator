import { C, G, call, compileRule, fld, lit, sampleCatalogue, type PublishedRule, type RuleDefinition } from '@cc/rule-engine';
import type { PipelineDoc, PipelineRule } from '../src/index.ts';

/*
 * A test contest: three segments with different As On Dates and a participant list, two
 * overlapping cards for one derived metric, a qualification that reads a nested rule, two
 * milestones with three routes whose complete rules have their thresholds built in (D-066),
 * and a reward rule that reads a nested rule. Its generated script was run on test data with sqlframe on DuckDB on
 * 18 Nov 2026 and matched hand-worked results for all 5 agents and 15 columns.
 */
export function testContest() {
  const catalogue = sampleCatalogue();
  const published: PublishedRule[] = [];
  const rules: Record<string, PipelineRule> = {};
  const def = (kind: RuleDefinition['kind'], p: Partial<RuleDefinition>): RuleDefinition =>
    ({ schema_version: 1, kind, source: null, condition: null, aggregate: null, expression: null, ...p });
  let no = 200;
  function publish(output: string, purpose: any, d: RuleDefinition) {
    const rule_id = `rule-${output.toLowerCase()}`, rule_no = ++no;
    const c = compileRule({ rule_no, name: `${output}_RULE`, output_column: output, description: '' }, d, { catalogue, rules: published, ruleId: rule_id, purpose });
    if (c.issues.length) throw new Error(`${output}: ${c.issues.map(i => i.msg).join('; ')}`);
    published.push({ rule_id, rule_no, version: 1, name: `${output}_RULE`, output_column: output, kind: d.kind, purpose,
      output_type: c.output_type, output_values: c.output_values, depends_on: c.depends_on.map(x => x.rule_id) });
    const id = `v-${output.toLowerCase()}`;
    rules[id] = { id, rule_id, rule_no, name: `${output}_RULE`, version: 1, output_column: output, kind: d.kind, purpose,
      definition: c.definition, readable_text: c.readable_text, compiled_sql: c.compiled_sql, compiled_pyspark: c.compiled_pyspark, depends_on: c.depends_on };
    return { rule_id, rule_version_id: id };
  }
  const all = (...c: any[]) => G('ALL', c);
  const period = () => all(C('BUSINESS_DATE', 'IN_CONTEST_PERIOD', null));
  const num = (value: number) => ({ id: `n${value}`, type: 'literal', kind: 'NUMBER', value }) as any;

  const tenured = publish('T_TENURED', 'ELIGIBILITY', def('FLAG', { condition: all(
    C('APPOINTMENT_DATE', 'LTE', { type: 'relative_date', amount: 12, unit: 'months', dir: 'before', anchor: 'segment.as_on_date' })) }));
  publish('T_SENIOR_LEVEL', 'GENERAL', def('FLAG', { condition: all(C('AGENT_LEVEL', 'IN', lit(['AM', 'SAM', 'UM2']))) }));
  const reward = publish('T_REWARD_OK', 'REWARD', def('FLAG', { condition: all(C('T_SENIOR_LEVEL', 'EQ', lit('Y'))) }));
  const sumFyp = publish('T_SUM_FYP', 'DERIVATION', def('AGGREGATE', { source: 'PRODUCTION_FACT', aggregate: { fn: 'SUM', expr: fld('FYP'), filter: period() } }));
  const sumApi = publish('T_SUM_API', 'DERIVATION', def('AGGREGATE', { source: 'PRODUCTION_FACT', aggregate: { fn: 'SUM', expr: fld('API'), filter: period() } }));
  const fyc = publish('T_FYC', 'DERIVATION', def('AGGREGATE', { source: 'MDRT_FYC_FACT', aggregate: { fn: 'SUM', expr: fld('FYC'), filter: period() } }));
  publish('T_TPC', 'GENERAL', def('CALC', { expression: call('ADD', [fld('PART_A_WITH_REPRICING'), call('LEAST', [fld('PART_B_WITH_REPRICING'), call('MULTIPLY', [fld('PART_A_WITH_REPRICING'), { id: 'n', type: 'literal', kind: 'NUMBER', value: 0.25 } as any])])]) }));
  const gate = publish('T_GATE_TPC', 'MILESTONE', def('FLAG', { condition: all(C('T_TPC', 'GTE', lit(1000))) }));
  publish('T_FYP_FYC', 'GENERAL', def('CALC', { expression: call('ADD', [call('COALESCE', [fld('T_SUM_FYP'), num(0)]), call('COALESCE', [fld('T_FYC'), num(0)])]) }));
  const tot = publish('T_TOT', 'MILESTONE', def('FLAG', { condition: all(C('T_FYP_FYC', 'GTE', lit(300000))) }));
  const mdrtFyp = publish('T_MDRT_FYP', 'MILESTONE', def('FLAG', { condition: all(C('T_SUM_FYP', 'GTE', lit(100000))) }));
  const mdrtFyc = publish('T_MDRT_FYC', 'MILESTONE', def('FLAG', { condition: all(C('T_FYC', 'GTE', lit(20000))) }));

  const S1 = 's-seniors', S2 = 's-leaders', S3 = 's-everyone';
  const doc: PipelineDoc = {
    contest: { business: 'PAMB', scope: 'COMMON', bulletin_number: 'TEST-1', name: 'Harness contest', start_date: '2026-01-01', end_date: '2026-06-30', submission_start_date: '2026-01-01', submission_end_date: '2026-06-30' },
    segments: [
      { id: S1, name: 'Seniors', levels: ['ALL'], as_on_date: '2026-06-30', agent_rule: tenured, participants: null, agent_ids: null },
      { id: S2, name: 'Leaders', levels: ['AM', 'SAM'], as_on_date: '2025-12-31', agent_rule: tenured, participants: { id: 'f1', name: 'leaders.csv' }, agent_ids: ['B2', 'B3'] },
      { id: S3, name: 'Everyone', levels: ['ALL'], as_on_date: null, agent_rule: null, participants: null, agent_ids: null },
    ],
    metrics: [
      { id: 'm1', base_metric: 'PRODUCTION_FACT.FYP', derived_name: 'FYP', derived_column: 'FYP', rule: sumFyp, segment_ids: [S1], base: { code: 'PRODUCTION_FACT.FYP', label: 'FYP', parent: 'PRODUCTION_FACT', attribute: 'FYP' } },
      { id: 'm2', base_metric: 'PRODUCTION_FACT.API', derived_name: 'FYP', derived_column: 'FYP', rule: sumApi, segment_ids: [S2], base: { code: 'PRODUCTION_FACT.API', label: 'API', parent: 'PRODUCTION_FACT', attribute: 'API' } },
      { id: 'm3', base_metric: 'MDRT_FYC_FACT.FYC', derived_name: 'FYC', derived_column: 'FYC', rule: fyc, segment_ids: [S3], base: { code: 'MDRT_FYC_FACT.FYC', label: 'FYC', parent: 'MDRT_FYC_FACT', attribute: 'FYC' } },
    ],
    gates: [{ id: 'g1', segment_ids: [S2], criteria_name: 'Min TPC', rule: gate }],
    reward_definitions: [{ id: 'rd1', milestones: [
      { id: 'tot', priority: 1, name: 'TOT', routes: [{ id: 'r1', segment_ids: [S1, S2], derived_names: ['FYP', 'FYC'], derived_columns: ['FYP', 'FYC'], value: 300000, rule: tot, label: 'TOT FYP + FYC Route' }] },
      { id: 'mdrt', priority: 2, name: 'MDRT', routes: [
        { id: 'r2', segment_ids: [S1], derived_names: ['FYP'], derived_columns: ['FYP'], value: 100000, rule: mdrtFyp, label: 'MDRT FYP Route' },
        { id: 'r3', segment_ids: [S3], derived_names: ['FYC'], derived_columns: ['FYC'], value: 20000, rule: mdrtFyc, label: 'MDRT FYC Route' }] },
    ] }],
    reward: { id: 'w2', type: 'DIGITAL_RECOGNITION', object_value: 'MDRT badge', resolution: 'HIGHEST_REWARD_WINS', cap_value: 1, cap_instance: 'PER_CONTEST', recurrence: null, rule: reward },
    total_rewards: 'HIGHEST',
    rules,
  };
  return { catalogue, doc };
}
