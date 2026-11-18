import { test } from 'node:test';
import assert from 'node:assert/strict';
import { combinedJson, combinedPy, combinedSql, compileRule, sampleCatalogue, sampleRules, type PublishedRule, type RulePart } from '../src/index.ts';

// Publishes the sample rules in order, as the seed does, keeping each version's SQL and pins
function publishAll() {
  const catalogue = sampleCatalogue();
  const published: PublishedRule[] = [];
  const parts: RulePart[] = [];
  sampleRules().forEach((s, i) => {
    const rule_id = `r${i + 1}`;
    const c = compileRule({ ...s.header, rule_no: i + 1 }, s.definition, { catalogue, rules: published, ruleId: rule_id, purpose: s.purpose });
    published.push({ rule_id, rule_no: i + 1, version: 1, name: s.header.name, output_column: s.header.output_column,
      kind: s.definition.kind, purpose: s.purpose, output_type: c.output_type, output_values: c.output_values, depends_on: c.depends_on.map(d => d.rule_id) });
    parts.push({ rule_id, rule_no: i + 1, name: s.header.name, version: 1, output_column: s.header.output_column, kind: s.definition.kind,
      definition: c.definition, readable_text: c.readable_text, compiled_sql: c.compiled_sql, compiled_pyspark: c.compiled_pyspark, depends_on: c.depends_on });
  });
  return { catalogue, parts };
}
const steps = (sql: string) => [...sql.matchAll(/^(rul_\d{3}_v\d+) AS \($/gm)].map(m => m[1]);

test('an aggregate reads its fact table directly, so its SQL is left as it is', () => {
  const { catalogue, parts } = publishAll();
  const agg = parts.find(p => p.kind === 'AGGREGATE')!;
  assert.equal(combinedSql({ sql: agg.compiled_sql, deps: [] }, parts, catalogue), agg.compiled_sql);
});

test('a rule that reads no other rules still reads the real agent tables, not contest_agent_table', () => {
  const { catalogue, parts } = publishAll();
  const flag = parts.find(p => p.kind === 'FLAG' && !p.depends_on.length)!;
  const sql = combinedSql({ sql: flag.compiled_sql, deps: [] }, parts, catalogue);
  assert.doesNotMatch(sql, /contest_agent_table/);
  assert.match(sql, /^agents AS \($/m);
  assert.match(sql, /FROM agents;$/);
});

test('every rule read, directly or not, is built in once, before the rules that read it', () => {
  const { catalogue, parts } = publishAll();
  const last = parts[17];
  const sql = combinedSql({ sql: last.compiled_sql, deps: last.depends_on }, parts, catalogue);
  assert.doesNotMatch(sql, /contest_agent_table/);
  // Everything the rule reads, all the way down
  const want = new Set<string>();
  const walk = (p: RulePart) => p.depends_on.forEach(d => { const q = parts.find(x => x.rule_id === d.rule_id)!; want.add(`rul_${String(q.rule_no).padStart(3, '0')}_v1`); walk(q); });
  walk(last);
  const got = steps(sql);
  assert.deepEqual([...got].sort(), [...want].sort());
  assert.equal(new Set(got).size, got.length);
  for (const p of parts) for (const d of p.depends_on) {
    const a = got.indexOf(`rul_${String(p.rule_no).padStart(3, '0')}_v1`), b = got.indexOf(`rul_${String(parts.find(x => x.rule_id === d.rule_id)!.rule_no).padStart(3, '0')}_v1`);
    if (a >= 0) assert.ok(b >= 0 && b < a, `${p.output_column} runs after ${d.output_column}`);
  }
  // The rule itself reads the agent rows and the rules it reads directly
  const tail = sql.slice(sql.indexOf('-- The rule itself'));
  for (const d of last.depends_on) assert.match(tail, new RegExp(`LEFT JOIN rul_\\d{3}_v1 USING \\(AGENT_CODE\\)`));
  assert.match(tail, /FROM agents\n/);
  assert.ok(sql.trim().endsWith(';'));
});

test('the agent rows come from every agent-level table', () => {
  const { catalogue, parts } = publishAll();
  const r = parts.find(p => p.depends_on.length)!;
  const sql = combinedSql({ sql: r.compiled_sql, deps: r.depends_on }, parts, catalogue);
  for (const t of catalogue.tables.filter(x => x.role === 'AGENT')) assert.ok(sql.includes(t.physical_name), t.physical_name);
});

test('a version that cannot be found is called out, not silently dropped', () => {
  const { catalogue, parts } = publishAll();
  const r = parts.find(p => p.depends_on.length)!;
  const sql = combinedSql({ sql: r.compiled_sql, deps: [...r.depends_on, { rule_id: 'gone', version: 3, output_column: 'GONE_RULE' }] }, parts, catalogue);
  assert.match(sql, /-- «GONE_RULE v3 could not be found, so it is not built in»/);
});

test('the PySpark script sets the dates, builds df and adds every rule read before the rule itself', () => {
  const { catalogue, parts } = publishAll();
  const last = parts[17];
  const py = combinedPy({ output_column: last.output_column, kind: last.kind, py: last.compiled_pyspark, deps: last.depends_on }, parts, catalogue);
  assert.match(py, /^from pyspark\.sql import functions as F$/m);
  assert.match(py, /^start = F\.to_date/m);
  assert.match(py, /^df = \(\n {4}spark\.table\("gold\.contest\.agent_fact"\)\.select\("AGENT_CODE"/m);
  const at = (col: string) => py.indexOf(`"${col}"`);
  for (const p of parts) for (const d of p.depends_on)
    if (py.includes(`(v1) ----\n`) && at(p.output_column) >= 0 && at(d.output_column) >= 0) assert.ok(at(d.output_column) < at(p.output_column), `${d.output_column} before ${p.output_column}`);
  assert.ok(py.indexOf('# ---- The rule itself ----') > py.lastIndexOf('(v1) ----'));
  assert.match(py, new RegExp(`result = df\\.select\\("AGENT_CODE", "${last.output_column}"\\)$`));
});

test('template slots are declared at the top of the PySpark script', () => {
  const { catalogue, parts } = publishAll();
  const tpl = parts.find(p => p.compiled_pyspark.includes('base_metric'));
  if (!tpl) return;
  const py = combinedPy({ output_column: tpl.output_column, kind: tpl.kind, py: tpl.compiled_pyspark, deps: tpl.depends_on }, parts, catalogue);
  assert.match(py, /^base_metric = ""/m);
});

test('the JSON adds the definition of every rule read, with its stage', () => {
  const { parts } = publishAll();
  const last = parts[17];
  const j = combinedJson({ rule_id: 'RUL-018' }, last.depends_on, parts);
  assert.equal(j.rule_id, 'RUL-018');
  assert.ok(j.reads_rules.length >= last.depends_on.length);
  assert.ok(j.reads_rules.every(r => r.definition && r.stage >= 1));
  const stages = j.reads_rules.map(r => r.stage);
  assert.deepEqual(stages, [...stages].sort((a, b) => a - b));
});

test('an aggregate on its own keeps its totals, as its SQL does, rather than joining them to every agent', () => {
  const { catalogue, parts } = publishAll();
  const agg = parts.find(p => p.kind === 'AGGREGATE' && !p.compiled_pyspark.includes('base_metric'))!;
  const py = combinedPy({ output_column: agg.output_column, kind: agg.kind, py: agg.compiled_pyspark, deps: [] }, parts, catalogue);
  assert.match(py, /reads its fact table directly/);
  assert.match(py, /^from pyspark\.sql import functions as F$/m);
  assert.doesNotMatch(py, /^df = /m);
  assert.match(py, new RegExp(`\\nresult = ${agg.output_column.toLowerCase()}$`));
});

test('two versions of one rule are separate SQL steps, and stop the PySpark script', () => {
  const { catalogue, parts } = publishAll();
  // NON_ROOKIE v1 is read by MINIMUM_TPC; a later v2 is read by a new rule alongside MINIMUM_TPC
  const x1 = parts.find(p => p.output_column === 'NON_ROOKIE')!;
  const x2 = { ...x1, version: 2, compiled_sql: x1.compiled_sql.replace("'2025-10-01'", "'2025-07-01'") };
  const a = parts.find(p => p.output_column === 'MINIMUM_TPC')!;
  const deps = [{ rule_id: a.rule_id, version: 1, output_column: a.output_column }, { rule_id: x2.rule_id, version: 2, output_column: x2.output_column }];
  const all = [...parts, x2];
  const sql = combinedSql({ sql: parts[17].compiled_sql, deps }, all, catalogue);
  assert.match(sql, /^rul_002_v1 AS \($/m);
  assert.match(sql, /^rul_002_v2 AS \($/m);
  const minTpc = sql.slice(sql.indexOf('rul_008_v1 AS ('), sql.indexOf('\n)', sql.indexOf('rul_008_v1 AS (')));
  assert.match(minTpc, /LEFT JOIN rul_002_v1 USING/);
  assert.doesNotMatch(minTpc, /rul_002_v2/);
  const py = combinedPy({ output_column: 'NEW_RULE', kind: 'FLAG', py: parts[17].compiled_pyspark, deps }, all, catalogue);
  assert.match(py, /^raise ValueError\("NON_ROOKIE is read at v1 and v2\./m);
});
