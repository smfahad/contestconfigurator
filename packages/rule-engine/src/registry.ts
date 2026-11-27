import type { AggFn, Anchor, CatalogueType, Purpose, RuleKind, Unit, ValueType } from './types.ts';

/* Operators offered for each column type, in menu order */
export const OPS: Record<CatalogueType, [string, string][]> = {
  STRING: [['EQ', 'is'], ['NEQ', 'is not'], ['CONTAINS', 'contains'], ['STARTS_WITH', 'starts with'], ['ENDS_WITH', 'ends with'], ['IS_NULL', 'is empty'], ['IS_NOT_NULL', 'is not empty']],
  ENUM: [['EQ', 'is'], ['NEQ', 'is not'], ['IN', 'is any of'], ['NOT_IN', 'is none of'], ['IS_NULL', 'is empty'], ['IS_NOT_NULL', 'is not empty']],
  NUMBER: [['GTE', 'is at least'], ['GT', 'is more than'], ['LTE', 'is at most'], ['LT', 'is less than'], ['EQ', 'equals'], ['NEQ', 'does not equal'], ['BETWEEN', 'is between'], ['IS_NULL', 'is empty'], ['IS_NOT_NULL', 'is not empty']],
  DATE: [['IN_CONTEST_PERIOD', 'is within the contest period'], ['IN_SUBMISSION_PERIOD', 'is within the submission period'], ['BETWEEN', 'is between'], ['GTE', 'is on or after'], ['GT', 'is after'], ['LTE', 'is on or before'], ['LT', 'is before'], ['EQ', 'is on'], ['WITHIN', 'is within the'], ['IS_NULL', 'is empty'], ['IS_NOT_NULL', 'is not empty']],
};
/** How the builder shows each operator on its chips, in palette order. The plain-English wording stays in OPS. */
export const OP_SYMBOL: Record<string, string> = {
  EQ: '=', NEQ: '!=', GT: '>', GTE: '>=', LT: '<', LTE: '<=',
  BETWEEN: 'BETWEEN', CONTAINS: 'CONTAINS', STARTS_WITH: 'STARTS WITH', ENDS_WITH: 'ENDS WITH', IS_NULL: 'IS NULL', IS_NOT_NULL: 'IS NOT NULL',
  IN: 'IN', NOT_IN: 'NOT IN', IN_CONTEST_PERIOD: 'IN CONTEST PERIOD', IN_SUBMISSION_PERIOD: 'IN SUBMISSION PERIOD', WITHIN: 'WITHIN',
};
/** Operators a formula condition can use: both sides are numbers */
export const COMPARE_OPS = ['GTE', 'GT', 'LTE', 'LT', 'EQ', 'NEQ'] as const;
export const SQL_OP: Record<string, string> = { EQ: '=', NEQ: '!=', GT: '>', GTE: '>=', LT: '<', LTE: '<=' };
export const PY_OP: Record<string, string> = { EQ: '==', NEQ: '!=', GT: '>', GTE: '>=', LT: '<', LTE: '<=' };

export const ANCHORS: [Anchor, string][] = [
  ['contest.start_date', 'contest start'], ['contest.end_date', 'contest end'],
  ['contest.submission_start_date', 'submission start'], ['contest.submission_end_date', 'submission end'],
  ['segment.as_on_date', 'as on date'],
];
export const ANCHOR_SQL: Record<Anchor, string> = {
  'contest.start_date': ':contest_start_date', 'contest.end_date': ':contest_end_date',
  'contest.submission_start_date': ':submission_start_date', 'contest.submission_end_date': ':submission_end_date',
  'segment.as_on_date': ':as_on_date',
};
export const ANCHOR_PY: Record<Anchor, string> = {
  'contest.start_date': 'start', 'contest.end_date': 'end',
  'contest.submission_start_date': 'sub_start', 'contest.submission_end_date': 'sub_end',
  'segment.as_on_date': 'as_on',
};
/** The two date-window operators and the parameters they compile to */
export const PERIODS: Record<string, { sql: [string, string]; py: [string, string] }> = {
  IN_CONTEST_PERIOD: { sql: [':contest_start_date', ':contest_end_date'], py: ['start', 'end'] },
  IN_SUBMISSION_PERIOD: { sql: [':submission_start_date', ':submission_end_date'], py: ['sub_start', 'sub_end'] },
};

