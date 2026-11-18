import { FUNCS, OPS, TYPE_LABEL, mapT } from './registry.ts';
import { C, G, X, defaultValue, inferType, isNil, nid, shape, type Scope } from './model.ts';
import type { Anchor, CondNode, CondValue, Condition, Expr, Field, Group, Unit, ValueType, When } from './types.ts';

/*
 * Chips: a rule written as a row of tokens, as in the drag-and-drop "Create Rule Here" canvas.
 * The rule definition JSON stays the source of truth. These functions turn a definition into
 * chips and parse chips back into a definition, reporting what's wrong in plain English.
 *
 * Conditions:  [field] [operator] [value]  joined by AND / OR / NOT and brackets.
 * Formulas:    fields, values, + − × ÷, functions like LEAST ( a , b ), and
 *              CASE WHEN [condition] THEN [formula] … ELSE [formula] END.
 * A hole is an empty slot left to fill. Holes parse to empty parts, which the
 * normal validation reports, so an unfinished rule can still be saved as a draft.
 */

export type Logic = 'AND' | 'OR' | 'NOT';
export type MathFn = 'ADD' | 'SUBTRACT' | 'MULTIPLY' | 'DIVIDE';
export type Keyword = 'CASE' | 'WHEN' | 'THEN' | 'ELSE' | 'END';

export type TokenBody =
  | { t: 'field'; name: string }
  | { t: 'logic'; op: Logic }
  | { t: 'paren'; open: boolean }
  | { t: 'cmp'; op: string }
  | { t: 'text'; value: string }
  | { t: 'num'; value: number | null }
  | { t: 'date'; value: string }
  | { t: 'list'; values: string[] }
  | { t: 'rel'; amount: number | null; unit: Unit; dir: 'before' | 'after'; anchor: Anchor }
  | { t: 'param'; anchor: Anchor }
  | { t: 'math'; fn: MathFn }
  | { t: 'fn'; fn: string }
  | { t: 'kw'; kw: Keyword }
  | { t: 'comma' }
  | { t: 'hole' };
export type Token = TokenBody & { id: string };

export const tok = (b: TokenBody): Token => ({ ...b, id: nid() });

/** How each comparison operator is written on a chip */
export const CMP_SYMBOL: Record<string, string> = {
  EQ: '=', NEQ: '!=', GT: '>', GTE: '>=', LT: '<', LTE: '<=', BETWEEN: 'BETWEEN',
  CONTAINS: 'CONTAINS', STARTS_WITH: 'STARTS WITH', ENDS_WITH: 'ENDS WITH',
  IS_NULL: 'IS EMPTY', IS_NOT_NULL: 'IS NOT EMPTY', IN: 'IN', NOT_IN: 'NOT IN',
  IN_CONTEST_PERIOD: 'IN CONTEST PERIOD', IN_SUBMISSION_PERIOD: 'IN SUBMISSION PERIOD', WITHIN: 'WITHIN LAST',
};
export const MATH_SYMBOL: Record<MathFn, string> = { ADD: '+', SUBTRACT: '−', MULTIPLY: '×', DIVIDE: '÷' };
const MATH_PREC: Record<MathFn, number> = { ADD: 1, SUBTRACT: 1, MULTIPLY: 2, DIVIDE: 2 };
export const KEYWORD_LABEL: Record<Keyword, string> = { CASE: 'IF (CASE)', WHEN: 'WHEN', THEN: 'THEN', ELSE: 'OTHERWISE', END: 'END' };

/** A short name for a chip, for messages */
export function tokenLabel(t: TokenBody, scope?: Scope): string {
  switch (t.t) {
    case 'field': return scope?.fd(t.name)?.label || t.name;
    case 'logic': return t.op;
    case 'paren': return t.open ? '(' : ')';
    case 'cmp': return CMP_SYMBOL[t.op] || t.op;
    case 'text': return 'Free text';
    case 'num': return 'Number';
    case 'date': return 'Calendar date';
    case 'list': return 'Value list';
    case 'rel': return 'Relative date';
    case 'param': return 'Contest date';
    case 'math': return MATH_SYMBOL[t.fn];
    case 'fn': return FUNCS[t.fn]?.label || t.fn;
    case 'kw': return KEYWORD_LABEL[t.kw];
    case 'comma': return ',';
    case 'hole': return 'empty slot';
  }
}

/* ---------- Definition → chips ---------- */

