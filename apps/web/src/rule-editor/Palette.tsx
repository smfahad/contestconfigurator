import { useState, type ReactNode } from 'react';
import {
  ANCHORS, CMP_SYMBOL, FUNCS, KEYWORD_LABEL, MATH_SYMBOL, OPS, TYPE_LABEL, mapT,
  type Element, type Field, type MathFn, type Scope,
} from '@cc/rule-engine';
import { useDragElement } from './dnd.ts';

/*
 * Rule Elements: everything that can go into a rule, grouped as in the PRUForce Create Rule
 * screen. Drag an element onto the canvas, or click it to add it where the canvas is focused.
 */

export interface PaletteProps {
  scope: Scope;
  /** true when the element fits the focused part of the canvas, otherwise why not */
  allow: (el: Element) => true | string;
  onPick: (el: Element) => void;
  /** Where a click will add things, for example "the conditions" */
  target: string;
}

interface Item { el: Element; label: ReactNode; title: string; search: string; mono?: boolean }

const CMP_ORDER = ['EQ', 'NEQ', 'GT', 'GTE', 'LT', 'LTE', 'BETWEEN', 'CONTAINS', 'STARTS_WITH', 'ENDS_WITH', 'IS_NULL', 'IS_NOT_NULL', 'IN_CONTEST_PERIOD', 'IN_SUBMISSION_PERIOD', 'WITHIN'];
// What each operator means, from the plain-English labels per column type
function cmpTitle(op: string) {
  const uses = (Object.entries(OPS) as [string, [string, string][]][])
    .map(([t, list]) => { const o = list.find(x => x[0] === op); return o ? `${o[1]} (${({ STRING: 'text', ENUM: 'lists', NUMBER: 'numbers', DATE: 'dates' } as Record<string, string>)[t]})` : null; })
    .filter(Boolean);
  return uses.join(', ');
}
const fieldType = (f: Field) => (f.type === 'ENUM' ? 'List' : TYPE_LABEL[mapT(f.type)]);

function sections(scope: Scope): { key: string; title: string; icon: string; items: Item[]; groups?: string[] }[] {
  const cols: Item[] = scope.fields.map(f => ({
    el: { k: 'field', name: f.name }, label: f.label, search: `${f.label} ${f.name}`,
    title: `${f.name} · ${fieldType(f)}${f.group ? ` · ${f.group}` : ''}${f.description ? `\n${f.description}` : ''}`,
  }));
  return [
    { key: 'columns', title: 'Available Columns', icon: '▤', items: cols },
    { key: 'connectors', title: 'Available Connectors', icon: '⋈', items: [
      ...(['AND', 'OR', 'NOT'] as const).map(op => ({ el: { k: 'logic', op } as Element, label: op, search: op, mono: true,
        title: { AND: 'Both sides must be true (all of)', OR: 'Either side can be true (any of)', NOT: 'Turns what follows around (none of)' }[op] })),
      ...(['IN', 'NOT_IN'] as const).map(op => ({ el: { k: 'cmp', op } as Element, label: CMP_SYMBOL[op], search: CMP_SYMBOL[op], mono: true, title: cmpTitle(op) })),
      { el: { k: 'paren', open: true }, label: '(', search: '( bracket', mono: true, title: 'Open a bracket (in Blocks, adds a group)' },
      { el: { k: 'paren', open: false }, label: ')', search: ') bracket', mono: true, title: 'Close a bracket' },
    ] },
    { key: 'operators', title: 'Available Operators', icon: '±', items: CMP_ORDER.map(op => ({
      el: { k: 'cmp', op } as Element, label: CMP_SYMBOL[op], search: `${CMP_SYMBOL[op]} ${cmpTitle(op)}`, mono: true, title: cmpTitle(op),
    })) },
    { key: 'inputs', title: 'Input Field', icon: '✎', items: [
      { el: { k: 'value', kind: 'text' }, label: 'Free text', search: 'free text', title: 'Text, or one of a list column\'s values' },
      { el: { k: 'value', kind: 'date' }, label: 'Calendar', search: 'calendar date', title: 'A fixed date' },
      { el: { k: 'value', kind: 'num' }, label: 'Number', search: 'number', title: 'A number' },
      { el: { k: 'value', kind: 'list' }, label: 'Value list', search: 'value list in', title: 'Several values, for IN and NOT IN' },
      { el: { k: 'value', kind: 'rel' }, label: 'Relative date', search: 'relative date months before', title: 'A date counted from a contest date, for example 12 months before contest start' },
      ...ANCHORS.map(([a, l]) => ({ el: { k: 'param', anchor: a } as Element, label: l[0].toUpperCase() + l.slice(1), search: `${l} contest date`,
        title: `The ${l} of whichever contest runs the rule. Used instead of today's date, so results don't change when the pipeline re-runs.` })),
    ] },
    { key: 'maths', title: 'Maths', icon: '∑', items: (Object.keys(MATH_SYMBOL) as MathFn[]).map(fn => ({
      el: { k: 'math', fn } as Element, label: MATH_SYMBOL[fn], search: `${MATH_SYMBOL[fn]} ${FUNCS[fn].name}`, mono: true, title: FUNCS[fn].name + (FUNCS[fn].note ? `. ${FUNCS[fn].note}` : ''),
    })) },
    { key: 'functions', title: 'Functions', icon: 'ƒ', items: Object.entries(FUNCS).filter(([, s]) => !s.infix).map(([fn, s]) => ({
      el: { k: 'fn', fn } as Element, label: s.label, search: `${s.label} ${fn}`, title: `${s.label} ( ${[...(s.argNames || []), ...(s.scale ? ['decimal places'] : [])].join(' , ')} )${s.note ? `\n${s.note}` : ''}`,
    })) },
    { key: 'logic', title: 'If / then', icon: '⤷', items: [
      ...(['CASE', 'WHEN', 'THEN', 'ELSE', 'END'] as const).map(kw => ({ el: { k: 'kw', kw } as Element, label: KEYWORD_LABEL[kw], search: `${KEYWORD_LABEL[kw]} ${kw}`, mono: true,
        title: { CASE: 'Starts an If / then: CASE WHEN … THEN … OTHERWISE … END. The first matching WHEN wins.', WHEN: 'Another condition to check', THEN: 'The result when the condition is true', ELSE: 'The result when nothing matches', END: 'Ends the If / then' }[kw] })),
      { el: { k: 'comma' }, label: ',', search: 'comma', mono: true, title: 'Separates the parts of a function, like LEAST ( a , b )' },
    ] },
  ];
}