/** `needs`: the output types a purpose accepts (null: any) */
export const PURPOSES: Record<Purpose, { label: string; help: string; needs: ValueType[] | null }> = {
  ELIGIBILITY: { label: 'Eligibility', help: 'Agent Rule on an eligible segment. Must be a Yes / No flag.', needs: ['FLAG'] },
  DERIVATION: { label: 'Derivation', help: 'Derivation Rule on a metric. Gives a number and can use the Base metric the contest fills in.', needs: ['NUMBER'] },
  MILESTONE: { label: 'Milestone', help: 'Common qualifications and milestone routes. A Yes / No flag that can use the Derived metric and Milestone value the contest fills in.', needs: ['FLAG'] },
  // The contest's one reward: the rule gives each agent's reward, for example their highest tier, or Yes / No (D-065)
  REWARD: { label: 'Reward', help: "Reward Rule on the contest's reward. Gives the agent's reward as text (for example their highest milestone) or Yes / No.", needs: ['TEXT', 'FLAG'] },
  GENERAL: { label: 'General', help: 'A building block other rules read. Not offered in contest dropdowns.', needs: null },
};

/**
 * Values a template rule leaves for the contest to fill in. In SQL, {name} is a column the
 * pipeline substitutes and :name is a bound value; in PySpark they are variables it sets.
 */
export const PLACEHOLDERS: Record<string, { label: string; purpose: Purpose; sql: string; py: string; description: string }> = {
  $BASE_METRIC: { label: 'Base metric', purpose: 'DERIVATION', sql: '{base_metric}', py: 'F.col(base_metric)', description: "The metric card's Base Metric column, for example PRODUCTION_FACT.FYP" },
  $DERIVED_METRIC: { label: 'Derived metric', purpose: 'MILESTONE', sql: '{derived_metric}', py: 'derived_metric', description: "The route's derived metric (several are added together)" },
  $MILESTONE_VALUE: { label: 'Milestone value', purpose: 'MILESTONE', sql: ':milestone_value', py: 'F.lit(milestone_value)', description: "The route's Milestone Value, for example 398,400" },
};
export const UNITS: Unit[] = ['days', 'months', 'years'];

export interface FuncSpec {
  label: string;
  name?: string;
  cat: 'Maths' | 'Functions';
  /** Shown as "a ÷ b" in the builder */
  infix?: boolean;
  /** A real operator in SQL/Python, so it needs brackets when nested */
  op?: boolean;
  /** T: any type, matched to the other arguments */
  args: (ValueType | 'T')[];
  argNames?: string[];
  scale?: boolean;
  returns: ValueType | 'T';
  sql: string;
  py: string;
  /** Plain-English template, when "name(a, b)" doesn't read well: "{0}% of {1}" */
  text?: string;
  note?: string;
}