/** A condition group as chips. The top group has no brackets around it. */
export function groupTokens(g: Group, top = true): Token[] {
  const parts = g.children.map(c => (c.type === 'group' ? groupTokens(c, false) : condTokens(c)));
  if (!parts.length) parts.push([tok({ t: 'hole' })]);
  const join = (word: Logic) => parts.flatMap((p, i) => (i ? [tok({ t: 'logic', op: word }), ...p] : p));
  if (g.mode === 'NONE') return [tok({ t: 'logic', op: 'NOT' }), tok({ t: 'paren', open: true }), ...join('OR'), tok({ t: 'paren', open: false })];
  const body = join(g.mode === 'ALL' ? 'AND' : 'OR');
  return top || parts.length === 1 ? body : [tok({ t: 'paren', open: true }), ...body, tok({ t: 'paren', open: false })];
}

function condTokens(c: Condition): Token[] {
  if (!c.field) return [tok({ t: 'hole' })];
  const out = [tok({ t: 'field', name: c.field }), tok({ t: 'cmp', op: c.operator })];
  const s = shape(c.operator), v = c.value;
  if (s === 'none' || s === 'period') return out;
  if (!v) return [...out, tok({ t: 'hole' })];
  if (v.type === 'window') return [...out, tok({ t: 'rel', amount: v.amount, unit: v.unit, dir: 'before', anchor: v.anchor })];
  if (v.type === 'relative_date') {
    return [...out, v.amount === 0 ? tok({ t: 'param', anchor: v.anchor }) : tok({ t: 'rel', amount: v.amount, unit: v.unit, dir: v.dir, anchor: v.anchor })];
  }
  if (v.type === 'field') return [...out, v.field ? tok({ t: 'field', name: v.field }) : tok({ t: 'hole' })];
  if (s === 'list') return [...out, tok({ t: 'list', values: Array.isArray(v.value) ? (v.value as string[]) : [] })];
  if (s === 'range') {
    const arr = Array.isArray(v.value) ? v.value : [null, null];
    return [...out, scalarToken(arr[0]), tok({ t: 'logic', op: 'AND' }), scalarToken(arr[1])];
  }
  return [...out, scalarToken(v.value as any)];
}

// A literal's chip kind follows its value: numbers are numbers, YYYY-MM-DD is a date, the rest is text
function scalarToken(x: unknown): Token {
  if (typeof x === 'number') return tok({ t: 'num', value: x });
  if (typeof x === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x)) return tok({ t: 'date', value: x });
  if (x === null || x === undefined) return tok({ t: 'hole' });
  return tok({ t: 'text', value: String(x) });
}

/** A formula as chips */
export function exprTokens(e: Expr, prec = 0, right = false): Token[] {
  switch (e.type) {
    case 'empty': return [tok({ t: 'hole' })];
    case 'field': return [tok({ t: 'field', name: e.field })];
    case 'literal':
      if (e.kind === 'NUMBER') return [tok({ t: 'num', value: e.value as number | null })];
      if (e.kind === 'DATE') return [tok({ t: 'date', value: (e.value as string) || '' })];
      return [tok({ t: 'text', value: (e.value as string) ?? '' })];
    case 'param': return [tok({ t: 'param', anchor: e.anchor })];
    case 'call': {
      if (e.fn in MATH_PREC) {
        const p = MATH_PREC[e.fn as MathFn];
        const body = [...exprTokens(e.args[0], p), tok({ t: 'math', fn: e.fn as MathFn }), ...exprTokens(e.args[1], p, true)];
        return p < prec || (p === prec && right) ? [tok({ t: 'paren', open: true }), ...body, tok({ t: 'paren', open: false })] : body;
      }
      const args = e.args.map(a => exprTokens(a));
      if (FUNCS[e.fn]?.scale) args.push([tok({ t: 'num', value: e.dp ?? 0 })]);
      return [tok({ t: 'fn', fn: e.fn }), tok({ t: 'paren', open: true }),
        ...args.flatMap((a, i) => (i ? [tok({ t: 'comma' }), ...a] : a)), tok({ t: 'paren', open: false })];
    }
    case 'case':
      return [tok({ t: 'kw', kw: 'CASE' }),
        ...e.whens.flatMap(w => [tok({ t: 'kw', kw: 'WHEN' }), ...groupTokens(w.when), tok({ t: 'kw', kw: 'THEN' }), ...exprTokens(w.then)]),
        tok({ t: 'kw', kw: 'ELSE' }), ...exprTokens(e.else), tok({ t: 'kw', kw: 'END' })];
  }
}

