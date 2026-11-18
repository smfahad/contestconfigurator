import { test } from 'node:test';
import assert from 'node:assert/strict';
import { combinedSql, compileRule, sampleCatalogue, sampleRules, type PublishedRule, type SqlPart } from '../src/index.ts';

// Publishes the sample rules in order, as the seed does, keeping each version's SQL and pins
function publishAll() {
  const catalogue = sampleCatalogue();
  const published: PublishedRule[] = [];
  const parts: SqlPart[] = [];
  sampleRules().forEach((s, i) => {
    const rule_id = `r${i + 1}`;
    const c = compileRule({ ...s.header, rule_no: i + 1 }, s.definition, { catalogue, rules: published, ruleId: rule_id, purpose: s.purpose });
    published.push({ rule_id, rule_no: i + 1, version: 1, name: s.header.name, output_column: s.header.output_column,
      kind: s.definition.kind, purpose: s.purpose, output_type: c.output_type, output_values: c.output_values, depends_on: c.depends_on.map(d => d.rule_id) });
    parts.push({ rule_id, rule_no: i + 1, name: s.header.name, version: 1, output_column: s.header.output_column, compiled_sql: c.compiled_sql, depends_on: c.depends_on });
  });
  return { catalogue, parts };
}
const steps = (sql: string) => [...sql.matchAll(/^(rul_\d{3}_v\d+) AS \($/gm)].map(m => m[1]);

test('a rule that reads no other rules is left as it is', () => {
  const { catalogue, parts } = publishAll();
  assert.equal(combinedSql({ sql: parts[0].compiled_sql, deps: [] }, parts, catalogue), parts[0].compiled_sql);
});

test('every rule read, directly or not, is built in once, before the rules that read it', () => {
  const { catalogue, parts } = publishAll();
  const last = parts[17];
  const sql = combinedSql({ sql: last.compiled_sql, deps: last.depends_on }, parts, catalogue);
  assert.doesNotMatch(sql, /contest_agent_table/);
  // Everything the rule reads, all the way down
  const want = new Set<string>();
  const walk = (p: SqlPart) => p.depends_on.forEach(d => { const q = parts.find(x => x.rule_id === d.rule_id)!; want.add(`rul_${String(q.rule_no).padStart(3, '0')}_v1`); walk(q); });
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