function PaletteItem({ item, allowed, onPick }: { item: Item; allowed: true | string; onPick: (el: Element) => void }) {
  const drag = useDragElement(item.el);
  const ok = allowed === true;
  return (
    <button type="button" className={`pal-item${item.mono ? ' mono' : ''}${ok ? '' : ' off'}`} {...(ok ? drag : {})}
      title={ok ? item.title : `${item.title}\n\n${allowed}`} aria-disabled={!ok}
      onClick={() => ok && onPick(item.el)}>
      <span className="pal-plus" aria-hidden="true">+</span>{item.label}
    </button>
  );
}

export function Palette({ scope, allow, onPick, target }: PaletteProps) {
  const [q, setQ] = useState('');
  const [closed, setClosed] = useState<Record<string, boolean>>({});
  const needle = q.trim().toLowerCase();
  return (
    <aside className="palette" aria-label="Rule elements">
      <h3>Rule Elements</h3>
      <div className="pal-search">
        <svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="7" cy="7" r="4.5" fill="none" stroke="currentColor" strokeWidth="1.5" /><path d="M10.5 10.5 14 14" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" /></svg>
        <input type="search" placeholder="Search action or source" aria-label="Search rule elements" value={q} onChange={e => setQ(e.target.value)} />
      </div>
      <p className="pal-hint">Drag onto the canvas, or click to add to {target || 'the canvas'}.</p>
      {sections(scope).map(s => {
        const items = needle ? s.items.filter(i => i.search.toLowerCase().includes(needle)) : s.items;
        if (needle && !items.length) return null;
        const open = needle ? true : !closed[s.key];
        return (
          <section key={s.key} className="pal-sec">
            <button type="button" className="pal-head" aria-expanded={open} onClick={() => setClosed(c => ({ ...c, [s.key]: open }))}>
              <span className="pal-icon" aria-hidden="true">{s.icon}</span>{s.title}<span className="pal-count">{items.length}</span>
              <span className="pal-caret" aria-hidden="true">{open ? '⌃' : '⌄'}</span>
            </button>
            {open && <div className="pal-items">{items.map((it, i) => <PaletteItem key={i} item={it} allowed={allow(it.el)} onPick={onPick} />)}</div>}
          </section>
        );
      })}
    </aside>
  );
}