/* ---------- Chips → definition ---------- */

export interface ChipError { msg: string; tokenId?: string }
export interface ChipParse<T> {
  /** The parsed part, or null when the chips can't be read */
  node: T | null;
  /** Problems to fix. Structural problems stop the parse; type problems are listed alongside. */
  errors: ChipError[];
  /** For value chips: the column they're compared with, so the canvas can offer its values */
  fieldOf: Map<string, Field>;
}

class Stop extends Error { constructor(readonly err: ChipError) { super(err.msg); } }

class Parser {
  i = 0;
  errors: ChipError[] = [];
  fieldOf = new Map<string, Field>();
  constructor(readonly toks: Token[], readonly scope: Scope) {}

  peek() { return this.toks[this.i] as Token | undefined; }
  next() { return this.toks[this.i++]; }
  stop(msg: string, t: Token | undefined = this.peek()): never { throw new Stop({ msg, tokenId: t?.id }); }
  warn(msg: string, t?: Token) { this.errors.push({ msg, tokenId: t?.id }); }
  is<K extends Token['t']>(k: K, test?: (t: Extract<Token, { t: K }>) => boolean): boolean {
    const t = this.peek();
    return !!t && t.t === k && (!test || test(t as any));
  }
  isLogic(op: Logic) { return this.is('logic', t => t.op === op); }
  isKw(kw: Keyword) { return this.is('kw', t => t.kw === kw); }
  isParen(open: boolean) { return this.is('paren', t => t.open === open); }
  expectParen(open: boolean, msg: string) { if (!this.isParen(open)) this.stop(msg); this.next(); }
  end(what: string) {
    const t = this.peek();
    if (!t) return;
    if (t.t === 'paren' && !t.open) this.stop('This ) has no ( to match', t);
    this.stop(`${tokenLabel(t, this.scope)} doesn't fit here. ${what}`, t);
  }

