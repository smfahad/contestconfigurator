import { AGGS, ANCHOR_PY, ANCHOR_SQL, FUNCS, PERIODS, PY_OP, SQL_OP, SQL_TYPE, fillTpl } from './registry.ts';
import {
  Scope, collectIssues, usesWindow, dependsOn, fnv1a, isNil, normalise, outputType, outputValues, ruleCode, valueComplete,
  type ScopeContext, type ValidateOptions,
} from './model.ts';
import { readableText } from './text.ts';
import type { Anchor, Catalogue, Compare, Condition, DependsOn, Expr, Field, Group, Issue, RuleDefinition, RuleHeader, Unit, ValueType } from './types.ts';

const P = (n: number) => '  '.repeat(n);
const P4 = (n: number) => '    '.repeat(n);
/** The one-row-per-agent table the pipeline builds up stage by stage */
export const AGENT_TABLE = 'contest_agent_table';

/* ---------- Spark SQL ---------- */
const sqlStr = (s: unknown) => `'${String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
function sqlShift(anchor: Anchor, unit: Unit, n: number) {
  const a = ANCHOR_SQL[anchor];
  if (n === 0) return a;
  return unit === 'days' ? `date_add(${a}, ${n})` : `add_months(${a}, ${unit === 'years' ? n * 12 : n})`;
}
const sqlLit = (f: Field, x: unknown) => (f.type === 'DATE' ? `DATE${sqlStr(x)}` : f.type === 'NUMBER' ? String(x) : sqlStr(x));

function condSql(c: Condition, scope: Scope): string {
  const f = scope.fd(c.field);
  if (!f || !valueComplete(c, scope)) return '«incomplete»';
  const col = f.name, v = c.value as any, op = c.operator;
  switch (op) {
    case 'IS_NULL': return `${col} IS NULL`;
    case 'IS_NOT_NULL': return `${col} IS NOT NULL`;
    case 'IN_CONTEST_PERIOD':
    case 'IN_SUBMISSION_PERIOD': return `${col} BETWEEN ${PERIODS[op].sql[0]} AND ${PERIODS[op].sql[1]}`;
    case 'IN': return `${col} IN (${v.value.map(sqlStr).join(', ')})`;
    case 'NOT_IN': return `${col} NOT IN (${v.value.map(sqlStr).join(', ')})`;
    case 'BETWEEN': return `${col} BETWEEN ${sqlLit(f, v.value[0])} AND ${sqlLit(f, v.value[1])}`;
    case 'WITHIN': return `${col} BETWEEN ${sqlShift(v.anchor, v.unit, -v.amount)} AND ${ANCHOR_SQL[v.anchor as Anchor]}`;
    case 'CONTAINS': return `contains(${col}, ${sqlStr(v.value)})`;
    case 'STARTS_WITH': return `startswith(${col}, ${sqlStr(v.value)})`;
    case 'ENDS_WITH': return `endswith(${col}, ${sqlStr(v.value)})`;
  }
  let rhs: string;
  if (v.type === 'field') rhs = v.field;
  else if (v.type === 'relative_date') rhs = sqlShift(v.anchor, v.unit, v.dir === 'before' ? -v.amount : v.amount);
  else rhs = sqlLit(f, v.value);
  return `${col} ${SQL_OP[op]} ${rhs}`;
}
/** A formula condition: left formula, operator, right formula (D-061) */
function compareSql(c: Compare, L: number, scope: Scope): string {
  return `${exprSql(c.left, L, false, scope)} ${SQL_OP[c.operator] ?? '«compare»'} ${exprSql(c.right, L, false, scope)}`;
}
function groupSql(g: Group, L: number, scope: Scope): string {
  if (!g.children.length) return '«empty group»';
  const neg = g.mode === 'NONE', inner = neg ? L + 1 : L;
  const joiner = g.mode === 'ALL' ? 'AND' : 'OR';
  const items = g.children.map(c => (c.type === 'group'
    ? (c.mode === 'NONE' ? groupSql(c, inner, scope) : `(\n${P(inner + 1)}${groupSql(c, inner + 1, scope)}\n${P(inner)})`)
    : c.type === 'compare' ? compareSql(c, inner, scope) : condSql(c, scope)));
  const body = items.join(`\n${P(inner)}${joiner} `);
  return neg ? `NOT (\n${P(inner)}${body}\n${P(L)})` : body;
}
function exprSql(e: Expr | null, L: number, parentOp: boolean, scope: Scope): string {
  if (!e || e.type === 'empty') return '«empty»';
  if (e.type === 'field') return scope.fd(e.field) ? e.field : '«not available»';
  if (e.type === 'literal') {
    if (isNil(e.value)) return '«empty»';
    return e.kind === 'NUMBER' ? String(e.value) : e.kind === 'DATE' ? `DATE${sqlStr(e.value)}` : sqlStr(e.value);
  }
  if (e.type === 'param') return ANCHOR_SQL[e.anchor];
  if (e.type === 'call') {
    const s = FUNCS[e.fn];
    const out = fillTpl(s.sql, e.args.map(a => exprSql(a, L, !!s.op, scope)), e.dp);
    return s.op && parentOp ? `(${out})` : out;
  }
  if (e.type === 'case') {
    const whens = e.whens.map(w => `${P(L + 1)}WHEN ${groupSql(w.when, L + 2, scope)}\n${P(L + 2)}THEN ${exprSql(w.then, L + 2, false, scope)}`).join('\n');
    return `CASE\n${whens}\n${P(L + 1)}ELSE ${exprSql(e.else, L + 1, false, scope)}\n${P(L)}END`;
  }
  return '';
}
export function buildSql(h: RuleHeader, d: RuleDefinition, scope: Scope, catalogue: Catalogue) {
  const head = `-- ${ruleCode(h.rule_no)} · ${h.name || 'Untitled rule'}\n`;
  const out = h.output_column || 'OUTPUT';
  if (d.kind === 'FLAG')
    return `${head}SELECT\n  AGENT_CODE,\n  CASE\n    WHEN ${groupSql(d.condition!, 3, scope)}\n      THEN 'Y'\n    ELSE 'N'\n  END AS ${out}\nFROM ${AGENT_TABLE};`;
  if (d.kind === 'AGGREGATE') {
    const a = AGGS[d.aggregate!.fn], e = d.aggregate!.expr;
    const table = catalogue.tables.find(t => t.code === d.source)?.physical_name || '«choose a fact table»';
    const val = e.type === 'case' ? `${a.sql}(\n${P(2)}${exprSql(e, 2, false, scope)}\n${P(1)})` : `${a.sql}(${exprSql(e, 1, false, scope)})`;
    return `${head}SELECT\n  AGENT_CODE,\n  ${val} AS ${out}\nFROM ${table}${d.aggregate!.filter ? `\nWHERE ${groupSql(d.aggregate!.filter, 1, scope)}` : ''}\nGROUP BY AGENT_CODE;`;
  }
  if (d.kind === 'RANK') {
    // Agents not ranked fall in their own (empty) partition, so they never take a place (D-068)
    const r = d.rank!, among = r.among ? groupSql(r.among, 3, scope) : null;
    const parts = [among && `CASE WHEN ${among} THEN 1 END`, r.partition && (scope.fd(r.partition) ? r.partition : '«not available»')].filter(Boolean);
    const order = r.order.map(o => `${exprSql(o.expr, 4, true, scope)} ${o.dir === 'ASC' ? 'ASC' : 'DESC'} NULLS LAST`).join(', ') || '«choose what to rank by»';
    const over = (n: number) => `RANK() OVER (\n${P(n + 1)}${parts.length ? `PARTITION BY ${parts.join(', ')}\n${P(n + 1)}` : ''}ORDER BY ${order}\n${P(n)})`;
    const val = among ? `CASE\n${P(2)}WHEN ${among}\n${P(3)}THEN ${over(3)}\n${P(1)}END` : over(1);
    return `${head}SELECT\n  AGENT_CODE,\n  ${val} AS ${out}\nFROM ${AGENT_TABLE};`;
  }
  if (d.kind === 'ROLLUP') {
    // Grouped by the hierarchy column, so each total lands on the leader that column names (D-068)
    const r = d.rollup!, a = AGGS[r.fn], by = scope.fd(r.by) ? r.by : '«choose the team column»', e = r.expr;
    const val = e.type === 'case' ? `${a.sql}(\n${P(2)}${exprSql(e, 2, false, scope)}\n${P(1)})` : `${a.sql}(${exprSql(e, 1, false, scope)})`;
    const where = [`${by} IS NOT NULL`, r.filter && `(${groupSql(r.filter, 1, scope)})`].filter(Boolean).join('\n  AND ');
    return `${head}SELECT\n  ${by} AS AGENT_CODE,\n  ${val} AS ${out}\nFROM ${AGENT_TABLE}\nWHERE ${where}\nGROUP BY ${by};`;
  }
  return `${head}SELECT\n  AGENT_CODE,\n  ${exprSql(d.expression, 1, false, scope)} AS ${out}\nFROM ${AGENT_TABLE};`;
}

/* ---------- PySpark ---------- */
const pyStr = (s: unknown) => JSON.stringify(String(s));
const pyCol = (name: string) => `F.col(${pyStr(name)})`;
function pyShift(anchor: Anchor, unit: Unit, n: number) {
  const a = ANCHOR_PY[anchor];
  if (n === 0) return a;
  return unit === 'days' ? `F.date_add(${a}, ${n})` : `F.add_months(${a}, ${unit === 'years' ? n * 12 : n})`;
}
const pyLit = (f: Field, x: unknown) => (f.type === 'DATE' ? `F.to_date(F.lit(${pyStr(x)}))` : f.type === 'NUMBER' ? String(x) : pyStr(x));

function condPy(c: Condition, scope: Scope): string {
  const f = scope.fd(c.field);
  if (!f || !valueComplete(c, scope)) return '«incomplete»';
  const col = pyCol(f.name), v = c.value as any, op = c.operator;
  const list = () => `[${v.value.map(pyStr).join(', ')}]`;
  switch (op) {
    case 'IS_NULL': return `${col}.isNull()`;
    case 'IS_NOT_NULL': return `${col}.isNotNull()`;
    case 'IN_CONTEST_PERIOD':
    case 'IN_SUBMISSION_PERIOD': return `${col}.between(${PERIODS[op].py[0]}, ${PERIODS[op].py[1]})`;
    case 'IN': return `${col}.isin(${list()})`;
    case 'NOT_IN': return `~${col}.isin(${list()})`;
    case 'BETWEEN': return `${col}.between(${pyLit(f, v.value[0])}, ${pyLit(f, v.value[1])})`;
    case 'WITHIN': return `${col}.between(${pyShift(v.anchor, v.unit, -v.amount)}, ${ANCHOR_PY[v.anchor as Anchor]})`;
    case 'CONTAINS': return `${col}.contains(${pyStr(v.value)})`;
    case 'STARTS_WITH': return `${col}.startswith(${pyStr(v.value)})`;
    case 'ENDS_WITH': return `${col}.endswith(${pyStr(v.value)})`;
  }
  let rhs: string;
  if (v.type === 'field') rhs = pyCol(v.field);
  else if (v.type === 'relative_date') rhs = pyShift(v.anchor, v.unit, v.dir === 'before' ? -v.amount : v.amount);
  else rhs = pyLit(f, v.value);
  return `(${col} ${PY_OP[op]} ${rhs})`;
}
function groupPy(g: Group, L: number, scope: Scope): string {
  if (!g.children.length) return '«empty group»';
  const neg = g.mode === 'NONE', inner = neg ? L + 1 : L;
  const joiner = g.mode === 'ALL' ? '&' : '|';
  const items = g.children.map(c => {
    if (c.type === 'group') return c.mode === 'NONE' ? groupPy(c, inner, scope) : `(\n${P4(inner + 1)}${groupPy(c, inner + 1, scope)}\n${P4(inner)})`;
    // Bracketed whole: & and | bind tighter than comparisons in Python
    if (c.type === 'compare') return `(${exprPy(c.left, inner, true, scope)} ${PY_OP[c.operator] ?? '«compare»'} ${exprPy(c.right, inner, true, scope)})`;
    const s = condPy(c, scope);
    return g.children.length > 1 && !s.startsWith('(') ? `(${s})` : s;
  });
  const body = items.join(`\n${P4(inner)}${joiner} `);
  return neg ? `~(\n${P4(inner)}${body}\n${P4(L)})` : body;
}
function exprPy(e: Expr | null, L: number, parentOp: boolean, scope: Scope): string {
  if (!e || e.type === 'empty') return '«empty»';
  if (e.type === 'field') return scope.fd(e.field) ? pyCol(e.field) : '«not available»';
  if (e.type === 'literal') {
    if (isNil(e.value)) return '«empty»';
    return e.kind === 'DATE' ? `F.to_date(F.lit(${pyStr(e.value)}))` : `F.lit(${e.kind === 'NUMBER' ? e.value : pyStr(e.value)})`;
  }
  if (e.type === 'param') return ANCHOR_PY[e.anchor];
  if (e.type === 'call') {
    const s = FUNCS[e.fn];
    const out = fillTpl(s.py, e.args.map(a => exprPy(a, L, !!s.op, scope)), e.dp);
    return s.op && parentOp ? `(${out})` : out;
  }
  if (e.type === 'case') {
    const whens = e.whens.map((w, i) => `${i ? `\n${P4(L)}.when` : 'F.when'}(\n${P4(L + 1)}${groupPy(w.when, L + 1, scope)},\n${P4(L + 1)}${exprPy(w.then, L + 1, false, scope)},\n${P4(L)})`).join('');
    return `${whens}\n${P4(L)}.otherwise(${exprPy(e.else, L + 1, false, scope)})`;
  }
  return '';
}
export function buildPy(h: RuleHeader, d: RuleDefinition, scope: Scope, catalogue: Catalogue) {
  const tag = `# ${ruleCode(h.rule_no)} ${h.name}`;
  const out = h.output_column || 'OUTPUT';
  if (d.kind === 'FLAG')
    return `${tag}\ndf = df.withColumn(\n    "${out}",\n    F.when(\n        ${groupPy(d.condition!, 2, scope)},\n        F.lit("Y"),\n    ).otherwise(F.lit("N")),\n)`;
  if (d.kind === 'AGGREGATE') {
    const a = AGGS[d.aggregate!.fn], v = out.toLowerCase();
    const table = catalogue.tables.find(t => t.code === d.source)?.physical_name || '«choose a fact table»';
    const filter = d.aggregate!.filter ? `\n    .where(\n        ${groupPy(d.aggregate!.filter, 2, scope)}\n    )` : '';
    return `${tag}\n${v} = (\n    spark.table("${table}")${filter}\n    .groupBy("AGENT_CODE")\n    .agg(\n        ${a.py}(\n            ${exprPy(d.aggregate!.expr, 3, false, scope)}\n        ).alias("${out}")\n    )\n)\ndf = df.join(${v}, "AGENT_CODE", "left")`;
  }
  if (d.kind === 'RANK') {
    // Only the ranked agents are ranked, then the places are joined back; everyone else gets none (D-068)
    const r = d.rank!, v = out.toLowerCase();
    const part = r.partition ? (scope.fd(r.partition) ? pyCol(r.partition) : '«not available»') : null;
    const order = r.order.map(o => `(${exprPy(o.expr, 3, false, scope)}).${o.dir === 'ASC' ? 'asc' : 'desc'}_nulls_last()`).join(', ') || '«choose what to rank by»';
    const where = r.among ? `\n    .where(\n        ${groupPy(r.among, 2, scope)}\n    )` : '';
    return `${tag}\n${v} = (\n    df${where}\n    .select(\n        "AGENT_CODE",\n        F.rank().over(Window${part ? `.partitionBy(${part})` : ''}.orderBy(${order})).alias("${out}"),\n    )\n)\ndf = df.join(${v}, "AGENT_CODE", "left")`;
  }
  if (d.kind === 'ROLLUP') {
    const r = d.rollup!, a = AGGS[r.fn], v = out.toLowerCase(), by = scope.fd(r.by) ? r.by : '«choose the team column»';
    const where = [`F.col("${by}").isNotNull()`, r.filter && `(${groupPy(r.filter, 2, scope)})`].filter(Boolean).join('\n        & ');
    return `${tag}\n${v} = (\n    df.where(\n        ${where}\n    )\n    .groupBy("${by}")\n    .agg(\n        ${a.py}(\n            ${exprPy(r.expr, 3, false, scope)}\n        ).alias("${out}")\n    )\n    .withColumnRenamed("${by}", "AGENT_CODE")\n)\ndf = df.join(${v}, "AGENT_CODE", "left")`;
  }
  // parentOp=true so a top-level sum is bracketed before the column is named
  return `${tag}\ndf = df.withColumn(\n    "${out}",\n    ${exprPy(d.expression, 1, true, scope)},\n)`;
}

