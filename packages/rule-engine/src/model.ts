import { AGGS, COMPARE_OPS, FUNCS, PURPOSES, TYPE_LABEL, mapT } from './registry.ts';
import type {
  Anchor, Catalogue, Compare, CondNode, CondValue, Condition, DependsOn, Expr, Field, Group, GroupMode, Issue,
  PublishedRule, Purpose, Rank, RankOrder, RuleDefinition, RuleHeader, RuleKind, Rollup, ValueType,
} from './types.ts';

/* ---------- Small helpers ---------- */
export const isNil = (v: unknown): v is null | undefined | '' =>
  v === null || v === undefined || v === '' || (typeof v === 'number' && Number.isNaN(v));
export const ruleCode = (no?: number | null) => (no ? `RUL-${String(no).padStart(3, '0')}` : 'New rule');
export const YN = [{ value: 'Y', label: 'Yes' }, { value: 'N', label: 'No' }];
export const OUTPUT_PATTERN = /^[A-Z][A-Z0-9_]*$/;
/** Rankings use a window (D-068); only scripts that have one import it, so other scripts stay as they were */
export const usesWindow = (code: string[]) => code.some(c => /\bWindow\./.test(c));

// Node ids only need to be unique inside one rule; random ones survive save and reload.
export const nid = () => Math.random().toString(36).slice(2, 10);

/* ---------- Factories ---------- */
export const G = (mode: GroupMode, children: CondNode[]): Group => ({ id: nid(), type: 'group', mode, children });
export const C = (field = '', operator = '', value: CondValue | null = null): Condition => ({ id: nid(), type: 'condition', field, operator, value });
export const lit = (value: any): CondValue => ({ type: 'literal', value });
/** A formula condition: two formulas compared (D-061) */
export const K = (left: Expr = X(), operator = 'GTE', right: Expr = X()): Compare => ({ id: nid(), type: 'compare', left, operator, right });
export const X = (): Expr => ({ id: nid(), type: 'empty' });
export const fld = (field: string): Expr => ({ id: nid(), type: 'field', field });
export const nlit = (value: number | null): Expr => ({ id: nid(), type: 'literal', kind: 'NUMBER', value });
export const tlit = (value: string): Expr => ({ id: nid(), type: 'literal', kind: 'TEXT', value });
export const call = (fn: string, args: Expr[], extra: { dp?: number } = {}): Expr => ({ id: nid(), type: 'call', fn, args, ...extra });
export const kase = (whens: [Group, Expr][], els: Expr): Expr =>
  ({ id: nid(), type: 'case', whens: whens.map(([when, then]) => ({ id: nid(), when, then })), else: els });

export const rankOrder = (expr: Expr = X(), dir: RankOrder['dir'] = 'DESC'): RankOrder => ({ id: nid(), expr, dir });
export const emptyRank = (): Rank => ({ among: null, partition: null, order: [rankOrder()] });
export const emptyRollup = (): Rollup => ({ fn: 'SUM', by: '', expr: X(), filter: null });

export function emptyDefinition(kind: RuleKind = 'FLAG', source: string | null = null): RuleDefinition {
  return {
    schema_version: 1, kind, source,
    condition: G('ALL', [C()]),
    aggregate: { fn: 'SUM', expr: X(), filter: null },
    expression: X(),
    rank: emptyRank(),
    rollup: emptyRollup(),
  };
}
/** The editor keeps every part so switching type and back loses nothing */
export function withAllParts(def: RuleDefinition): RuleDefinition {
  const e = emptyDefinition(def.kind, def.source);
  return { ...e, ...def, condition: def.condition || e.condition, aggregate: def.aggregate || e.aggregate, expression: def.expression || e.expression,
    rank: def.rank || e.rank, rollup: def.rollup || e.rollup };
}
/** What gets published: only the part the rule type uses. The older types keep exactly their old keys, so their hashes don't change. */
export function normalise(def: RuleDefinition): RuleDefinition {
  const out: RuleDefinition = {
    schema_version: 1, kind: def.kind,
    source: def.kind === 'AGGREGATE' ? def.source : null,
    condition: def.kind === 'FLAG' ? def.condition : null,
    aggregate: def.kind === 'AGGREGATE' ? def.aggregate : null,
    expression: def.kind === 'CALC' ? def.expression : null,
  };
  if (def.kind === 'RANK') out.rank = def.rank ?? null;
  if (def.kind === 'ROLLUP') out.rollup = def.rollup ?? null;
  return out;
}