  /* Conditions: OR binds loosest, then AND, then NOT */
  cond(): CondNode {
    const parts = [this.andCond()];
    while (this.isLogic('OR')) { this.next(); parts.push(this.andCond()); }
    return parts.length === 1 ? parts[0] : G('ANY', parts);
  }
  andCond(): CondNode {
    const parts = [this.notCond()];
    while (this.isLogic('AND')) { this.next(); parts.push(this.notCond()); }
    return parts.length === 1 ? parts[0] : G('ALL', parts);
  }
  notCond(): CondNode {
    const t = this.peek();
    if (!t) this.stop(this.i ? 'Something is missing at the end: add a condition' : 'Add a condition');
    if (t.t === 'logic' && t.op === 'NOT') {
      this.next();
      const inner = this.notCond();
      return inner.type === 'group' && inner.mode === 'ANY' ? G('NONE', inner.children) : G('NONE', [inner]);
    }
    if (t.t === 'paren' && t.open) {
      this.next();
      const inner = this.cond();
      this.expectParen(false, 'Close the bracket: every ( needs a )');
      return inner;
    }
    if (t.t === 'hole') { this.next(); return C(); }
    return this.comparison();
  }
  comparison(): Condition {
    const ft = this.next();
    if (ft.t !== 'field') this.stop(`A condition starts with a column, not ${tokenLabel(ft, this.scope)}`, ft);
    const f = this.scope.fd(ft.name);
    if (!f) this.stop(`${ft.name} isn't available in this rule`, ft);
    const ot = this.peek();
    if (!ot || ot.t !== 'cmp') this.stop(`Add an operator after ${f.label}`, ot ?? ft);
    this.next();
    const op = ot.op;
    if (!OPS[f.type].some(o => o[0] === op)) this.warn(`${CMP_SYMBOL[op]} can't be used with ${f.label}, which is a ${typeName(f)}`, ot);
    const c = C(f.name, op, null);
    const s = shape(op);
    if (s === 'none' || s === 'period') return c;
    if (s === 'list') {
      const v = this.peek();
      if (v?.t === 'hole') { this.next(); c.value = { type: 'literal', value: [] }; return c; }
      if (v?.t !== 'list') this.stop(`${CMP_SYMBOL[op]} needs a Value list after it`, v ?? ot);
      this.next();
      this.fieldOf.set(v.id, f);
      c.value = { type: 'literal', value: v.values };
      return c;
    }
    if (s === 'window') {
      const v = this.peek();
      if (v?.t === 'hole') { this.next(); c.value = defaultValue(f, op); return c; }
      if (v?.t !== 'rel') this.stop('WITHIN LAST needs a Relative date after it, for example 12 months before contest start', v ?? ot);
      this.next();
      c.value = { type: 'window', amount: v.amount, unit: v.unit, anchor: v.anchor };
      return c;
    }
    if (s === 'range') {
      const a = this.rangeValue(f, ot);
      if (!this.isLogic('AND')) this.stop('BETWEEN needs AND between its two values', this.peek() ?? ot);
      this.next();
      const b = this.rangeValue(f, ot);
      c.value = { type: 'literal', value: [a, b] };
      return c;
    }
    c.value = this.singleValue(f, ot);
    return c;
  }
  rangeValue(f: Field, ot: Token) {
    const v = this.peek();
    if (!v) this.stop('BETWEEN needs two values', ot);
    this.next();
    if (v.t === 'hole') return f.type === 'DATE' ? '' : null;
    if (f.type === 'NUMBER' && v.t === 'num') return v.value;
    if (f.type === 'DATE' && v.t === 'date') return v.value;
    this.stop(`BETWEEN on ${f.label} needs two ${f.type === 'DATE' ? 'Calendar dates' : 'Numbers'}`, v);
  }
  singleValue(f: Field, ot: Token): CondValue | null {
    const v = this.peek();
    if (!v || v.t === 'logic' || v.t === 'paren' || v.t === 'kw') this.stop(`Add a value after ${CMP_SYMBOL[(ot as any).op]}`, v ?? ot);
    this.next();
    const fits = (ok: boolean, want: string) => { if (!ok) this.warn(`${f.label} is a ${typeName(f)}, so compare it with ${want}`, v); };
    const want = f.type === 'NUMBER' ? 'a Number' : f.type === 'DATE' ? 'a Calendar date or a Contest date' : f.type === 'ENUM' ? 'one of its values (Free text)' : 'Free text';
    switch (v.t) {
      case 'hole': return defaultValue(f, (ot as any).op);
      case 'num': fits(f.type === 'NUMBER', want); return { type: 'literal', value: v.value };
      case 'text':
        fits(f.type === 'STRING' || f.type === 'ENUM', want);
        this.fieldOf.set(v.id, f);
        if (f.type === 'ENUM' && v.value && !(f.values || []).some(x => x.value === v.value)) this.warn(`“${v.value}” isn't one of the values of ${f.label}`, v);
        return { type: 'literal', value: v.value };
      case 'date': fits(f.type === 'DATE', want); return { type: 'literal', value: v.value };
      case 'param': fits(f.type === 'DATE', want); return { type: 'relative_date', amount: 0, unit: 'days', dir: 'before', anchor: v.anchor };
      case 'rel': fits(f.type === 'DATE', want); return { type: 'relative_date', amount: v.amount, unit: v.unit, dir: v.dir, anchor: v.anchor };
      case 'field': {
        const g = this.scope.fd(v.name);
        if (!g) this.stop(`${v.name} isn't available in this rule`, v);
        if (mapT(g.type) !== mapT(f.type)) this.warn(`${f.label} and ${g.label} are different types, so they can't be compared`, v);
        return { type: 'field', field: g.name };
      }
      case 'list': this.stop(`A Value list only goes after IN or NOT IN. Use ${want} here`, v);
      default: this.stop(`${tokenLabel(v, this.scope)} can't be a value. Use ${want}`, v);
    }
  }