/* ---------- Compile a rule for publishing ---------- */
export interface CompiledRule {
  issues: Issue[];
  definition: RuleDefinition;
  output_type: ValueType | null;
  output_values: string[];
  depends_on: DependsOn[];
  readable_text: string;
  compiled_sql: string;
  compiled_pyspark: string;
  definition_hash: string;
}
export function compileRule(h: RuleHeader, def: RuleDefinition, ctx: ScopeContext, opts: ValidateOptions = {}): CompiledRule {
  const scope = new Scope(def, ctx);
  const definition = normalise(def);
  const sourceExists = def.kind !== 'AGGREGATE' || ctx.catalogue.tables.some(t => t.code === def.source && t.role === 'FACT');
  return {
    issues: collectIssues(h, def, scope, { sourceExists, purpose: ctx.purpose, ...opts }),
    definition,
    output_type: outputType(def, scope),
    output_values: outputValues(def, scope),
    depends_on: dependsOn(def, scope),
    readable_text: readableText(h, def, scope),
    compiled_sql: buildSql(h, def, scope, ctx.catalogue),
    compiled_pyspark: buildPy(h, def, scope, ctx.catalogue),
    definition_hash: 'fnv1a:' + fnv1a(JSON.stringify(definition)),
  };
}
/** Column type in the output table */
export const sqlType = (t: ValueType | null) => (t ? SQL_TYPE[t] : null);