/* ---------- Tree walking ---------- */
export function walk(n: CondNode, fn: (n: CondNode, parent?: Group) => void, parent?: Group) {
  fn(n, parent);
  if (n.type === 'group') n.children.forEach(c => walk(c, fn, n));
}
export function walkExpr(e: Expr | null | undefined, fn: (e: Expr) => void) {
  if (!e) return;
  fn(e);
  if (e.type === 'call') e.args.forEach(a => walkExpr(a, fn));
  if (e.type === 'case') { e.whens.forEach(w => walkExpr(w.then, fn)); walkExpr(e.else, fn); }
}
export const exprRoots = (d: RuleDefinition): Expr[] =>
  d.kind === 'AGGREGATE' ? [d.aggregate!.expr] : d.kind === 'CALC' ? [d.expression!]
    : d.kind === 'RANK' ? (d.rank?.order ?? []).map(o => o.expr) : d.kind === 'ROLLUP' ? (d.rollup ? [d.rollup.expr] : []) : [];
function caseGroupsOf(e: Expr) {
  const out: Group[] = [];
  walkExpr(e, x => { if (x.type === 'case') x.whens.forEach(w => out.push(w.when)); });
  return out;
}
/** Every condition group in the rule, including the ones inside If / then */
export function roots(d: RuleDefinition): Group[] {
  if (d.kind === 'FLAG') return [d.condition!];
  const gs = exprRoots(d).flatMap(caseGroupsOf);
  if (d.kind === 'AGGREGATE' && d.aggregate!.filter) gs.unshift(d.aggregate!.filter);
  if (d.kind === 'RANK' && d.rank?.among) gs.unshift(d.rank.among);
  if (d.kind === 'ROLLUP' && d.rollup?.filter) gs.unshift(d.rollup.filter);
  return gs;
}
export function findNode(d: RuleDefinition, id: string) {
  let hit: { n: CondNode; p?: Group } | null = null;
  roots(d).forEach(g => walk(g, (n, p) => { if (n.id === id) hit = { n, p }; }));
  return hit as { n: CondNode; p?: Group } | null;
}
/** Both sides of every formula condition in the rule */
export function compareExprs(d: RuleDefinition): Expr[] {
  const out: Expr[] = [];
  roots(d).forEach(g => walk(g, n => { if (n.type === 'compare') out.push(n.left, n.right); }));
  return out;
}
export function findExpr(d: RuleDefinition, id: string) {
  let hit: Expr | null = null;
  [...exprRoots(d), ...compareExprs(d)].forEach(e => walkExpr(e, x => { if (x.id === id) hit = x; }));
  return hit as Expr | null;
}
/** Column and output names the rule reads */
export function refsOf(d: RuleDefinition) {
  const out = new Set<string>();
  roots(d).forEach(g => walk(g, n => {
    if (n.type !== 'condition') return;
    if (n.field) out.add(n.field);
    if (n.value && n.value.type === 'field' && n.value.field) out.add(n.value.field);
  }));
  // Formula conditions read columns too, so the rules they read are pinned and built in
  [...exprRoots(d), ...compareExprs(d)].forEach(e => walkExpr(e, x => { if (x.type === 'field') out.add(x.field); }));
  // The ranking's partition (a region, which may be another rule's output) and the team total's grouping column
  if (d.kind === 'RANK' && d.rank?.partition) out.add(d.rank.partition);
  if (d.kind === 'ROLLUP' && d.rollup?.by) out.add(d.rollup.by);
  return out;
}