  /* Formulas: × ÷ bind tighter than + − */
  expr(): Expr {
    let left = this.term();
    while (this.is('math', t => MATH_PREC[t.fn] === 1)) {
      const op = this.next() as Extract<Token, { t: 'math' }>;
      left = this.math(op, left, this.term());
    }
    return left;
  }
  term(): Expr {
    let left = this.factor();
    while (this.is('math', t => MATH_PREC[t.fn] === 2)) {
      const op = this.next() as Extract<Token, { t: 'math' }>;
      left = this.math(op, left, this.factor());
    }
    return left;
  }
  math(op: Extract<Token, { t: 'math' }>, a: Expr, b: Expr): Expr {
    for (const x of [a, b]) {
      const t = inferType(x, this.scope);
      if (t && t !== 'NUMBER') this.warn(`${MATH_SYMBOL[op.fn]} works on numbers, not ${TYPE_LABEL[t].toLowerCase()}`, op);
    }
    return { id: nid(), type: 'call', fn: op.fn, args: [a, b] };
  }
  factor(): Expr {
    const t = this.peek();
    if (!t) this.stop(this.i ? 'Something is missing at the end of the formula' : 'Add a value, column or function');
    this.next();
    switch (t.t) {
      case 'hole': return X();
      case 'paren':
        if (!t.open) this.stop('This ) has no ( to match', t);
        { const e = this.expr(); this.expectParen(false, 'Close the bracket: every ( needs a )'); return e; }
      case 'field': {
        const f = this.scope.fd(t.name);
        if (!f) this.stop(`${t.name} isn't available in this rule`, t);
        return { id: nid(), type: 'field', field: f.name };
      }
      case 'num': return { id: nid(), type: 'literal', kind: 'NUMBER', value: t.value };
      case 'text': return { id: nid(), type: 'literal', kind: 'TEXT', value: t.value };
      case 'date': return { id: nid(), type: 'literal', kind: 'DATE', value: t.value };
      case 'param': return { id: nid(), type: 'param', anchor: t.anchor };
      case 'fn': return this.call(t);
      case 'kw':
        if (t.kw === 'CASE') return this.kase(t);
        this.stop(`${KEYWORD_LABEL[t.kw]} only goes inside IF (CASE) … END`, t);
      case 'math': this.stop(`${MATH_SYMBOL[t.fn]} needs a value on each side`, t);
      case 'cmp': this.stop(`${CMP_SYMBOL[t.op]} compares a column with a value, so it only goes in a condition (after WHEN)`, t);
      case 'logic': this.stop(`${t.op} joins conditions, so it only goes after WHEN`, t);
      case 'comma': this.stop('A comma only separates the parts of a function, like LEAST ( a , b )', t);
      default: this.stop(`${tokenLabel(t, this.scope)} can't be used in a formula`, t);
    }
  }
  call(t: Extract<Token, { t: 'fn' }>): Expr {
    const s = FUNCS[t.fn];
    if (!s) this.stop(`Unknown function ${t.fn}`, t);
    this.expectParen(true, `${s.label} needs ( after it`);
    const args: Expr[] = [this.expr()];
    while (this.is('comma')) { this.next(); args.push(this.expr()); }
    this.expectParen(false, `Close ${s.label} with )`);
    const want = s.args.length + (s.scale ? 1 : 0);
    if (args.length !== want) this.stop(`${s.label} takes ${want} part${want === 1 ? '' : 's'}, separated by commas, but has ${args.length}`, t);
    const call: Expr = { id: nid(), type: 'call', fn: t.fn, args: args.slice(0, s.args.length) };
    if (s.scale) {
      const dp = args[args.length - 1];
      if (dp.type !== 'literal' || dp.kind !== 'NUMBER' || !Number.isInteger(dp.value) || (dp.value as number) < 0 || (dp.value as number) > 3)
        this.warn(`The last part of ${s.label} is the decimal places: a Number from 0 to 3`, t);
      (call as any).dp = dp.type === 'literal' && typeof dp.value === 'number' ? dp.value : 0;
    }
    // Typed arguments must match; T arguments must match each other
    const types = call.type === 'call' ? call.args.map(a => inferType(a, this.scope)) : [];
    const tOf = types.find((x, i) => x && s.args[i] === 'T');
    s.args.forEach((need, i) => {
      const got = types[i];
      const exp = need === 'T' ? tOf : need;
      if (got && exp && got !== exp) this.warn(`${s.label}: part ${i + 1} should be a ${TYPE_LABEL[exp as ValueType].toLowerCase()}, not a ${TYPE_LABEL[got].toLowerCase()}`, t);
    });
    return call;
  }
  kase(t: Token): Expr {
    if (!this.isKw('WHEN')) this.stop('IF (CASE) needs WHEN next', this.peek() ?? t);
    const whens: When[] = [];
    while (this.isKw('WHEN')) {
      this.next();
      const when = asGroup(this.cond());
      if (!this.isKw('THEN')) this.stop('Add THEN after the condition', this.peek() ?? t);
      this.next();
      whens.push({ id: nid(), when, then: this.expr() });
    }
    if (!this.isKw('ELSE')) this.stop('Add OTHERWISE before END: what the result is when nothing matches', this.peek() ?? t);
    this.next();
    const els = this.expr();
    if (!this.isKw('END')) this.stop('Close the IF (CASE) with END', this.peek() ?? t);
    this.next();
    return { id: nid(), type: 'case', whens, else: els };
  }
}