/* ---------- A contest's whole pipeline ---------- */
export interface PipelineStep { stage: number; output_column: string; compiled_pyspark: string }
export interface PipelineParams { start: string | null; end: string | null; subStart?: string | null; subEnd?: string | null }
export function pipelinePy(steps: PipelineStep[], cat: Catalogue, params: PipelineParams) {
  const agentTables = cat.tables.filter(t => t.role === 'AGENT');
  const [first, ...rest] = agentTables;
  const base = first
    ? `df = (\n    spark.table("${first.physical_name}")${rest.map(t => `\n    .join(spark.table("${t.physical_name}"), "AGENT_CODE", "left")`).join('')}\n)`
    : 'df = spark.table("«no agent table in the catalogue»")';
  const header = `from pyspark.sql import functions as F
${usesWindow(steps.map(s => s.compiled_pyspark)) ? 'from pyspark.sql import Window\n' : ''}
params = {
    "contest_start_date": "${params.start || ''}",
    "contest_end_date": "${params.end || ''}",
    "submission_start_date": "${params.subStart || params.start || ''}",
    "submission_end_date": "${params.subEnd || params.end || ''}",
}
start = F.to_date(F.lit(params["contest_start_date"]))
end = F.to_date(F.lit(params["contest_end_date"]))
sub_start = F.to_date(F.lit(params["submission_start_date"]))
sub_end = F.to_date(F.lit(params["submission_end_date"]))
# Set per use by the pipeline: as_on (the segment's As On Date).

# One row per agent from the agent-level tables. Each rule adds one column.
${base}
`;
  const stages = [...new Set(steps.map(s => s.stage))].sort((a, b) => a - b);
  const parts = stages.map(st => `\n# ---- Stage ${st} ----\n\n` + steps.filter(s => s.stage === st).map(s => s.compiled_pyspark).join('\n\n'));
  const outs = steps.map(s => `    "${s.output_column}",`).join('\n');
  return `${header}${parts.join('\n')}\n\nresult = df.select(\n    "AGENT_CODE",\n${outs}\n)`;
}
