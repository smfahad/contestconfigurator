import { AGENT_TABLE } from './compile.ts';
import { ruleCode } from './model.ts';
import type { Catalogue, DependsOn, RuleDefinition, RuleKind } from './types.ts';

/*
 * A rule's Spark SQL, PySpark and JSON with every rule it reads built in, so each runs or
 * reads on its own. The rules read are the stored output of the exact versions pinned in
 * depends_on (D-012), in stage order (D-005), so the result matches what was published.
 */

/** A published version that a rule reads, directly or through other rules */
export interface RulePart {
  rule_id: string;
  rule_no: number;
  name: string;
  version: number;
  output_column: string;
  kind: RuleKind;
  definition: RuleDefinition;
  readable_text: string;
  compiled_sql: string;
  compiled_pyspark: string;
  depends_on: DependsOn[];
}
/** The rule being shown: its own compiled code and the versions it reads */
export interface OwnRule { output_column: string; kind: RuleKind; sql: string; py: string; deps: DependsOn[] }

const key = (d: { rule_id: string; version: number }) => `${d.rule_id}@${d.version}`;
const stepName = (p: RulePart) => `rul_${String(p.rule_no).padStart(3, '0')}_v${p.version}`;
const indent = (s: string) => s.split('\n').map(l => (l ? `  ${l}` : l)).join('\n');

/** Every version read, directly or not, with its stage, ordered by stage then rule number */
export function readsInOrder(deps: DependsOn[], parts: RulePart[]) {
  const byKey = new Map(parts.map(p => [key(p), p]));
  const stage = new Map<string, number>(), missing: DependsOn[] = [];
  const visit = (d: DependsOn): number => {
    const k = key(d);
    if (stage.has(k)) return stage.get(k)!;
    const p = byKey.get(k);
    if (!p) { stage.set(k, 0); missing.push(d); return 0; }
    stage.set(k, 0); // published versions can't be circular, but never loop
    const s = 1 + Math.max(0, ...p.depends_on.map(visit));
    stage.set(k, s);
    return s;
  };
  deps.forEach(visit);
  const order = [...stage.keys()].map(k => byKey.get(k)).filter((p): p is RulePart => !!p)
    .sort((a, b) => stage.get(key(a))! - stage.get(key(b))! || a.rule_no - b.rule_no || a.version - b.version)
    .map(p => ({ part: p, stage: stage.get(key(p))! }));
  return { order, missing };
}

/** Agent-level columns, each once (the first table wins, as in the builder). Listing them,
 *  rather than *, stops extra columns the real tables share from making a name ambiguous. */
function agentColumns(catalogue: Catalogue) {
  const seen = new Set(['AGENT_CODE']);
  return catalogue.tables.filter(t => t.role === 'AGENT')
    .map(t => ({ table: t.physical_name, cols: t.fields.filter(f => !seen.has(f.name) && seen.add(f.name)).map(f => f.name) }));
}

const readsAgentTable = (sql: string) => new RegExp(`^FROM ${AGENT_TABLE};?$`, 'm').test(sql);
const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

/* ---------- Spark SQL ---------- */

/** The SELECT without its leading comment lines and closing semicolon */
const selectOf = (sql: string) => sql.replace(/^(--[^\n]*\n)+/, '').trim().replace(/;$/, '');

/** Points a rule's FROM at the agent rows plus the outputs of the rules it reads */
function readFrom(sql: string, deps: DependsOn[], steps: Set<string>, names: Map<string, string>) {
  const joins = deps.filter(d => steps.has(key(d))).map(d => `\nLEFT JOIN ${names.get(key(d))} USING (AGENT_CODE)`).join('');
  return sql.replace(new RegExp(`^FROM ${AGENT_TABLE}$`, 'm'), `FROM agents${joins}`);
}

/**
 * One Spark SQL query that runs on its own: an `agents` step from the agent-level tables, a
 * step for each rule read, then the rule itself. An aggregate reads its fact table directly,
 * so it comes back as it is.
 */
