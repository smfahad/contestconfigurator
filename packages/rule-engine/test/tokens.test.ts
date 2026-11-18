import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  Scope, compileRule, elementTokens, exprTokens, groupTokens, parseCondition, parseFormula, sampleCatalogue, sampleRules, tok,
  type PublishedRule, type RuleDefinition, type Token, type TokenBody,
} from '../src/index.ts';

// The sample rules published in order, as the seed does, so later rules can read earlier ones
function library() {
  const catalogue = sampleCatalogue();
  const rules: PublishedRule[] = [];
  const samples = sampleRules().map((s, i) => {
    const rule_id = `r${i + 1}`;
    const ctx = { catalogue, rules: [...rules], ruleId: rule_id, purpose: s.purpose };
    const c = compileRule({ ...s.header, rule_no: i + 1 }, s.definition, ctx);
    rules.push({ rule_id, rule_no: i + 1, version: 1, name: s.header.name, output_column: s.header.output_column,
      kind: s.definition.kind, purpose: s.purpose, output_type: c.output_type, output_values: c.output_values, depends_on: c.depends_on.map(d => d.rule_id) });
    return { ...s, ctx, sql: c.compiled_sql, py: c.compiled_pyspark, rule_no: i + 1 };
  });
  return { catalogue, rules, samples };
}

// Writes a definition as chips and reads it back, the way switching to Chips and back does
function roundTrip(def: RuleDefinition, scope: Scope): RuleDefinition {
  const out = structuredClone(def);
  const cond = (g: any) => { const p = parseCondition(groupTokens(g), scope); assert.deepEqual(p.errors, []); return p.node!; };
  const form = (e: any) => { const p = parseFormula(exprTokens(e), scope); assert.deepEqual(p.errors, []); return p.node!; };
  if (out.kind === 'FLAG') out.condition = cond(out.condition);
  if (out.kind === 'AGGREGATE') {
    out.aggregate!.expr = form(out.aggregate!.expr);
    if (out.aggregate!.filter) out.aggregate!.filter = cond(out.aggregate!.filter);
  }
  if (out.kind === 'CALC') out.expression = form(out.expression);
  return out;
}

test('every sample rule survives chips and back with the same SQL and PySpark', () => {
  for (const s of library().samples) {
    const scope = new Scope(s.definition, s.ctx);
    const back = roundTrip(s.definition, scope);
    const c = compileRule({ ...s.header, rule_no: s.rule_no }, back, s.ctx);
    assert.deepEqual(c.issues, [], s.header.name);
    assert.equal(c.compiled_sql, s.sql, s.header.name);
    assert.equal(c.compiled_pyspark, s.py, s.header.name);
  }
});

// A small scope over the agent columns and the sample rules
function agentScope() {
  const { catalogue, rules } = library();
  const def: RuleDefinition = { schema_version: 1, kind: 'CALC', source: null, condition: null, aggregate: null, expression: null };
  return new Scope(def, { catalogue, rules, ruleId: null, purpose: 'GENERAL' });
}
const T = (...bodies: TokenBody[]): Token[] => bodies.map(tok);
const f = (name: string): TokenBody => ({ t: 'field', name });
const n = (value: number): TokenBody => ({ t: 'num', value });
const m = (fn: 'ADD' | 'SUBTRACT' | 'MULTIPLY' | 'DIVIDE'): TokenBody => ({ t: 'math', fn });
const p = (open: boolean): TokenBody => ({ t: 'paren', open });

test('multiply binds tighter than add, and brackets change that', () => {
  const scope = agentScope();
  const a = parseFormula(T(f('PART_A_WITH_REPRICING'), m('ADD'), f('PART_B_WITH_REPRICING'), m('MULTIPLY'), n(2)), scope).node as any;
  assert.equal(a.fn, 'ADD');
  assert.equal(a.args[1].fn, 'MULTIPLY');
  const b = parseFormula(T(p(true), f('PART_A_WITH_REPRICING'), m('ADD'), f('PART_B_WITH_REPRICING'), p(false), m('MULTIPLY'), n(2)), scope).node as any;
  assert.equal(b.fn, 'MULTIPLY');
  assert.equal(b.args[0].fn, 'ADD');
  // Writing it back keeps the brackets only where they're needed
  assert.equal(exprTokens(b).filter(t => t.t === 'paren').length, 2);
  assert.equal(exprTokens(a).filter(t => t.t === 'paren').length, 0);
});

