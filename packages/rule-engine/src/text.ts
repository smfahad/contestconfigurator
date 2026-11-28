import { AGGS, ANCHORS, FUNCS, OPS } from './registry.ts';
import { isNil, shape, valueComplete, type Scope } from './model.ts';
import type { Compare, Condition, Expr, Field, Group, RuleDefinition, RuleHeader } from './types.ts';

/* Plain-English text, saved as rule_version.readable_text and shown in the builder */

const NZ_DATE = new Intl.DateTimeFormat('en-NZ', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const parseDate = (s: string) => { const [y, m, d] = s.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)); };
export const fmtDate = (s?: string | null) => (s ? NZ_DATE.format(parseDate(s)) : '');
export const fmtNum = (n: unknown) => (isNil(n) ? '' : Number(n).toLocaleString('en-NZ', { maximumFractionDigits: 4 }));
export const lc = (s: string) => (s.length > 1 && /[A-Z]/.test(s[1]) ? s : s[0].toLowerCase() + s.slice(1));
const unitWord = (n: number, u: string) => (n === 1 ? u.slice(0, -1) : u);
const anchorLabel = (a: string) => (ANCHORS.find(x => x[0] === a) || [a, a])[1];
export const enumLabel = (f: Field, k: unknown) => ((f.values || []).find(v => v.value === k) || { label: String(k) }).label;
export const opLabel = (f: Field, op: string) => (OPS[f.type].find(o => o[0] === op) || [op, op])[1];
export function joinList(items: string[], word: string) {
  if (items.length <= 1) return items.join('');
  return items.slice(0, -1).join(', ') + ` ${word} ` + items[items.length - 1];
}

export function valueText(c: Condition, f: Field, scope: Scope): string {
  const v = c.value, s = shape(c.operator);
  if (s === 'none' || s === 'period' || !v) return '';
  if (!valueComplete(c, scope)) return '…';
  if (v.type === 'window') return `${v.amount} ${unitWord(v.amount!, v.unit)} before ${anchorLabel(v.anchor)}`;
  if (v.type === 'relative_date') return v.amount === 0 ? anchorLabel(v.anchor) : `${v.amount} ${unitWord(v.amount!, v.unit)} ${v.dir} ${anchorLabel(v.anchor)}`;
  if (v.type === 'field') return lc(scope.fd(v.field)!.label);
  const val = v.value as any;
  if (s === 'list') return c.operator === 'IN' ? joinList(val.map((k: string) => enumLabel(f, k)), 'or') : val.map((k: string) => enumLabel(f, k)).join(', ');
  if (s === 'range') return f.type === 'DATE' ? `${fmtDate(val[0])} and ${fmtDate(val[1])}` : `${fmtNum(val[0])} and ${fmtNum(val[1])}`;
  if (f.type === 'ENUM') return enumLabel(f, val);
  if (f.type === 'DATE') return fmtDate(val);
  if (f.type === 'NUMBER') return fmtNum(val);
  return `“${val}”`;
}

/** The three parts of a condition, for views that style them separately */
export function condParts(c: Condition, scope: Scope) {
  const f = scope.fd(c.field);
  if (!f) return null;
  return { field: lc(f.label), op: opLabel(f, c.operator), value: valueText(c, f, scope) };
}
export function condText(c: Condition, scope: Scope) {
  const p = condParts(c, scope);
  if (!p) return `(${c.field || 'choose a field'})`;
  return `${p.field} ${p.op}${p.value ? ' ' + p.value : ''}`;
}
/** "100% of YTD FYP Combined + … is at least 50% of 398,400" */
export function compareText(c: Compare, scope: Scope) {
  const op = OPS.NUMBER.find(([k]) => k === c.operator)?.[1] ?? 'compared with';
  return `${exprText(c.left, scope)} ${op} ${exprText(c.right, scope)}`;
}
export function groupSentence(g: Group, scope: Scope, nested = false): string {
  const parts = g.children.map(c => (c.type === 'group' ? groupSentence(c, scope, true) : c.type === 'compare' ? compareText(c, scope) : condText(c, scope)));
  const body = parts.join(g.mode === 'ALL' ? ' and ' : ' or ');
  if (g.mode === 'NONE') return `not (${body})`;
  return nested && parts.length > 1 ? `(${body})` : body;
}
export function exprText(e: Expr | null | undefined, scope: Scope, nested = false): string {
  if (!e || e.type === 'empty') return '…';
  if (e.type === 'field') { const f = scope.fd(e.field); return f ? f.label : e.field; }
  if (e.type === 'literal') {
    if (isNil(e.value)) return '…';
    return e.kind === 'TEXT' ? `“${e.value}”` : e.kind === 'DATE' ? fmtDate(String(e.value)) : fmtNum(e.value);
  }
  if (e.type === 'param') return anchorLabel(e.anchor);
  if (e.type === 'call') {
    const s = FUNCS[e.fn];
    if (!s) return e.fn;
    // "10% of FYP" reads clearly inside a sum, so it isn't bracketed; a sum inside it is
    if (s.text) return s.text.replace(/\{(\d)\}/g, (_, i) => exprText(e.args[Number(i)], scope, true));
    if (s.infix) {
      const t = `${exprText(e.args[0], scope, true)} ${s.label} ${exprText(e.args[1], scope, true)}`;
      return nested ? `(${t})` : t;
    }
    return `${s.label}(${e.args.map(a => exprText(a, scope)).join(', ')}${s.scale ? `, ${e.dp} dp` : ''})`;
  }
  if (e.type === 'case') {
    const t = e.whens.map(w => `if ${groupSentence(w.when, scope)} then ${exprText(w.then, scope)}`).join('; ') + `; otherwise ${exprText(e.else, scope)}`;
    return nested ? `(${t})` : t;
  }
  return '';
}
export function readableText(h: RuleHeader, d: RuleDefinition, scope: Scope) {
  const out = h.output_column || 'OUTPUT';
  if (d.kind === 'FLAG') return `${out} = Y when ${groupSentence(d.condition!, scope)}; otherwise N.`;
  if (d.kind === 'AGGREGATE') {
    const a = d.aggregate!;
    return `${out} = ${AGGS[a.fn].label.toLowerCase()} ${exprText(a.expr, scope)} per agent from ${d.source}${a.filter ? `, only rows where ${groupSentence(a.filter, scope)}` : ''}.`;
  }
  if (d.kind === 'RANK') {
    const r = d.rank!;
    const by = r.order.map((o, i) => `${i ? 'then ' : ''}${exprText(o.expr, scope)} (${o.dir === 'ASC' ? 'lowest' : 'highest'} first)`).join(', ');
    const within = r.partition ? `, within each ${scope.fd(r.partition)?.label ?? r.partition}` : '';
    return r.among
      ? `${out} = place among agents where ${groupSentence(r.among, scope)}${within}, by ${by}; 1 is the top and ties share a place; empty for other agents.`
      : `${out} = place among all agents${within}, by ${by}; 1 is the top and ties share a place.`;
  }
  if (d.kind === 'ROLLUP') {
    const r = d.rollup!, by = scope.fd(r.by)?.label ?? r.by;
    return `${out} = ${AGGS[r.fn].label.toLowerCase()} ${exprText(r.expr, scope)} over the agents whose ${by} is this agent${r.filter ? `, only agents where ${groupSentence(r.filter, scope)}` : ''}; empty when there are none.`;
  }
  return `${out} = ${exprText(d.expression, scope)}.`;
}