export function combinedSql(rule: Pick<OwnRule, 'sql' | 'deps'>, parts: RulePart[], catalogue: Catalogue): string {
  if (!rule.deps.length && !readsAgentTable(rule.sql)) return rule.sql;
  const { order, missing } = readsInOrder(rule.deps, parts);
  const steps = new Set(order.map(o => key(o.part)));
  const names = new Map(order.map(o => [key(o.part), stepName(o.part)]));

  const tables = agentColumns(catalogue);
  const cols = tables.flatMap((t, i) => t.cols.map(c => `a${i + 1}.${c}`));
  const agents = tables.length
    ? `SELECT\n  ${['a1.AGENT_CODE', ...cols].join(',\n  ')}\nFROM ${tables[0].table} a1${tables.slice(1).map((t, i) => `\nLEFT JOIN ${t.table} a${i + 2} ON a${i + 2}.AGENT_CODE = a1.AGENT_CODE`).join('')}`
    : 'SELECT * FROM «no agent table in the catalogue»';

  const n = order.length;
  const intro = [
    rule.sql.match(/^(--[^\n]*\n)+/)?.[0].trim() ?? '',
    n === 0 ? '-- Runs on its own: it reads the agent-level tables directly.'
      : n === 1 ? '-- Runs on its own: the rule it reads is built in below.'
      : `-- Runs on its own: the ${n} rules it reads, directly or through other rules,\n-- are built in below in run order.`,
    '-- Contest dates and other :parameters are set when it runs.',
    ...missing.map(d => `-- «${d.output_column} v${d.version} could not be found, so it is not built in»`),
  ].filter(Boolean).join('\n');

  const ctes = [
    `agents AS (\n  -- One row per agent from the agent-level tables\n${indent(agents)}\n)`,
    ...order.map(({ part: p }) => `${stepName(p)} AS (\n  -- ${ruleCode(p.rule_no)} · ${p.name} (v${p.version})\n${indent(readFrom(selectOf(p.compiled_sql), p.depends_on, steps, names))}\n)`),
  ];
  return `${intro}\nWITH\n${ctes.join(',\n')}\n-- The rule itself\n${readFrom(selectOf(rule.sql), rule.deps, steps, names)};`;
}

/* ---------- PySpark ---------- */

