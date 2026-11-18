import { AGENT_TABLE } from './compile.ts';
import { ruleCode } from './model.ts';
import type { Catalogue, DependsOn } from './types.ts';

/*
 * One Spark SQL query that runs a rule on its own. Each rule it reads, and each rule those
 * read, becomes a step in a WITH list, in run order. The steps are the stored compiled_sql of
 * the exact versions pinned in depends_on, so the query matches what was published.
 */

/** A published version that the combined query may need */
export interface SqlPart {
  rule_id: string;
  rule_no: number;
  name: string;
  version: number;
  output_column: string;
  compiled_sql: string;
  depends_on: DependsOn[];
}

const key = (d: { rule_id: string; version: number }) => `${d.rule_id}@${d.version}`;
const stepName = (p: SqlPart) => `rul_${String(p.rule_no).padStart(3, '0')}_v${p.version}`;
const indent = (s: string) => s.split('\n').map(l => (l ? `  ${l}` : l)).join('\n');

/** The SELECT without its leading comment lines and closing semicolon */
const selectOf = (sql: string) => sql.replace(/^(--[^\n]*\n)+/, '').trim().replace(/;$/, '');

/** Points a rule's FROM at the agent rows plus the outputs of the rules it reads */
function readFrom(sql: string, deps: DependsOn[], steps: Map<string, SqlPart>) {
  const joins = deps.map(d => steps.get(key(d))).filter((p): p is SqlPart => !!p)
    .map(p => `\nLEFT JOIN ${stepName(p)} USING (AGENT_CODE)`).join('');
  return sql.replace(new RegExp(`^FROM ${AGENT_TABLE}$`, 'm'), `FROM agents${joins}`);
}

/** Every version read, directly or not, by stage (as D-005) and then rule number, each once */
function runOrder(deps: DependsOn[], parts: Map<string, SqlPart>) {
  const stage = new Map<string, number>(), missing: DependsOn[] = [];
  const visit = (d: DependsOn): number => {
    const k = key(d);
    if (stage.has(k)) return stage.get(k)!;
    const p = parts.get(k);
    if (!p) { stage.set(k, 0); missing.push(d); return 0; }
    stage.set(k, 0); // published versions can't be circular, but never loop
    const s = 1 + Math.max(0, ...p.depends_on.map(visit));
    stage.set(k, s);
    return s;
  };
  deps.forEach(visit);
  const order = [...stage.keys()].map(k => parts.get(k)).filter((p): p is SqlPart => !!p)
    .sort((a, b) => stage.get(key(a))! - stage.get(key(b))! || a.rule_no - b.rule_no || a.version - b.version);
  return { order, missing };
}

/**
 * The rule's query with every rule it reads built in. A rule that reads no other rules is
 * returned as it is. `sql` and `deps` are the rule's own compiled_sql and depends_on.
 */
export function combinedSql(rule: { sql: string; deps: DependsOn[] }, parts: SqlPart[], catalogue: Catalogue): string {
  if (!rule.deps.length) return rule.sql;
  const byKey = new Map(parts.map(p => [key(p), p]));
  const { order, missing } = runOrder(rule.deps, byKey);
  const steps = new Map(order.map(p => [key(p), p]));

  const agentTables = catalogue.tables.filter(t => t.role === 'AGENT');
  const [first, ...rest] = agentTables;
  const agents = first
    ? `SELECT *\nFROM ${first.physical_name}${rest.map(t => `\nLEFT JOIN ${t.physical_name} USING (AGENT_CODE)`).join('')}`
    : 'SELECT * FROM «no agent table in the catalogue»';

  const head = rule.sql.match(/^(--[^\n]*\n)+/)?.[0].trim() ?? '';
  const n = order.length;
  const intro = [
    head,
    n === 1 ? '-- Runs on its own: the rule it reads is built in below.'
      : `-- Runs on its own: the ${n} rules it reads, directly or through other rules,\n-- are built in below in run order.`,
    '-- Contest dates and other :parameters are set when it runs.',
    ...missing.map(d => `-- «${d.output_column} v${d.version} could not be found, so it is not built in»`),
  ].filter(Boolean).join('\n');

  const ctes = [
    `agents AS (\n  -- One row per agent from the agent-level tables\n${indent(agents)}\n)`,
    ...order.map(p => `${stepName(p)} AS (\n  -- ${ruleCode(p.rule_no)} · ${p.name} (v${p.version})\n${indent(readFrom(selectOf(p.compiled_sql), p.depends_on, steps))}\n)`),
  ];
  return `${intro}\nWITH\n${ctes.join(',\n')}\n-- The rule itself\n${readFrom(selectOf(rule.sql), rule.deps, steps)};`;
}