/* ---------- Scope: the fields a rule may use ---------- */
export interface ScopeContext {
  catalogue: Catalogue;
  /** Latest published version of every library rule */
  rules: PublishedRule[];
  /** The rule being edited, so it and the rules that use it are left out */
  ruleId?: string | null;
  /** The rule's purpose, which decides what it must give */
  purpose?: Purpose | null;
}

export function ruleOutputField(r: PublishedRule): Field {
  const f = { name: r.output_column, label: r.output_column, ruleId: r.rule_id, description: `Output of ${ruleCode(r.rule_no)} ${r.name} (v${r.version})` };
  if (r.output_type === 'FLAG') return { ...f, type: 'ENUM', values: YN };
  if (r.output_type === 'TEXT')
    return r.output_values.length ? { ...f, type: 'ENUM', values: r.output_values.map(v => ({ value: v, label: v })) } : { ...f, type: 'STRING' };
  return { ...f, type: r.output_type || 'NUMBER' };
}

/** Rules that read this one, directly or through other rules */
export function dependentsOf(id: string, rules: { rule_id: string; depends_on: string[] }[]) {
  const out = new Set<string>();
  let frontier = [id];
  while (frontier.length) {
    const next: string[] = [];
    for (const r of rules) {
      if (out.has(r.rule_id) || r.rule_id === id) continue;
      if (r.depends_on.some(d => frontier.includes(d))) { out.add(r.rule_id); next.push(r.rule_id); }
    }
    frontier = next;
  }
  return out;
}

export class Scope {
  fields: Field[];
  private by: Map<string, Field>;
  constructor(def: RuleDefinition, readonly ctx: ScopeContext) {
    this.fields = scopeFields(def, ctx);
    this.by = new Map(this.fields.map(f => [f.name, f]));
  }
  fd(name: string | null | undefined) { return (name && this.by.get(name)) || null; }
}

function scopeFields(def: RuleDefinition, ctx: ScopeContext): Field[] {
  const { catalogue, rules, ruleId } = ctx;
  if (def.kind === 'AGGREGATE') {
    const t = catalogue.tables.find(x => x.code === def.source);
    return t ? t.fields.map(f => ({ ...f, group: `${t.label} columns` })) : [];
  }
  const blocked = ruleId ? dependentsOf(ruleId, rules) : new Set<string>();
  if (ruleId) blocked.add(ruleId);
  const seen = new Set<string>();
  const agentCols = catalogue.tables.filter(t => t.role === 'AGENT').flatMap(t =>
    t.fields.filter(f => !seen.has(f.name) && seen.add(f.name)).map(f => ({ ...f, group: t.label })));
  const outs = rules.filter(r => !blocked.has(r.rule_id) && !seen.has(r.output_column))
    .sort((a, b) => a.rule_no - b.rule_no)
    .map(r => ({ ...ruleOutputField(r), group: 'Outputs of other rules' }));
  return [...agentCols, ...outs];
}

/* ---------- Types ---------- */
export function inferType(e: Expr | null | undefined, scope: Scope): ValueType | null {
  if (!e) return null;
  switch (e.type) {
    case 'field': { const f = scope.fd(e.field); return f ? mapT(f.type) : null; }
    case 'literal': return e.kind;
    case 'param': return 'DATE';
    case 'call': {
      const s = FUNCS[e.fn];
      if (!s) return null;
      return s.returns === 'T' ? (e.args.map(a => inferType(a, scope)).find(Boolean) || null) : s.returns;
    }
    case 'case': return [...e.whens.map(w => inferType(w.then, scope)), inferType(e.else, scope)].find(Boolean) || null;
  }
  return null;
}
export function outputType(d: RuleDefinition, scope: Scope): ValueType | null {
  if (d.kind === 'FLAG') return 'FLAG';
  if (d.kind === 'AGGREGATE' || d.kind === 'ROLLUP') {
    const a = d.kind === 'AGGREGATE' ? d.aggregate! : d.rollup!;
    return a.fn === 'MIN' || a.fn === 'MAX' ? (inferType(a.expr, scope) || 'NUMBER') : 'NUMBER';
  }
  if (d.kind === 'RANK') return 'NUMBER';
  return inferType(d.expression, scope);
}
/** An If / then that only returns fixed text becomes a pick list of those values in later rules */
export function outputValues(d: RuleDefinition, scope: Scope): string[] {
  const t = outputType(d, scope);
  if (t === 'FLAG') return ['Y', 'N'];
  const e = d.expression;
  if (t !== 'TEXT' || d.kind !== 'CALC' || !e || e.type !== 'case') return [];
  const vals: string[] = [];
  for (const x of [...e.whens.map(w => w.then), e.else]) {
    if (x.type !== 'literal' || isNil(x.value)) return [];
    if (!vals.includes(String(x.value))) vals.push(String(x.value));
  }
  return vals;
}