const typeName = (f: Field) => ({ STRING: 'text', NUMBER: 'number', DATE: 'date', ENUM: 'list' })[f.type] + ' column';
const asGroup = (n: CondNode): Group => (n.type === 'group' ? n : G('ALL', [n]));

function run<T>(toks: Token[], scope: Scope, read: (p: Parser) => T, what: string): ChipParse<T> {
  const p = new Parser(toks, scope);
  try {
    const node = read(p);
    p.end(what);
    return { node, errors: p.errors, fieldOf: p.fieldOf };
  } catch (e) {
    if (!(e instanceof Stop)) throw e;
    return { node: null, errors: [e.err, ...p.errors], fieldOf: p.fieldOf };
  }
}

/** Chips → a condition group. No chips gives an empty group, which validation reports. */
export function parseCondition(toks: Token[], scope: Scope): ChipParse<Group> {
  if (!toks.length) return { node: G('ALL', []), errors: [], fieldOf: new Map() };
  return run(toks, scope, p => asGroup(p.cond()), 'Join conditions with AND or OR.');
}

/** Chips → a formula. No chips gives an empty slot, which validation reports. */
export function parseFormula(toks: Token[], scope: Scope): ChipParse<Expr> {
  if (!toks.length) return { node: X(), errors: [], fieldOf: new Map() };
  return run(toks, scope, p => p.expr(), 'Join values with + − × ÷.');
}

/* ---------- Palette elements ---------- */

/** What the palette offers. Dropping an element adds these chips; holes mark the parts to fill. */
export type Element =
  | { k: 'field'; name: string }
  | { k: 'logic'; op: Logic }
  | { k: 'paren'; open: boolean }
  | { k: 'cmp'; op: string }
  | { k: 'value'; kind: 'text' | 'num' | 'date' | 'list' | 'rel' }
  | { k: 'param'; anchor: Anchor }
  | { k: 'math'; fn: MathFn }
  | { k: 'fn'; fn: string }
  | { k: 'kw'; kw: Keyword }
  | { k: 'comma' };

export function elementTokens(el: Element, template = true): Token[] {
  const hole = () => tok({ t: 'hole' });
  switch (el.k) {
    case 'field': return [tok({ t: 'field', name: el.name })];
    case 'logic': return [tok({ t: 'logic', op: el.op })];
    case 'paren': return [tok({ t: 'paren', open: el.open })];
    case 'cmp': return el.op === 'BETWEEN' && template
      ? [tok({ t: 'cmp', op: el.op }), hole(), tok({ t: 'logic', op: 'AND' }), hole()]
      : [tok({ t: 'cmp', op: el.op })];
    case 'value':
      if (el.kind === 'text') return [tok({ t: 'text', value: '' })];
      if (el.kind === 'num') return [tok({ t: 'num', value: null })];
      if (el.kind === 'date') return [tok({ t: 'date', value: '' })];
      if (el.kind === 'list') return [tok({ t: 'list', values: [] })];
      return [tok({ t: 'rel', amount: 12, unit: 'months', dir: 'before', anchor: 'contest.start_date' })];
    case 'param': return [tok({ t: 'param', anchor: el.anchor })];
    case 'math': return [tok({ t: 'math', fn: el.fn })];
    case 'fn': {
      if (!template) return [tok({ t: 'fn', fn: el.fn })];
      const s = FUNCS[el.fn];
      const parts: Token[][] = s.args.map(() => [hole()]);
      if (s.scale) parts.push([tok({ t: 'num', value: 0 })]);
      return [tok({ t: 'fn', fn: el.fn }), tok({ t: 'paren', open: true }),
        ...parts.flatMap((p, i) => (i ? [tok({ t: 'comma' }), ...p] : p)), tok({ t: 'paren', open: false })];
    }
    case 'kw': return el.kw === 'CASE' && template
      ? [tok({ t: 'kw', kw: 'CASE' }), tok({ t: 'kw', kw: 'WHEN' }), hole(), tok({ t: 'kw', kw: 'THEN' }), hole(), tok({ t: 'kw', kw: 'ELSE' }), hole(), tok({ t: 'kw', kw: 'END' })]
      : [tok({ t: 'kw', kw: el.kw })];
    case 'comma': return [tok({ t: 'comma' })];
  }
}

/** True when a chip's value still needs filling in (an empty number, date or list) */
export function tokenEmpty(t: Token) {
  return t.t === 'hole' || (t.t === 'num' && isNil(t.value)) || (t.t === 'date' && !t.value) || (t.t === 'list' && !t.values.length);
}
