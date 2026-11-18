import { createContext, useContext, useEffect, useState, type InputHTMLAttributes, type PointerEvent, type ReactNode } from 'react';
import {
  ANCHORS, FUNCS, OPS, TYPE_LABEL, UNITS, C, G, X, become, defaultValue, enumLabel, fmtDate, inferType, lc, lit, mapT, nid,
  shape, type CondValue, type Condition, type Element, type Expr, type Field, type Group, type Scope, type ValueType,
} from '@cc/rule-engine';
import { accepts, type Target } from './blocks.ts';
import { useDropTarget } from './dnd.ts';

/*
 * The condition and expression builders. The rule definition is edited in place
 * (as in the prototype) and `changed()` re-renders the editor.
 */

export interface BuilderCtx {
  scope: Scope;
  changed: () => void;
  /** Node ids with something left to fill, drawn with a dashed border */
  incomplete: Set<string>;
  /** Contest dates for the hint on "is within the contest period", when editing inside a contest */
  period?: { start: string | null; end: string | null };
  /** Drag and drop from the Rule Elements palette (Blocks mode) */
  blocks?: { activeId: string | null; activate: (t: Target, id: string) => void; drop: (t: Target, el: Element) => void };
}
const Ctx = createContext<BuilderCtx>(null as any);
export const BuilderProvider = Ctx.Provider;
const useB = () => useContext(Ctx);

/** Makes a part of the builder a drop target, and the place palette clicks go once it's selected */
function useTarget(t: Target, id: string) {
  const { scope, blocks } = useB();
  const d = useDropTarget(el => !!blocks && accepts(t, el, scope), el => blocks?.drop(t, el));
  if (!blocks) return { cls: '', props: {} };
  return {
    cls: `${d.can ? ' drop-ok' : ''}${d.over ? ' drop-over' : ''}${blocks.activeId === id ? ' is-active' : ''}`,
    props: { ...d.props, onPointerDown: (e: PointerEvent) => { e.stopPropagation(); blocks.activate(t, id); } },
  };
}

const TrashIcon = () => (
  <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M2.5 4h11M6 4V2.5h4V4M4 4l.7 9.5h6.6L12 4M6.8 7v4M9.2 7v4" />
  </svg>
);