/** The snippet without its own "# RUL-… name" tag line */
const snippetOf = (py: string) => py.replace(/^#[^\n]*\n/, '');

/** Rules read at more than one version, which one PySpark `df` can't hold side by side */
function clashes(order: { part: RulePart }[]) {
  const versions = new Map<string, RulePart[]>();
  order.forEach(({ part: p }) => versions.set(p.rule_id, [...(versions.get(p.rule_id) || []), p]));
  return [...versions.values()].filter(v => v.length > 1);
}

/**
 * One PySpark script that runs on its own: it sets the dates, builds `df` from the agent-level
 * tables, adds the output of each rule read in run order, then the rule's own, and keeps the
 * rule's output in `result`. An aggregate reads only its fact table, so its result is that
 * table's totals, the same rows as its SQL.
 */
export function combinedPy(rule: Pick<OwnRule, 'output_column' | 'kind' | 'py' | 'deps'>, parts: RulePart[], catalogue: Catalogue): string {
  const { order, missing } = readsInOrder(rule.deps, parts);
  const standaloneAgg = rule.kind === 'AGGREGATE' && !order.length;
  const all = [...order.map(o => o.part.compiled_pyspark), rule.py].join('\n');
  const uses = (name: string) => new RegExp(`\\b${name}\\b`).test(all);

  const templates = [
    uses('base_metric') && 'base_metric = ""  # the metric card\'s base metric column, for example "FYP"',
    uses('derived_metric') && 'derived_metric = F.col("")  # the route\'s derived metric column (several are added together)',
    uses('milestone_value') && 'milestone_value = 0  # the route\'s milestone value, for example 398400',
  ].filter(Boolean);

  const tables = agentColumns(catalogue);
  const sel = (t: { table: string; cols: string[] }) => `spark.table("${t.table}").select(${['AGENT_CODE', ...t.cols].map(c => `"${c}"`).join(', ')})`;
  const base = tables.length
    ? `df = (\n    ${sel(tables[0])}${tables.slice(1).map(t => `\n    .join(${sel(t)}, "AGENT_CODE", "left")`).join('')}\n)`
    : 'df = spark.table("«no agent table in the catalogue»")';

  // Two versions of one rule would write the same df column, so the earlier one's readers
  // would silently get the later one's values (D-014). Stop instead.
  const stop = clashes(order).map(v => `raise ValueError("${v[0].output_column} is read at ${v.map(p => `v${p.version}`).join(' and ')}. `
    + `This script can't hold both, so republish the rules that read the older version and try again.")\n`).join('');

  const n = order.length;
  const head = `${rule.py.match(/^#[^\n]*/)?.[0] ?? '#'}
# Runs on its own: ${n === 0 ? (rule.kind === 'AGGREGATE' ? 'it reads its fact table directly.' : 'it reads the agent-level tables directly.') : n === 1 ? 'the rule it reads is built in below.' : `the ${n} rules it reads, directly or through other rules, are built in below in run order.`}
${missing.map(d => `# «${d.output_column} v${d.version} could not be found, so it is not built in»\n`).join('')}from pyspark.sql import functions as F
${stop ? `\n${stop}` : ''}
# Set these before running. The submission dates are the contest dates unless the contest sets its own.
params = {
    "contest_start_date": "",
    "contest_end_date": "",
    "submission_start_date": "",
    "submission_end_date": "",
    "as_on_date": "",
}
start = F.to_date(F.lit(params["contest_start_date"]))
end = F.to_date(F.lit(params["contest_end_date"]))
sub_start = F.to_date(F.lit(params["submission_start_date"]))
sub_end = F.to_date(F.lit(params["submission_end_date"]))
as_on = F.to_date(F.lit(params["as_on_date"]))
${templates.length ? `\n# Template slots, set where the contest uses this rule\n${templates.join('\n')}\n` : ''}${standaloneAgg ? '' : `
# One row per agent from the agent-level tables. Each rule adds one column.
${base}`}`;

  if (standaloneAgg) {
    // Keep the totals themselves rather than joining them onto every agent
    const own = snippetOf(rule.py), join = own.match(/\ndf = df\.join\((\w+), "AGENT_CODE", "left"\)\s*$/);
    if (join) return [head.trimEnd(), `# ---- The rule itself ----\n${own.slice(0, join.index)}`, `result = ${join[1]}`].join('\n\n');
  }
  const steps = order.map(({ part: p }) => `# ---- ${ruleCode(p.rule_no)} · ${p.name} (v${p.version}) ----\n${snippetOf(p.compiled_pyspark)}`);
  return [head, ...steps, `# ---- The rule itself ----\n${snippetOf(rule.py)}`, `result = df.select("AGENT_CODE", "${rule.output_column}")`].join('\n\n');
}

/* ---------- JSON ---------- */

/** The rule's stored JSON plus the definitions of every rule it reads, in run order */
export function combinedJson<T extends object>(stored: T, deps: DependsOn[], parts: RulePart[]) {
  const { order, missing } = readsInOrder(deps, parts);
  return {
    ...stored,
    reads_rules: order.map(({ part: p, stage }) => ({
      rule_id: ruleCode(p.rule_no), version: p.version, name: p.name, output_column: p.output_column, kind: p.kind,
      stage, depends_on: p.depends_on, readable_text: p.readable_text, definition: p.definition,
    })),
    ...(missing.length ? { reads_rules_missing: missing } : {}),
  };
}