test('AND binds tighter than OR, and NOT ( … OR … ) is a "none of" group', () => {
  const scope = agentScope();
  const g = parseCondition(T(
    f('APPOINTMENT_DATE'), { t: 'cmp', op: 'IS_NULL' }, { t: 'logic', op: 'OR' },
    f('AGENT_NAME'), { t: 'cmp', op: 'IS_NULL' }, { t: 'logic', op: 'AND' }, f('AGENT_CODE'), { t: 'cmp', op: 'IS_NULL' },
  ), scope).node!;
  assert.equal(g.mode, 'ANY');
  assert.equal((g.children[1] as any).mode, 'ALL');
  const none = parseCondition(T({ t: 'logic', op: 'NOT' }, p(true),
    f('AGENT_NAME'), { t: 'cmp', op: 'IS_NULL' }, { t: 'logic', op: 'OR' }, f('AGENT_CODE'), { t: 'cmp', op: 'IS_NULL' }, p(false)), scope).node!;
  assert.equal(none.mode, 'NONE');
  assert.equal(none.children.length, 2);
});

test('empty slots parse to empty parts that validation reports, so drafts can still be saved', () => {
  const scope = agentScope();
  const r = parseFormula(elementTokens({ k: 'fn', fn: 'LEAST' }), scope);
  assert.deepEqual(r.errors, []);
  assert.deepEqual((r.node as any).args.map((a: any) => a.type), ['empty', 'empty']);
  const c = parseCondition(T(f('APPOINTMENT_DATE'), { t: 'cmp', op: 'GTE' }, { t: 'hole' }), scope);
  assert.deepEqual(c.errors, []);
  assert.equal((c.node!.children[0] as any).value.value, '');
});

test('mistakes come back as plain messages on the chip at fault', () => {
  const scope = agentScope();
  const err = (r: { errors: { msg: string; tokenId?: string }[] }) => r.errors[0]?.msg;
  const open = tok(p(true));
  const r1 = parseCondition([open, ...T(f('AGENT_NAME'), { t: 'cmp', op: 'IS_NULL' })], scope);
  assert.match(err(r1), /every \( needs a \)/);
  assert.equal(r1.node, null);
  assert.match(err(parseCondition(T(f('AGENT_NAME')), scope)), /Add an operator after Agent name/);
  assert.match(err(parseCondition(T(f('APPOINTMENT_DATE'), { t: 'cmp', op: 'CONTAINS' }, { t: 'text', value: 'x' }), scope)), /CONTAINS can't be used with Appointment date/);
  assert.match(err(parseCondition(T(f('APPOINTMENT_DATE'), { t: 'cmp', op: 'GT' }, n(5)), scope)), /compare it with a Calendar date/);
  assert.match(err(parseCondition(T(f('APPOINTMENT_DATE'), { t: 'cmp', op: 'BETWEEN' }, { t: 'date', value: '2026-01-01' }, { t: 'date', value: '2026-02-01' }), scope)), /BETWEEN needs AND/);
  assert.match(err(parseCondition(T({ t: 'logic', op: 'AND' }, f('AGENT_NAME'), { t: 'cmp', op: 'IS_NULL' }), scope)), /starts with a column/);
  assert.match(err(parseFormula(T({ t: 'fn', fn: 'LEAST' }, p(true), n(1), p(false)), scope)), /takes 2 parts/);
  assert.match(err(parseFormula(T({ t: 'kw', kw: 'CASE' }, { t: 'kw', kw: 'WHEN' }, f('AGENT_NAME'), { t: 'cmp', op: 'IS_NULL' }, { t: 'kw', kw: 'THEN' }, n(1), { t: 'kw', kw: 'END' }), scope)), /Add OTHERWISE before END/);
  assert.match(err(parseFormula(T(f('APPOINTMENT_DATE'), m('ADD'), n(1)), scope)), /works on numbers, not date/);
  assert.match(err(parseFormula(T(n(1), n(2)), scope)), /Number doesn't fit here/);
});

test('a CASE written as chips becomes an If / then', () => {
  const scope = agentScope();
  const r = parseFormula(T({ t: 'kw', kw: 'CASE' }, { t: 'kw', kw: 'WHEN' }, f('PART_A_WITH_REPRICING'), { t: 'cmp', op: 'GTE' }, n(100),
    { t: 'kw', kw: 'THEN' }, { t: 'text', value: 'HIGH' }, { t: 'kw', kw: 'ELSE' }, { t: 'text', value: 'LOW' }, { t: 'kw', kw: 'END' }), scope);
  assert.deepEqual(r.errors, []);
  const e = r.node as any;
  assert.equal(e.type, 'case');
  assert.equal(e.whens.length, 1);
  assert.equal(e.whens[0].when.children[0].operator, 'GTE');
  assert.equal(e.else.value, 'LOW');
});
