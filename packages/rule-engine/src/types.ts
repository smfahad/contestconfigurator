/*
 * The rule definition format. This JSON is the source of truth: it is what the
 * builder edits, what rule_version.definition stores and what the compilers read.
 * docs/rule-definition.md describes it for the data team.
 */

/** Column types in the catalogue. ENUM columns have a fixed list of values. */
export type CatalogueType = 'STRING' | 'NUMBER' | 'DATE' | 'ENUM';
/** Types an expression can have. FLAG is a Y / N output. */
export type ValueType = 'NUMBER' | 'TEXT' | 'DATE' | 'FLAG';
export type RuleKind = 'FLAG' | 'AGGREGATE' | 'CALC' | 'RANK' | 'ROLLUP';
export type GroupMode = 'ALL' | 'ANY' | 'NONE';
export type Anchor =
  | 'contest.start_date' | 'contest.end_date'
  | 'contest.submission_start_date' | 'contest.submission_end_date'
  | 'segment.as_on_date';
/** What a rule is for. Each contest dropdown lists rules of one purpose. */
export type Purpose = 'ELIGIBILITY' | 'DERIVATION' | 'MILESTONE' | 'REWARD' | 'GENERAL';
export type Unit = 'days' | 'months' | 'years';
export type AggFn = 'SUM' | 'COUNT' | 'AVG' | 'MIN' | 'MAX';

export interface EnumValue { value: string; label: string }

export interface Field {
  name: string;
  label: string;
  type: CatalogueType;
  values?: EnumValue[];
  description?: string;
  /** Heading the field appears under in pickers */
  group?: string;
  /** Set when the field is another rule's output */
  ruleId?: string;
}

export interface CatalogueTable {
  id?: string;
  code: string;
  label: string;
  physical_name: string;
  grain?: string;
  /** AGENT: one row per agent, joined into the agent table. FACT: many rows per agent, read by aggregates. */
  role: 'AGENT' | 'FACT';
  description?: string;
  fields: Field[];
}

export interface Catalogue { tables: CatalogueTable[] }

/** The latest published version of a library rule, as other rules and contests see it */
export interface PublishedRule {
  rule_id: string;
  rule_no: number;
  version: number;
  name: string;
  output_column: string;
  kind: RuleKind;
  purpose: Purpose;
  output_type: ValueType | null;
  output_values: string[];
  /** rule_ids this version reads */
  depends_on: string[];
}

/* ---------- Conditions ---------- */
export interface Group { id: string; type: 'group'; mode: GroupMode; children: CondNode[] }
export interface Condition { id: string; type: 'condition'; field: string; operator: string; value: CondValue | null }
/** Two formulas compared, for a test a single column can't express: "100% of A + 10% of B is at least 50% of 398,400" (D-061) */
export interface Compare { id: string; type: 'compare'; left: Expr; operator: string; right: Expr }
export type CondNode = Group | Condition | Compare;

export type Scalar = string | number | null;
export type CondValue =
  | { type: 'literal'; value: Scalar | Scalar[] }
  | { type: 'field'; field: string }
  | { type: 'relative_date'; amount: number | null; unit: Unit; dir: 'before' | 'after'; anchor: Anchor }
  | { type: 'window'; amount: number | null; unit: Unit; anchor: Anchor };

/* ---------- Expressions ---------- */
export type Expr =
  | { id: string; type: 'empty' }
  | { id: string; type: 'field'; field: string }
  | { id: string; type: 'literal'; kind: 'NUMBER' | 'TEXT' | 'DATE'; value: string | number | null }
  | { id: string; type: 'param'; anchor: Anchor }
  | { id: string; type: 'call'; fn: string; args: Expr[]; dp?: number }
  | { id: string; type: 'case'; whens: When[]; else: Expr };
export interface When { id: string; when: Group; then: Expr }

export interface Aggregate { fn: AggFn; expr: Expr; filter: Group | null }
/** One ordering key of a ranking: the metric, then any tie-breaks (D-068) */
export interface RankOrder { id: string; expr: Expr; dir: 'DESC' | 'ASC' }
/** RANK: each agent's place among the ranked agents, 1 being the top. Empty for agents not ranked. */
export interface Rank {
  /** Who is ranked; null ranks everyone */
  among: Group | null;
  /** Ranked separately within each value of this agent-level column or rule output, for example a region */
  partition: string | null;
  order: RankOrder[];
}
/** ROLLUP: a team total. Agents are grouped by a hierarchy column (for example their unit leader), and the total goes to that leader. */
export interface Rollup { fn: AggFn; by: string; expr: Expr; filter: Group | null }

export interface RuleDefinition {
  schema_version: 1;
  kind: RuleKind;
  /** Fact table code. AGGREGATE only. */
  source: string | null;
  /** FLAG: output is Y when this is true */
  condition: Group | null;
  aggregate: Aggregate | null;
  /** CALC: the formula */
  expression: Expr | null;
  /** RANK only (D-068). Left out for the other types. */
  rank?: Rank | null;
  /** ROLLUP only (D-068). Left out for the other types. */
  rollup?: Rollup | null;
}

/** Name, output and description sit beside the definition */
export interface RuleHeader {
  rule_no?: number | null;
  name: string;
  output_column: string;
  description: string;
}

export interface Issue { msg: string; nodeId?: string; builder?: boolean }

export interface DependsOn { rule_id: string; version: number; output_column: string }
