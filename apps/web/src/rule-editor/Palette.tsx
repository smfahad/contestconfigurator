import { useState, type ReactNode } from 'react';
import { AGGS, ANCHORS, FUNCS, OPS, OP_SYMBOL, TYPE_LABEL, mapT, type AggFn, type RuleKind, type Scope } from '@cc/rule-engine';
import { dragProps, type DragItem } from './dnd.ts';

/*
 * "Rule elements": everything the builder can use, as chips to drag onto the rule, in sections that
 * collapse and expand.
 */

const MODES: [DragItem & { kind: 'mode' }, string, string][] = [
  [{ kind: 'mode', mode: 'ALL' }, 'AND', 'Every condition inside must be true'],
  [{ kind: 'mode', mode: 'ANY' }, 'OR', 'At least one condition inside must be true'],
  [{ kind: 'mode', mode: 'NONE' }, 'NOT', 'No condition inside may be true'],
];

function Chip({ item, children, title }: { item: DragItem; children: ReactNode; title?: string }) {
  return <span className="pal-chip" title={title} {...dragProps(item)}><span className="pal-plus" aria-hidden="true">+</span><span>{children}</span></span>;
}

const Svg = ({ children }: { children: ReactNode }) => (
  <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>
);
const ICONS = {
  columns: <Svg><ellipse cx="12" cy="6" rx="7" ry="3" /><path d="M5 6v6c0 1.7 3.1 3 7 3s7-1.3 7-3V6M5 12v6c0 1.7 3.1 3 7 3s7-1.3 7-3v-6" /></Svg>,
  connectors: <Svg><path d="M7 3v6M12 3v6M5 9h9v3a4.5 4.5 0 0 1-9 0V9zM9.5 16.5V21M19 4v5M19 13v8M16 9h6" /></Svg>,
  operators: <Svg><rect x="4" y="3" width="16" height="18" rx="2" /><path d="M8 8h3M9.5 6.5v3M14 8h2.5M8 15h3M14 14l2.5 2.5M16.5 14L14 16.5" /></Svg>,
  inputs: <Svg><path d="M7 3v6M12 3v6M5 9h9v3a4.5 4.5 0 0 1-9 0V9z" /><path d="M16 7h5M18.5 7v10" /></Svg>,
  functions: <Svg><path d="M16 4h-2.5a3 3 0 0 0-3 3v10a3 3 0 0 1-3 3H7M7 11h8" /></Svg>,
};
const Chevron = () => (
  <svg className="pal-chev" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 15l6-6 6 6" /></svg>
);

/** A collapsible section: icon, title, count and a chevron that points up while open */
function Section({ title, icon, count, children, open = true }: { title: string; icon: keyof typeof ICONS; count?: number; children: ReactNode; open?: boolean }) {
  return (
    <details className="pal-sec" open={open}>
      <summary>
        <span className="pal-ico">{ICONS[icon]}</span>
        <span className="pal-title">{title}</span>
        {count != null && <span className="pal-count">{count}</span>}
        <Chevron />
      </summary>
      <div className="pal-body">{children}</div>
    </details>
  );
}