/* ---------- Condition values ---------- */
export type Shape = 'none' | 'period' | 'list' | 'range' | 'window' | 'single';
export function shape(op: string): Shape {
  if (op === 'IS_NULL' || op === 'IS_NOT_NULL') return 'none';
  if (op === 'IN_CONTEST_PERIOD' || op === 'IN_SUBMISSION_PERIOD') return 'period';
  if (op === 'IN' || op === 'NOT_IN') return 'list';
  if (op === 'BETWEEN') return 'range';
  if (op === 'WITHIN') return 'window';
  return 'single';
}
export function defaultValue(f: Field, op: string): CondValue | null {
  const s = shape(op);
  if (s === 'none' || s === 'period') return null;
  if (s === 'list') return lit([]);
  if (s === 'range') return lit(f.type === 'DATE' ? ['', ''] : [null, null]);
  if (s === 'window') return { type: 'window', amount: 12, unit: 'months', anchor: 'contest.start_date' };
  if (f.type === 'NUMBER') return lit(null);
  return lit('');
}
export function valueComplete(c: Condition, scope: Scope) {
  const v = c.value, s = shape(c.operator);
  if (s === 'none' || s === 'period') return true;
  if (!v) return false;
  if (v.type === 'window') return Number.isFinite(v.amount) && (v.amount as number) > 0;
  if (v.type === 'relative_date') return Number.isFinite(v.amount) && (v.amount as number) >= 0;
  if (v.type === 'field') return !!scope.fd(v.field);
  if (s === 'list') return Array.isArray(v.value) && v.value.length > 0;
  if (s === 'range') return Array.isArray(v.value) && v.value.every(x => !isNil(x));
  return !isNil(v.value as any);
}