/* Function registry. Adding a function means adding a row here and a test case. */
export const FUNCS: Record<string, FuncSpec> = {
  ADD: { label: '+', name: 'Add', cat: 'Maths', infix: true, op: true, args: ['NUMBER', 'NUMBER'], returns: 'NUMBER', sql: '{0} + {1}', py: '{0} + {1}' },
  SUBTRACT: { label: '−', name: 'Subtract', cat: 'Maths', infix: true, op: true, args: ['NUMBER', 'NUMBER'], returns: 'NUMBER', sql: '{0} - {1}', py: '{0} - {1}' },
  MULTIPLY: { label: '×', name: 'Multiply', cat: 'Maths', infix: true, op: true, args: ['NUMBER', 'NUMBER'], returns: 'NUMBER', sql: '{0} * {1}', py: '{0} * {1}' },
  PERCENT_OF: { label: '% of', name: 'Percent of', cat: 'Maths', infix: true, op: true, args: ['NUMBER', 'NUMBER'], argNames: ['percent', 'value'], returns: 'NUMBER',
    sql: '{1} * {0} / 100', py: '{1} * {0} / 100', text: '{0}% of {1}', note: '10 % of FYP is FYP × 10 ÷ 100' },
  DIVIDE: { label: '÷', name: 'Divide', cat: 'Maths', infix: true, args: ['NUMBER', 'NUMBER'], returns: 'NUMBER', sql: 'try_divide({0}, {1})', py: 'F.try_divide({0}, {1})', note: 'Gives an empty value instead of failing when dividing by 0' },
  LEAST: { label: 'Smaller of', cat: 'Functions', args: ['NUMBER', 'NUMBER'], argNames: ['first', 'second'], returns: 'NUMBER', sql: 'least({0}, {1})', py: 'F.least({0}, {1})', note: 'MIN(a, b). Ignores empty values.' },
  GREATEST: { label: 'Larger of', cat: 'Functions', args: ['NUMBER', 'NUMBER'], argNames: ['first', 'second'], returns: 'NUMBER', sql: 'greatest({0}, {1})', py: 'F.greatest({0}, {1})', note: 'MAX(a, b). Ignores empty values.' },
  ROUND: { label: 'Round', cat: 'Functions', args: ['NUMBER'], argNames: ['value to round'], scale: true, returns: 'NUMBER', sql: 'round({0}, {scale})', py: 'F.round({0}, {scale})' },
  COALESCE: { label: 'If empty use', cat: 'Functions', args: ['T', 'T'], argNames: ['value', 'fallback'], returns: 'T', sql: 'coalesce({0}, {1})', py: 'F.coalesce({0}, {1})', note: 'Uses the fallback when the value is empty' },
  MONTHS_BETWEEN: { label: 'Whole months between', cat: 'Functions', args: ['DATE', 'DATE'], argNames: ['later date', 'earlier date'], returns: 'NUMBER', sql: 'floor(months_between({0}, {1}))', py: 'F.floor(F.months_between({0}, {1}))' },
  DAYS_BETWEEN: { label: 'Days between', cat: 'Functions', args: ['DATE', 'DATE'], argNames: ['later date', 'earlier date'], returns: 'NUMBER', sql: 'datediff({0}, {1})', py: 'F.datediff({0}, {1})' },
  CONCAT: { label: 'Join text', cat: 'Functions', args: ['TEXT', 'TEXT'], argNames: ['first text', 'second text'], returns: 'TEXT', sql: 'concat({0}, {1})', py: 'F.concat({0}, {1})' },
  UPPER: { label: 'Upper case', cat: 'Functions', args: ['TEXT'], argNames: ['text'], returns: 'TEXT', sql: 'upper({0})', py: 'F.upper({0})' },
};

export const AGGS: Record<AggFn, { label: string; sql: string; py: string; arg: ValueType | 'ANY' }> = {
  SUM: { label: 'Sum of', sql: 'SUM', py: 'F.sum', arg: 'NUMBER' },
  COUNT: { label: 'Count of', sql: 'COUNT', py: 'F.count', arg: 'ANY' },
  AVG: { label: 'Average of', sql: 'AVG', py: 'F.avg', arg: 'NUMBER' },
  MIN: { label: 'Lowest', sql: 'MIN', py: 'F.min', arg: 'ANY' },
  MAX: { label: 'Highest', sql: 'MAX', py: 'F.max', arg: 'ANY' },
};

export const KINDS: Record<RuleKind, { short: string; long: string }> = {
  FLAG: { short: 'Flag', long: 'Yes / No flag' },
  AGGREGATE: { short: 'Aggregate', long: 'Aggregated metric (SUM, COUNT…)' },
  CALC: { short: 'Calculated', long: 'Calculated value (formula, If / then)' },
};

export const TYPE_LABEL: Record<ValueType, string> = { NUMBER: 'Number', TEXT: 'Text', DATE: 'Date', FLAG: 'Y / N' };
export const SQL_TYPE: Record<ValueType, string> = { NUMBER: 'DECIMAL(18,2)', TEXT: 'STRING', DATE: 'DATE', FLAG: 'STRING' };
export const CATALOGUE_TYPE_LABEL: Record<CatalogueType, string> = { STRING: 'Text', NUMBER: 'Number', DATE: 'Date', ENUM: 'List' };

/** STRING and ENUM columns are both text once read */
export const mapT = (t: CatalogueType): ValueType => (t === 'STRING' || t === 'ENUM' ? 'TEXT' : t);
export const fillTpl = (tpl: string, args: string[], scale?: number) =>
  tpl.replace(/\{(\d+|scale)\}/g, (_m, k) => (k === 'scale' ? String(scale ?? 0) : args[Number(k)]));