export function Palette({ scope, kind }: { scope: Scope; kind: RuleKind }) {
  const [q, setQ] = useState('');
  const match = (s: string) => !q.trim() || s.toLowerCase().includes(q.trim().toLowerCase());

  const fields = scope.fields.filter(f => match(f.label) || match(f.name));
  const groups = [...new Set(fields.map(f => f.group || 'Columns'))];
  const hasExprs = kind !== 'FLAG';
  const fns = (cat: string) => Object.entries(FUNCS).filter(([, s]) => s.cat === cat && match(`${s.label} ${s.name || ''}`));
  const values = (['NUMBER', 'TEXT', 'DATE'] as const).filter(t => match(TYPE_LABEL[t]));
  const anchors = ANCHORS.filter(([, l]) => match(l));
  const modes = MODES.filter(([, l]) => match(l));
  const aggs = Object.entries(AGGS).filter(([, s]) => match(s.label));
  // One chip per operator: the symbol, with the plain wording for each column type as the tooltip
  const words = (op: string) => [...new Set(Object.values(OPS).flatMap(list => list.filter(([k]) => k === op).map(([, l]) => l)))].join(' / ');
  const ops = Object.entries(OP_SYMBOL).map(([op, sym]) => [op, sym, words(op)] as const).filter(([, sym, w]) => match(sym) || match(w));

  return (
    <aside className="palette" aria-label="Rule elements">
      <h4>Rule elements</h4>
      <input type="search" className="pal-search" placeholder="Search columns or operators" aria-label="Search rule elements" value={q} onChange={e => setQ(e.target.value)} />

      <Section title="Available Columns" icon="columns" count={fields.length}>
        {groups.map(g => (
          <div key={g} className="pal-group">
            {groups.length > 1 && <span className="pal-sub">{g}</span>}
            <div className="pal-chips">
              {fields.filter(f => (f.group || 'Columns') === g).map(f =>
                <Chip key={f.name} item={{ kind: 'field', name: f.name }} title={`${f.description || f.name} (${TYPE_LABEL[mapT(f.type)]})`}>{f.label}</Chip>)}
            </div>
          </div>
        ))}
        {!fields.length && <p className="pal-none">No columns match.</p>}
      </Section>

      <Section title="Available Connectors" icon="connectors" count={modes.length}>
        <div className="pal-chips">
          {modes.map(([item, l, t]) => <Chip key={item.mode} item={item} title={`${t}. Drop on a bracket or AND / OR to change a group, or inside a group to add a new one.`}>{l}</Chip>)}
          <Chip item={{ kind: 'compare' }} title="Compare two formulas, for example 100% of A + 10% of B is at least 50% of 398,400. Drop inside a group.">Formula ≥ formula</Chip>
        </div>
      </Section>

      {(kind === 'AGGREGATE' || kind === 'ROLLUP') && <Section title="Available Aggregations" icon="functions" count={aggs.length}>
        <div className="pal-chips">
          {aggs.map(([k, s]) => <Chip key={k} item={{ kind: 'agg', fn: k as AggFn }} title="Drop on the aggregation at the top of the rule">{s.label}</Chip>)}
        </div>
      </Section>}

      <Section title="Available Operators" icon="operators" count={ops.length}>
        <p className="pal-note">Drop on a condition. An operator only fits the types of column it works for; hover for what it means.</p>
        <div className="pal-chips">
          {ops.map(([op, sym, words]) => <Chip key={op} item={{ kind: 'op', op }} title={words}>{sym}</Chip>)}
        </div>
      </Section>

      {hasExprs && <>
        <Section title="Input Fields" icon="inputs" count={values.length + anchors.length}>
          <p className="pal-note">Drop on an empty slot, or on a value to swap it.</p>
          <div className="pal-chips">
            {values.map(t => <Chip key={t} item={{ kind: 'expr', choice: `lit:${t}`, returns: t }}>{TYPE_LABEL[t]}</Chip>)}
            {anchors.map(([k, l]) => <Chip key={k} item={{ kind: 'expr', choice: `param:${k}`, returns: 'DATE' }}>{l[0].toUpperCase() + l.slice(1)}</Chip>)}
          </div>
        </Section>
        <Section title="Available Functions" icon="functions" count={fns('Maths').length + fns('Functions').length}>
          <div className="pal-chips">
            {[...fns('Maths'), ...fns('Functions')].map(([k, s]) =>
              <Chip key={k} item={{ kind: 'expr', choice: `fn:${k}`, returns: s.returns }} title={s.note || s.name}>{s.cat === 'Maths' ? `${s.label}  ${s.name}` : s.label}</Chip>)}
          </div>
        </Section>
        {match('If / then') && <Section title="Available Logic" icon="connectors" count={1}>
          <div className="pal-chips"><Chip item={{ kind: 'expr', choice: 'case', returns: 'T' }} title="Gives different results depending on conditions. The first match wins.">If / then (CASE)</Chip></div>
        </Section>}
      </>}
    </aside>
  );
}