/* ---------- Validation ---------- */
export interface ValidateOptions {
  /** Names already used by other rules' outputs or catalogue columns */
  takenOutputs?: Set<string>;
  sourceExists?: boolean;
  purpose?: Purpose | null;
}
export function collectIssues(h: RuleHeader, d: RuleDefinition, scope: Scope, opts: ValidateOptions = {}): Issue[] {
  const out: Issue[] = [];
  if (!h.name.trim()) out.push({ msg: 'Add a rule name' });
  if (!h.output_column) out.push({ msg: 'Add an output column' });
  else if (!OUTPUT_PATTERN.test(h.output_column)) out.push({ msg: 'Output column: use capital letters, numbers and underscores, starting with a letter' });
  else if (opts.takenOutputs?.has(h.output_column)) out.push({ msg: `${h.output_column} is already used by another rule or column` });

  const checkCond = (c: Condition) => {
    const f = scope.fd(c.field);
    if (!f) return void out.push({ nodeId: c.id, builder: true, msg: c.field ? `${c.field} isn't available in this rule` : 'Choose a field' });
    if (!valueComplete(c, scope)) return void out.push({ nodeId: c.id, builder: true, msg: `${f.label}: add a value` });
    const v = c.value;
    if (shape(c.operator) === 'range' && v && v.type === 'literal' && Array.isArray(v.value) && (v.value[0] as any) > (v.value[1] as any))
      out.push({ nodeId: c.id, builder: true, msg: `${f.label}: the first value must be the lower one` });
  };
  const checkCompare = (c: Compare) => {
    let empties = 0, cases = 0;
    for (const side of [c.left, c.right]) walkExpr(side, x => {
      if (x.type === 'empty' || (x.type === 'literal' && isNil(x.value))) empties++;
      if (x.type === 'case') cases++;
      if (x.type === 'field' && !scope.fd(x.field)) out.push({ nodeId: c.id, builder: true, msg: `${x.field} isn't available in this rule` });
      if (x.type === 'call' && !FUNCS[x.fn]) out.push({ nodeId: c.id, builder: true, msg: `Unknown function ${x.fn}` });
    });
    if (empties) out.push({ nodeId: c.id, builder: true, msg: `Formula condition: fill ${empties} empty slot${empties === 1 ? '' : 's'}` });
    if (cases) out.push({ nodeId: c.id, builder: true, msg: "Formula condition: If / then can't go inside it" });
    if (!(COMPARE_OPS as readonly string[]).includes(c.operator)) out.push({ nodeId: c.id, builder: true, msg: 'Formula condition: choose how to compare' });
    const bad = [c.left, c.right].map(x => inferType(x, scope)).find(t => t && t !== 'NUMBER');
    if (bad) out.push({ nodeId: c.id, builder: true, msg: `Formula condition: both sides must be numbers, not ${TYPE_LABEL[bad].toLowerCase()}` });
  };
  const checkGroup = (g: Group) => {
    if (!g.children.length) out.push({ nodeId: g.id, builder: true, msg: 'A group has no conditions' });
    g.children.forEach(c => (c.type === 'group' ? checkGroup(c) : c.type === 'compare' ? checkCompare(c) : checkCond(c)));
  };
  const checkExpr = (e: Expr) => {
    let empties = 0;
    walkExpr(e, x => {
      if (x.type === 'empty' || (x.type === 'literal' && isNil(x.value))) empties++;
      if (x.type === 'field' && !scope.fd(x.field)) out.push({ builder: true, msg: `${x.field} isn't available in this rule` });
      if (x.type === 'call' && !FUNCS[x.fn]) out.push({ builder: true, msg: `Unknown function ${x.fn}` });
      if (x.type === 'case') {
        const ts = [...x.whens.map(w => inferType(w.then, scope)), inferType(x.else, scope)].filter(Boolean);
        if (new Set(ts).size > 1) out.push({ builder: true, msg: 'Every result in an If / then must be the same type' });
      }
    });
    if (empties) out.push({ builder: true, msg: `Fill ${empties} empty slot${empties === 1 ? '' : 's'}` });
  };

  const needs = opts.purpose ? PURPOSES[opts.purpose].needs : null;
  const gives = outputType(d, scope);
  if (needs && gives && !needs.includes(gives))
    out.push({ msg: `${PURPOSES[opts.purpose!].label} rules must give ${needs.map(n => (n === 'FLAG' ? 'Yes / No' : TYPE_LABEL[n].toLowerCase())).join(' or ')}, but this one gives ${TYPE_LABEL[gives].toLowerCase()}` });

  if (d.kind === 'FLAG') checkGroup(d.condition!);
  else if (d.kind === 'AGGREGATE') {
    if (!d.source || opts.sourceExists === false) out.push({ msg: 'Choose the fact table this rule reads' });
    const a = d.aggregate!;
    checkExpr(a.expr);
    const t = inferType(a.expr, scope);
    if (AGGS[a.fn].arg === 'NUMBER' && t && t !== 'NUMBER') out.push({ builder: true, msg: `${AGGS[a.fn].label} needs a number` });
    roots(d).forEach(checkGroup);
  } else if (d.kind === 'RANK') {
    const r = d.rank;
    if (!r || !r.order.length) out.push({ builder: true, msg: 'Choose what to rank by' });
    else if (r.order.length > 3) out.push({ builder: true, msg: 'Rank by at most three things: the metric and two tie-breaks' });
    r?.order.forEach((o, i) => {
      checkExpr(o.expr);
      const t = inferType(o.expr, scope);
      if (t && t !== 'NUMBER' && t !== 'DATE') out.push({ builder: true, msg: `${i ? `Tie-break ${i}` : 'Rank by'}: needs a number or a date` });
      if (o.dir !== 'DESC' && o.dir !== 'ASC') out.push({ builder: true, msg: 'Choose highest first or lowest first' });
    });
    if (r?.partition && !scope.fd(r.partition)) out.push({ builder: true, msg: `${r.partition} isn't available in this rule` });
    roots(d).forEach(checkGroup);
  } else if (d.kind === 'ROLLUP') {
    const r = d.rollup;
    if (!r) out.push({ builder: true, msg: 'Choose what to add up' });
    else {
      const by = scope.fd(r.by);
      if (!r.by) out.push({ builder: true, msg: 'Choose the column that says whose team each agent is in' });
      else if (!by) out.push({ builder: true, msg: `${r.by} isn't available in this rule` });
      else if (mapT(by.type) !== 'TEXT') out.push({ builder: true, msg: `${by.label}: the team is set by an agent code, so choose a text column` });
      checkExpr(r.expr);
      const t = inferType(r.expr, scope);
      if (AGGS[r.fn].arg === 'NUMBER' && t && t !== 'NUMBER') out.push({ builder: true, msg: `${AGGS[r.fn].label} needs a number` });
    }
    roots(d).forEach(checkGroup);
  } else {
    checkExpr(d.expression!);
    roots(d).forEach(checkGroup);
  }
  return out;
}

