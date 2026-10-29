import type { AggFn, Anchor, CatalogueType, RuleKind, Unit, ValueType } from './types.ts';

/* Operators offered for each column type, in menu order */
export const OPS: Record<CatalogueType, [string, string][]> = {
  STRING: [['EQ', 'is'], ['NEQ', 'is not'], ['CONTAINS', 'contains'], ['STARTS_WITH', 'starts with'], ['ENDS_WITH', 'ends with'], ['IS_NULL', 'is empty'], ['IS_NOT_NULL', 'is not empty']],
  ENUM: [['EQ', 'is'], ['NEQ', 'is not'], ['IN', 'is any of'], ['NOT_IN', 'is none of'], ['IS_NULL', 'is empty'], ['IS_NOT_NULL', 'is not empty']],
  NUMBER: [['GTE', 'is at least'], ['GT', 'is more than'], ['LTE', 'is at most'], ['LT', 'is less than'], ['EQ', 'equals'], ['NEQ', 'does not equal'], ['BETWEEN', 'is between'], ['IS_NULL', 'is empty'], ['IS_NOT_NULL', 'is not empty']],
  DATE: [['IN_CONTEST_PERIOD', 'is within the contest period'], ['BETWEEN', 'is between'], ['GTE', 'is on or after'], ['GT', 'is after'], ['LTE', 'is on or before'], ['LT', 'is before'], ['EQ', 'is on'], ['WITHIN', 'is within the'], ['IS_NULL', 'is empty'], ['IS_NOT_NULL', 'is not empty']],
};
export const SQL_OP: Record<string, string> = { EQ: '=', NEQ: '!=', GT: '>', GTE: '>=', LT: '<', LTE: '<=' };
export const PY_OP: Record<string, string> = { EQ: '==', NEQ: '!=', GT: '>', GTE: '>=', LT: '<', LTE: '<=' };

export const ANCHORS: [Anchor, string][] = [['contest.start_date', 'contest start'], ['contest.end_date', 'contest end']];
export const ANCHOR_SQL: Record<Anchor, string> = { 'contest.start_date': ':contest_start_date', 'contest.end_date': ':contest_end_date' };
export const ANCHOR_PY: Record<Anchor, string> = { 'contest.start_date': 'start', 'contest.end_date': 'end' };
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
  note?: string;
}

/* Function registry. Adding a function means adding a row here and a test case. */
export const FUNCS: Record<string, FuncSpec> = {
  ADD: { label: '+', name: 'Add', cat: 'Maths', infix: true, op: true, args: ['NUMBER', 'NUMBER'], returns: 'NUMBER', sql: '{0} + {1}', py: '{0} + {1}' },
  SUBTRACT: { label: '−', name: 'Subtract', cat: 'Maths', infix: true, op: true, args: ['NUMBER', 'NUMBER'], returns: 'NUMBER', sql: '{0} - {1}', py: '{0} - {1}' },
  MULTIPLY: { label: '×', name: 'Multiply', cat: 'Maths', infix: true, op: true, args: ['NUMBER', 'NUMBER'], returns: 'NUMBER', sql: '{0} * {1}', py: '{0} * {1}' },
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