/** A number box that lets people type "0." or "-" without the value jumping */
export function NumInput({ value, onChange, className, ...rest }: {
  value: number | null | undefined; onChange: (v: number | null) => void; className?: string; 'aria-label': string;
} & Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'>) {
  const [text, setText] = useState(value == null || Number.isNaN(value) ? '' : String(value));
  useEffect(() => {
    const parsed = text === '' ? null : Number(text);
    if (parsed !== value && !(value == null && text === '')) setText(value == null || Number.isNaN(value) ? '' : String(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return <input type="number" step="any" className={className} value={text} {...rest}
    onChange={e => { setText(e.target.value); onChange(e.target.value === '' ? null : Number(e.target.value)); }} />;
}

function FieldOptions({ fields, optionValue = (f: Field) => f.name }: { fields: Field[]; optionValue?: (f: Field) => string }) {
  const groups = [...new Set(fields.map(f => f.group || 'Columns'))];
  return <>{groups.map(g => (
    <optgroup key={g} label={g}>
      {fields.filter(f => (f.group || 'Columns') === g).map(f => <option key={f.name} value={optionValue(f)} title={f.description || f.name}>{f.label}</option>)}
    </optgroup>
  ))}</>;
}

/* ---------- Groups and conditions ---------- */
export function GroupView({ g, depth, prefix, onRemove }: { g: Group; depth: number; prefix?: string; onRemove?: () => void }) {
  const { changed } = useB();
  const tg = useTarget({ k: 'group', g, depth }, g.id);
  const joiner = g.mode === 'ALL' ? 'and' : 'or';
  const removeAt = (i: number) => { g.children.splice(i, 1); changed(); };
  return (
    <div className={`group d${Math.min(depth, 2)}${tg.cls}`} {...tg.props}>
      <div className="group-head">
        {prefix && <span>{prefix}</span>}
        <select value={g.mode} aria-label="How conditions combine" onChange={e => { g.mode = e.target.value as Group['mode']; changed(); }}>
          <option value="ALL">all</option><option value="ANY">any</option><option value="NONE">none</option>
        </select>
        <span>of the following are true</span>
        {onRemove && <button className="icon-btn" onClick={onRemove} aria-label="Remove group" title="Remove group"><TrashIcon /></button>}
      </div>
      <div className="group-body">
        {g.children.length ? g.children.map((c, i) => (
          <div key={c.id} style={{ display: 'contents' }}>
            {i > 0 && <div className="joiner" aria-hidden="true">{joiner}</div>}
            {c.type === 'group'
              ? <GroupView g={c} depth={depth + 1} onRemove={() => removeAt(i)} />
              : <CondView c={c} parent={g} onRemove={() => removeAt(i)} />}
          </div>
        )) : <p className="empty-note">This group is empty. Drop a column here, or add a condition.</p>}
      </div>
      <div className="group-foot">
        <button className="add-btn" onClick={() => { g.children.push(C()); changed(); }}>+ Condition</button>
        {depth < 2 && <button className="add-btn" onClick={() => { g.children.push(G('ANY', [C()])); changed(); }}>+ Group</button>}
      </div>
    </div>
  );
}

function CondView({ c, parent, onRemove }: { c: Condition; parent: Group; onRemove: () => void }) {
  const { scope, changed, incomplete, period } = useB();
  const tc = useTarget({ k: 'cond', c, parent, part: 'field' }, c.id);
  const tv = useTarget({ k: 'cond', c, parent, part: 'value' }, `${c.id}:v`);
  const f = scope.fd(c.field);
  let hint: ReactNode = null;
  if (f && (c.operator === 'NEQ' || c.operator === 'NOT_IN'))
    hint = <p className="hint">Rows with an empty {lc(f.label)} won't match this either. To keep them, put this in an <b>any</b> group with "{lc(f.label)} is empty".</p>;
  else if (f && c.operator === 'IN_SUBMISSION_PERIOD')
    hint = <p className="hint">Uses the contest's submission period. When a contest's submission period isn't different, this is the contest period.</p>;
  else if (f && c.operator === 'IN_CONTEST_PERIOD')
    hint = <p className="hint">{period?.start || period?.end
      ? <>Uses this contest's dates ({fmtDate(period.start) || '…'} to {fmtDate(period.end) || '…'}).</>
      : <>Uses the dates of whichever contest runs the rule, so one rule works for every contest.</>}</p>;
  return (
    <div className={`cond${incomplete.has(c.id) ? ' incomplete' : ''}${tc.cls}`} {...tc.props}>
      <div className="cond-row">
        <select className="sel-field" aria-label="Field" value={f ? c.field : ''} onChange={e => {
          const nf = scope.fd(e.target.value)!;
          c.field = nf.name; c.operator = OPS[nf.type][0][0]; c.value = defaultValue(nf, c.operator); changed();
        }}>
          {!f && <option value="" disabled>{c.field ? `${c.field} (not available)` : 'Choose a field'}</option>}
          <FieldOptions fields={scope.fields} />
        </select>
        {f ? (
          <select aria-label="Operator" value={c.operator} onChange={e => {
            const prev = c.operator;
            c.operator = e.target.value;
            if (shape(prev) !== shape(c.operator)) c.value = defaultValue(f, c.operator);
            changed();
          }}>
            {OPS[f.type].map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        ) : <select disabled aria-label="Operator"><option>operator</option></select>}
        {f && shape(c.operator) !== 'none' && shape(c.operator) !== 'period' && <span className={`cond-val${tv.cls}`} {...tv.props}><ValueInput c={c} f={f} /></span>}
        <button className="icon-btn" onClick={onRemove} aria-label="Remove condition" title="Remove condition"><TrashIcon /></button>
      </div>
      {hint}
    </div>
  );
}

function RelInputs({ v, within }: { v: Extract<CondValue, { type: 'relative_date' | 'window' }>; within: boolean }) {
  const { changed } = useB();
  return <>
    <NumInput className="num-s" min={0} aria-label="Amount" value={v.amount} onChange={n => { v.amount = n; changed(); }} />
    <select aria-label="Unit" value={v.unit} onChange={e => { v.unit = e.target.value as any; changed(); }}>
      {UNITS.map(u => <option key={u} value={u}>{u}</option>)}
    </select>
    {within || v.type !== 'relative_date'
      ? <span className="word">before</span>
      : <select aria-label="Before or after" value={v.dir} onChange={e => { v.dir = e.target.value as any; changed(); }}>
        <option value="before">before</option><option value="after">after</option>
      </select>}
    <select aria-label="Contest date" value={v.anchor} onChange={e => { v.anchor = e.target.value as any; changed(); }}>
      {ANCHORS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
    </select>
  </>;
}

function ValueInput({ c, f }: { c: Condition; f: Field }) {
  const { scope, changed } = useB();
  const s = shape(c.operator);
  const v = c.value;
  if (s === 'none' || s === 'period' || !v) return null;
  if (v.type === 'window') return <RelInputs v={v} within />;
  if (v.type === 'literal' && f.type === 'ENUM') {
    if (s === 'list') {
      const list = (Array.isArray(v.value) ? v.value : []) as string[];
      const rest = (f.values || []).filter(x => !list.includes(x.value));
      return (
        <div className="chips">
          {list.map(k => <span className="chip" key={k}>{enumLabel(f, k)}
            <button aria-label={`Remove ${enumLabel(f, k)}`} onClick={() => { v.value = list.filter(x => x !== k); changed(); }}>×</button></span>)}
          {rest.length > 0 && <select className="sel-add" aria-label="Add a value" value="" onChange={e => { if (e.target.value) { v.value = [...list, e.target.value]; changed(); } }}>
            <option value="">+ Add value</option>
            {rest.map(x => <option key={x.value} value={x.value}>{x.label}</option>)}
          </select>}
        </div>
      );
    }
    return (
      <select aria-label="Value" value={(v.value as string) || ''} onChange={e => { v.value = e.target.value; changed(); }}>
        {!v.value && <option value="" disabled>Choose a value</option>}
        {(f.values || []).map(x => <option key={x.value} value={x.value}>{x.label}</option>)}
      </select>
    );
  }
  if (v.type === 'literal' && f.type === 'STRING')
    return <input type="text" aria-label="Value" placeholder="Enter text" value={(v.value as string) ?? ''} onChange={e => { v.value = e.target.value; changed(); }} />;
  if (v.type === 'literal' && s === 'range') {
    const arr = (Array.isArray(v.value) ? v.value : [null, null]) as any[];
    const set = (i: number, x: any) => { arr[i] = x; v.value = [...arr]; changed(); };
    return f.type === 'DATE'
      ? <><input type="date" aria-label="From" value={arr[0] || ''} onChange={e => set(0, e.target.value)} />
        <span className="word">and</span><input type="date" aria-label="To" value={arr[1] || ''} onChange={e => set(1, e.target.value)} /></>
      : <><NumInput aria-label="From" value={arr[0]} onChange={n => set(0, n)} />
        <span className="word">and</span><NumInput aria-label="To" value={arr[1]} onChange={n => set(1, n)} /></>;
  }
  // Single value: a typed value, another field, or (dates) a date relative to the contest
  const modes: [string, string][] = f.type === 'DATE'
    ? [['literal', 'a date'], ['relative_date', 'relative to contest'], ['field', 'another field']]
    : [['literal', 'a number'], ['field', 'another field']];
  const setMode = (m: string) => {
    c.value = m === 'relative_date' ? { type: 'relative_date', amount: 1, unit: 'months', dir: 'before', anchor: 'contest.start_date' }
      : m === 'field' ? { type: 'field', field: '' }
      : lit(f.type === 'DATE' ? '' : null);
    changed();
  };
  let input: ReactNode;
  if (v.type === 'relative_date') input = <RelInputs v={v} within={false} />;
  else if (v.type === 'field') input = (
    <select aria-label="Other field" value={scope.fd(v.field) ? v.field : ''} onChange={e => { v.field = e.target.value; changed(); }}>
      {!scope.fd(v.field) && <option value="" disabled>Choose a field</option>}
      <FieldOptions fields={scope.fields.filter(x => x.type === f.type && x.name !== f.name)} />
    </select>
  );
  else if (f.type === 'DATE') input = <input type="date" aria-label="Date" value={(v.value as string) || ''} onChange={e => { v.value = e.target.value; changed(); }} />;
  else input = <NumInput aria-label="Value" value={v.value as number | null} onChange={n => { v.value = n; changed(); }} />;
  return <>
    <select aria-label="Compare with" value={v.type} onChange={e => setMode(e.target.value)}>
      {modes.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
    </select>
    {input}
  </>;
}

/* ---------- Expressions: every slot only offers choices of the type it needs ---------- */
const slotPlaceholder = (t: string) => ({ NUMBER: '+ Number', TEXT: '+ Text', DATE: '+ Date' } as Record<string, string>)[t] || '+ Choose…';

function PickerOptions({ expected, caseDepth }: { expected: ValueType | 'ANY'; caseDepth: number }) {
  const { scope } = useB();
  const fits = (t: string) => expected === 'ANY' || t === 'T' || t === expected;
  const fns = (cat: string) => Object.entries(FUNCS).filter(([, s]) => s.cat === cat && fits(s.returns));
  const values = (['NUMBER', 'TEXT', 'DATE'] as const).filter(fits);
  return <>
    <FieldOptions fields={scope.fields.filter(f => fits(mapT(f.type)))} optionValue={f => `field:${f.name}`} />
    {values.length > 0 && <optgroup label="Type a value">{values.map(t => <option key={t} value={`lit:${t}`}>{TYPE_LABEL[t]}…</option>)}</optgroup>}
    {fits('DATE') && <optgroup label="Contest dates">{ANCHORS.map(([k, l]) => <option key={k} value={`param:${k}`}>{l[0].toUpperCase() + l.slice(1)}</option>)}</optgroup>}
    {fns('Maths').length > 0 && <optgroup label="Maths">{fns('Maths').map(([k, s]) => <option key={k} value={`fn:${k}`}>{`${s.label}  ${s.name}`}</option>)}</optgroup>}
    {fns('Functions').length > 0 && <optgroup label="Functions">{fns('Functions').map(([k, s]) => <option key={k} value={`fn:${k}`} title={s.note}>{s.label}</option>)}</optgroup>}
    {caseDepth < 2 && <optgroup label="Logic"><option value="case">If / then (CASE)</option></optgroup>}
  </>;
}

export function ExprView({ e, expected, cd = 0, parentInfix = false, label }: {
  e: Expr; expected: ValueType | 'ANY'; cd?: number; parentInfix?: boolean; label: string;
}) {
  const ts = useTarget({ k: 'slot', e, expected, canCase: cd < 2 }, e.id);
  const inner = <ExprInner e={e} expected={expected} cd={cd} parentInfix={parentInfix} label={label} />;
  return e.type === 'case'
    ? <div className={`drop-slot block${ts.cls}`} {...ts.props}>{inner}</div>
    : <span className={`drop-slot${ts.cls}`} {...ts.props}>{inner}</span>;
}

function ExprInner({ e, expected, cd, parentInfix, label }: {
  e: Expr; expected: ValueType | 'ANY'; cd: number; parentInfix: boolean; label: string;
}) {
  const { scope, changed } = useB();
  const set = (choice: string) => { become(e, choice); changed(); };
  const clear = <button className="x" onClick={() => set('empty')} aria-label={`Clear ${label}`} title="Clear">×</button>;

  if (e.type === 'empty') return (
    <select className="slot" aria-label={`Choose ${label}`} value="" onChange={ev => set(ev.target.value)}>
      <option value="" disabled>{slotPlaceholder(expected)}</option>
      <PickerOptions expected={expected} caseDepth={cd} />
    </select>
  );
  if (e.type === 'field') {
    const f = scope.fd(e.field);
    if (!f) return <span className="blk blk-missing" title="Not available in this rule">{e.field} (not available){clear}</span>;
    return <span className="blk blk-field" title={f.name}>{f.label}{clear}</span>;
  }
  if (e.type === 'literal') {
    return <span className="blk blk-lit">
      {e.kind === 'NUMBER'
        ? <NumInput aria-label={label} value={e.value as number | null} autoFocus={e.value == null} onChange={n => { e.value = n; changed(); }} />
        : <input type={e.kind === 'DATE' ? 'date' : 'text'} aria-label={label} placeholder={e.kind === 'TEXT' ? 'Text' : undefined}
          value={(e.value as string) ?? ''} onChange={ev => { e.value = ev.target.value; changed(); }} />}
      {clear}
    </span>;
  }
  if (e.type === 'param') return (
    <span className="blk blk-param">
      <select aria-label="Contest date" value={e.anchor} onChange={ev => { e.anchor = ev.target.value as any; changed(); }}>
        {ANCHORS.map(([k, l]) => <option key={k} value={k}>{l[0].toUpperCase() + l.slice(1)}</option>)}
      </select>{clear}
    </span>
  );
  if (e.type === 'call') {
    const s = FUNCS[e.fn];
    if (!s) return <span className="blk blk-missing">Unknown function {e.fn}{clear}</span>;
    const names = s.argNames || ['left side', 'right side'];
    const argT = (i: number): ValueType | 'ANY' => {
      const t = s.args[i];
      if (t !== 'T') return t;
      return expected !== 'ANY' ? expected : (e.args.map(a => inferType(a, scope)).find(Boolean) || 'ANY');
    };
    const args = e.args.map((a, i) => <ExprView key={a.id} e={a} expected={argT(i)} cd={cd} parentInfix={!!s.infix} label={names[i]} />);
    if (s.infix) return (
      <span className="blk blk-call">
        {parentInfix && <span className="br">(</span>}{args[0]}<span className="op" title={s.name}>{s.label}</span>{args[1]}{parentInfix && <span className="br">)</span>}{clear}
      </span>
    );
    return (
      <span className="blk blk-call">
        <span className="fn">{s.label}</span><span className="br">(</span>
        {args.map((a, i) => <span key={i} style={{ display: 'contents' }}>{i > 0 && <span className="comma">,</span>}{a}</span>)}
        {s.scale && <><span className="comma">,</span>
          <select className="dp" aria-label="Decimal places" value={String(e.dp ?? 0)} onChange={ev => { e.dp = Number(ev.target.value); changed(); }}>
            {[0, 1, 2, 3].map(n => <option key={n} value={n}>{n} dp</option>)}
          </select></>}
        <span className="br">)</span>{clear}
      </span>
    );
  }
  if (e.type === 'case') {
    const bt = expected !== 'ANY' ? expected : (inferType(e, scope) || 'ANY');
    return (
      <div className="blk-case">
        <div className="case-title">If / then <span className="case-note">First match wins</span>{clear}</div>
        {e.whens.map((w, i) => (
          <div className="cw" key={w.id}>
            <GroupView g={w.when} depth={1} prefix="When" />
            <div className="cw-then"><span className="kw">then</span>
              <ExprView e={w.then} expected={bt} cd={cd + 1} label={`result ${i + 1}`} />
              {e.whens.length > 1 && <button className="icon-btn" aria-label={`Remove When ${i + 1}`} title="Remove this When"
                onClick={() => { e.whens.splice(i, 1); changed(); }}><TrashIcon /></button>}
            </div>
          </div>
        ))}
        <div><button className="add-btn" onClick={() => { e.whens.push({ id: nid(), when: G('ALL', [C()]), then: X() }); changed(); }}>+ When</button></div>
        <div className="cw-else"><span className="kw">Otherwise</span><ExprView e={e.else} expected={bt} cd={cd + 1} label="otherwise result" /></div>
      </div>
    );
  }
  return null;
}