/* ---------- Dependencies and stages ---------- */
/** Other rules' outputs this definition reads, pinned to the versions in scope */
export function dependsOn(d: RuleDefinition, scope: Scope): DependsOn[] {
  if (d.kind === 'AGGREGATE') return [];
  const refs = refsOf(d);
  return scope.ctx.rules
    .filter(r => refs.has(r.output_column) && scope.fd(r.output_column)?.ruleId === r.rule_id)
    .map(r => ({ rule_id: r.rule_id, version: r.version, output_column: r.output_column }));
}

/** Stage 1 reads only source tables; stage n reads outputs from earlier stages. Circular → Infinity */
export function computeStages(nodes: { id: string; deps: string[] }[]) {
  const byId = new Map(nodes.map(n => [n.id, n]));
  const memo = new Map<string, number>();
  const visiting = new Set<string>();
  const st = (id: string): number => {
    if (memo.has(id)) return memo.get(id)!;
    const n = byId.get(id);
    if (!n) return 0;
    if (visiting.has(id)) return Infinity;
    visiting.add(id);
    const ds = n.deps.map(st);
    visiting.delete(id);
    const s = ds.length ? 1 + Math.max(...ds) : 1;
    memo.set(id, s);
    return s;
  };
  nodes.forEach(n => st(n.id));
  return memo;
}

/* ---------- Expression slots ---------- */
/**
 * Turns a slot into another kind of node in place, keeping its id.
 * choice: "empty", "field:NAME", "lit:NUMBER", "param:contest.start_date", "fn:ADD" or "case".
 */
export function become(node: Expr, choice: string) {
  const id = node.id;
  const n = node as any;
  Object.keys(n).forEach(k => delete n[k]);
  n.id = id;
  const [kind, ...rest] = choice.split(':');
  const arg = rest.join(':');
  if (kind === 'empty') n.type = 'empty';
  else if (kind === 'field') { n.type = 'field'; n.field = arg; }
  else if (kind === 'lit') { n.type = 'literal'; n.kind = arg; n.value = arg === 'NUMBER' ? null : ''; }
  else if (kind === 'param') { n.type = 'param'; n.anchor = arg as Anchor; }
  else if (kind === 'fn') {
    n.type = 'call'; n.fn = arg; n.args = FUNCS[arg].args.map(() => X());
    if (FUNCS[arg].scale) n.dp = 0;
  } else if (kind === 'case') {
    n.type = 'case'; n.whens = [{ id: nid(), when: G('ALL', [C()]), then: X() }]; n.else = X();
  }
}

/** FNV-1a, for a short definition hash */
export function fnv1a(str: string) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, '0');
}
