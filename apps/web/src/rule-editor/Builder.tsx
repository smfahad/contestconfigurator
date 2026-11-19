import { Fragment, createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import {
  AGGS, ANCHORS, COMPARE_OPS, FUNCS, OPS, OP_SYMBOL, TYPE_LABEL, UNITS, C, G, K, X, become, defaultValue, enumLabel, fmtDate, inferType, lc, lit, mapT, nid,
  shape, type AggFn, type Compare, type CondValue, type Condition, type Expr, type Field, type Group, type Scope, type ValueType,
} from '@cc/rule-engine';
import { useDropZone, type DragItem } from './dnd.ts';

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
}
const Ctx = createContext<BuilderCtx>(null as any);
export const BuilderProvider = Ctx.Provider;
const useB = () => useContext(Ctx);

const TrashIcon = () => (
  <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M2.5 4h11M6 4V2.5h4V4M4 4l.7 9.5h6.6L12 4M6.8 7v4M9.2 7v4" />
  </svg>
);

/** A number box that lets people type "0." or "-" without the value jumping */
export function NumInput({ value, onChange, className, ...rest }: {
  value: number | null | undefined; onChange: (v: number | null) => void; className?: string; 'aria-label': string; min?: number; autoFocus?: boolean;
}) {
  const [text, setText] = useState(value == null || Number.isNaN(value) ? '' : String(value));
  useEffect(() => {
    const parsed = text === '' ? null : Number(text);
    if (parsed !== value && !(value == null && text === '')) setText(value == null || Number.isNaN(value) ? '' : String(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return <input type="number" step="any" className={className} value={text} {...rest}
    onChange={e => { setText(e.target.value); onChange(e.target.value === '' ? null : Number(e.target.value)); }} />;
}

/* ---------- Groups and conditions ---------- */
export function GroupView({ g, depth, prefix, onRemove }: { g: Group; depth: number; prefix?: string; onRemove?: () => void }) {
  const { scope, changed } = useB();
  const joiner = g.mode === 'ALL' ? 'AND' : 'OR';
  const removeAt = (i: number) => { g.children.splice(i, 1); changed(); };
  const blank = g.children.find((c): c is Condition => c.type === 'condition' && !c.field);
  const empty = g.children.length === 0 || (g.children.length === 1 && !!blank);
  // A dropped column fills the blank condition or becomes a new one; a dropped connector becomes a new group inside this one
  const body = useDropZone(
    i => (i.kind === 'field' && !!scope.fd(i.name)) || (i.kind === 'mode' && depth < 2) || i.kind === 'compare',
    i => {
      if (i.kind === 'compare') {
        // A formula condition takes the blank starter condition's place, or goes at the end
        if (blank && g.children.length === 1) g.children[0] = K(); else g.children.push(K());
      } else if (i.kind === 'field') {
        const f = scope.fd(i.name)!;
        const op = OPS[f.type][0][0];
        if (blank) { blank.field = f.name; blank.operator = op; blank.value = defaultValue(f, op); }
        else g.children.push(C(f.name, op, defaultValue(f, op)));
      } else if (i.kind === 'mode') {
        // A group that only holds the blank starter condition gets the new group in its place
        if (blank && g.children.length === 1) g.children[0] = G(i.mode, [C()]);
        else g.children.push(G(i.mode, [C()]));
      }
      changed();
    });
  // Dropping AND / OR / NOT on a bracket or on the joining word changes how this group's conditions combine
  const head = useDropZone(i => i.kind === 'mode', i => { if (i.kind === 'mode') { g.mode = i.mode; changed(); } });
  const modeTip = 'Drop AND, OR or NOT here to change how the conditions combine';
  return (
    <span className={`tok-group d${Math.min(depth, 2)}${body.cls}`} {...body.props}>
      {prefix && <span className="pill">{prefix}</span>}
      {g.mode === 'NONE' && <span className={`pill pill-mode${head.cls}`} {...head.props} title={modeTip}>NOT</span>}
      <span className={`pill pill-mode${head.cls}`} {...head.props} title={modeTip}>(</span>
      {empty
        ? <span className="canvas-empty"><b>Drag &amp; Drop here to create the rule</b><span>Use Rule elements</span></span>
        : g.children.map((c, i) => (
          <Fragment key={c.id}>
            {i > 0 && <span className={`pill pill-mode${head.cls}`} {...head.props} title={modeTip}>{joiner}</span>}
            {c.type === 'group'
              ? <GroupView g={c} depth={depth + 1} onRemove={() => removeAt(i)} />
              : c.type === 'compare' ? <CompareView c={c} onRemove={() => removeAt(i)} />
              : <CondView c={c} onRemove={() => removeAt(i)} />}
          </Fragment>
        ))}
      <span className="pill pill-mode">)</span>
      {onRemove && <button className="icon-btn" onClick={onRemove} aria-label="Remove group" title="Remove group"><TrashIcon /></button>}
    </span>
  );
}

function CondView({ c, onRemove }: { c: Condition; onRemove: () => void }) {
  const { scope, changed, incomplete, period } = useB();
  const f = scope.fd(c.field);
  const setField = (nf: Field) => { c.field = nf.name; c.operator = OPS[nf.type][0][0]; c.value = defaultValue(nf, c.operator); changed(); };
  const setOperator = (f: Field, op: string) => {
    const prev = c.operator;
    c.operator = op;
    if (shape(prev) !== shape(op)) c.value = defaultValue(f, op);
    changed();
  };
  // A dropped column replaces the field; a dropped operator replaces the operator if it suits the field's type
  const zone = useDropZone(
    i => (i.kind === 'field' && !!scope.fd(i.name)) || (i.kind === 'op' && !!f && OPS[f.type].some(([k]) => k === i.op)),
    i => { if (i.kind === 'field') setField(scope.fd(i.name)!); else if (i.kind === 'op' && f) setOperator(f, i.op); });
  let hint: ReactNode = null;
  if (f && (c.operator === 'NEQ' || c.operator === 'NOT_IN'))
    hint = <span className="hint tok-hint">Rows with an empty {lc(f.label)} won't match this either. To keep them, put this in an <b>any</b> group with "{lc(f.label)} is empty".</span>;
  else if (f && c.operator === 'IN_SUBMISSION_PERIOD')
    hint = <span className="hint tok-hint">Uses the contest's submission period. When a contest's submission period isn't different, this is the contest period.</span>;
  else if (f && c.operator === 'IN_CONTEST_PERIOD')
    hint = <span className="hint tok-hint">{period?.start || period?.end
      ? <>Uses this contest's dates ({fmtDate(period.start) || '…'} to {fmtDate(period.end) || '…'}).</>
      : <>Uses the dates of whichever contest runs the rule, so one rule works for every contest.</>}</span>;
  return (
    <span className={`tok-cond${incomplete.has(c.id) ? ' incomplete' : ''}${zone.cls}`} {...zone.props}>
      {f
        ? <span className="pill pill-field" title={f.name}>{f.label}</span>
        : <span className="drop-ph">{c.field ? `${c.field} (not available)` : 'Drag a column here'}</span>}
      {f
        ? <span className="pill pill-op" title={`${OPS[f.type].find(([k]) => k === c.operator)?.[1] ?? c.operator}. Drop an operator here to change it.`}>{OP_SYMBOL[c.operator] ?? c.operator}</span>
        : <span className="drop-ph dim">then an operator</span>}
      {f && <ValueInput c={c} f={f} />}
      <button className="icon-btn" onClick={onRemove} aria-label="Remove condition" title="Remove condition"><TrashIcon /></button>
      {hint}
    </span>
  );
}

/** A formula condition (D-061): a formula on each side, compared as numbers */
function CompareView({ c, onRemove }: { c: Compare; onRemove: () => void }) {
  const { changed, incomplete } = useB();
  const ops = OPS.NUMBER.filter(([k]) => (COMPARE_OPS as readonly string[]).includes(k));
  // A dropped number operator changes how the two sides compare
  const zone = useDropZone(i => i.kind === 'op' && ops.some(([k]) => k === i.op), i => { if (i.kind === 'op') { c.operator = i.op; changed(); } });
  return (
    <span className={`tok-cond tok-compare${incomplete.has(c.id) ? ' incomplete' : ''}${zone.cls}`} {...zone.props}>
      <span className="pill">Formula</span>
      {/* cd=2: If / then can't go inside a formula condition */}
      <ExprView e={c.left} expected="NUMBER" cd={2} label="left formula" />
      <Choice label="Compare" options={ops.map(([k, l]) => [k, `${OP_SYMBOL[k] ?? k}  ${l}`] as [string, string])} value={c.operator}
        onPick={k => { c.operator = k; changed(); }} />
      <ExprView e={c.right} expected="NUMBER" cd={2} label="right formula" />
      <button className="icon-btn" onClick={onRemove} aria-label="Remove formula condition" title="Remove formula condition"><TrashIcon /></button>
    </span>
  );
}

/** A short pick-list (compare with, unit, contest date…) as a dropdown */
function Choice<T extends string | number>({ label, options, value, onPick }: {
  label: string; options: [T, string][]; value: T | null | undefined; onPick: (k: T) => void;
}) {
  return (
    <select aria-label={label} value={value == null ? '' : String(value)} onChange={e => onPick(options.find(([k]) => String(k) === e.target.value)![0])}>
      {value == null && <option value="" disabled>Choose…</option>}
      {options.map(([k, l]) => <option key={String(k)} value={String(k)}>{l}</option>)}
    </select>
  );
}

function RelInputs({ v, within }: { v: Extract<CondValue, { type: 'relative_date' | 'window' }>; within: boolean }) {
  const { changed } = useB();
  return <>
    <NumInput className="num-s" min={0} aria-label="Amount" value={v.amount} onChange={n => { v.amount = n; changed(); }} />
    <Choice label="Unit" options={UNITS.map(u => [u, u] as [string, string])} value={v.unit} onPick={u => { v.unit = u as any; changed(); }} />
    {within || v.type !== 'relative_date'
      ? <span className="word">before</span>
      : <Choice label="Before or after" options={[['before', 'before'], ['after', 'after']]} value={v.dir} onPick={d => { v.dir = d as any; changed(); }} />}
    <Choice label="Contest date" options={ANCHORS as [string, string][]} value={v.anchor} onPick={a => { v.anchor = a as any; changed(); }} />
  </>;
}

/** "Compare with another field": also takes a column dropped on it, if it's the same type */
function OtherField({ v, f }: { v: Extract<CondValue, { type: 'field' }>; f: Field }) {
  const { scope, changed } = useB();
  const fits = (name: string) => { const x = scope.fd(name); return !!x && x.type === f.type && x.name !== f.name; };
  const zone = useDropZone(i => i.kind === 'field' && fits(i.name), i => { if (i.kind === 'field') { v.field = i.name; changed(); } });
  return (
    <span className={`dz-wrap${zone.cls}`} {...zone.props}>
      {scope.fd(v.field) ? <span className="pill pill-field">{scope.fd(v.field)!.label}</span> : <span className="drop-ph">Drag a column here</span>}
    </span>
  );
}

/** The "Sum of / Count of…" choice of an aggregated metric; also takes an aggregation dropped on it */
export function AggPicker({ a }: { a: { fn: AggFn } }) {
  const { changed } = useB();
  const zone = useDropZone(i => i.kind === 'agg', i => { if (i.kind === 'agg') { a.fn = i.fn; changed(); } });
  return (
    <span className={`dz-wrap${zone.cls}`} {...zone.props}>
      <span className="pill pill-op" title="Drop an aggregation here to change it">{AGGS[a.fn].label}</span>
    </span>
  );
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
      // Chosen values show as removable chips; the dropdown adds another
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
  else if (v.type === 'field') input = <OtherField v={v} f={f} />;
  else if (f.type === 'DATE') input = <input type="date" aria-label="Date" value={(v.value as string) || ''} onChange={e => { v.value = e.target.value; changed(); }} />;
  else input = <NumInput aria-label="Value" value={v.value as number | null} onChange={n => { v.value = n; changed(); }} />;
  return <>
    <Choice label="Compare with" options={modes} value={v.type} onPick={setMode} />
    {input}
  </>;
}

/* ---------- Expressions: every slot only offers choices of the type it needs ---------- */
const slotPlaceholder = (t: string) => ({ NUMBER: 'Drag a column, number or formula here', TEXT: 'Drag a column or text here', DATE: 'Drag a date column or contest date here' } as Record<string, string>)[t] || 'Drag an element here';

export function ExprView({ e, expected, cd = 0, parentInfix = false, label }: {
  e: Expr; expected: ValueType | 'ANY'; cd?: number; parentInfix?: boolean; label: string;
}) {
  const { scope, changed } = useB();
  const set = (choice: string) => { become(e, choice); changed(); };
  const clear = <button className="x" onClick={() => set('empty')} aria-label={`Clear ${label}`} title="Clear">×</button>;

  // Empty slots and single values take a dropped item that fits; functions and If / then are never
  // overwritten, so a drop can't wipe out something already built (drop on their empty slots instead)
  const fitsHere = (t: ValueType | 'T') => expected === 'ANY' || t === 'T' || t === expected;
  const zone = useDropZone(
    i => (e.type === 'empty' || e.type === 'field' || e.type === 'literal' || e.type === 'param')
      && (i.kind === 'field' ? (() => { const f = scope.fd(i.name); return !!f && fitsHere(mapT(f.type)); })()
        : i.kind === 'expr' && fitsHere(i.returns) && (i.choice !== 'case' || cd < 2)),
    i => { if (i.kind === 'field') set(`field:${i.name}`); else if (i.kind === 'expr') set(i.choice); });

  if (e.type === 'empty') return (
    <span className={`dz-wrap${zone.cls}`} {...zone.props}>
      <span className="drop-ph" aria-label={`Drop ${label} here`}>{slotPlaceholder(expected)}</span>
    </span>
  );
  if (e.type === 'field') {
    const f = scope.fd(e.field);
    if (!f) return <span className={`blk blk-missing${zone.cls}`} {...zone.props} title="Not available in this rule">{e.field} (not available){clear}</span>;
    return <span className={`blk blk-field${zone.cls}`} {...zone.props} title={f.name}>{f.label}{clear}</span>;
  }
  if (e.type === 'literal') {
    return <span className={`blk blk-lit${zone.cls}`} {...zone.props}>
      {e.kind === 'NUMBER'
        ? <NumInput aria-label={label} value={e.value as number | null} autoFocus={e.value == null} onChange={n => { e.value = n; changed(); }} />
        : <input type={e.kind === 'DATE' ? 'date' : 'text'} aria-label={label} placeholder={e.kind === 'TEXT' ? 'Text' : undefined}
          value={(e.value as string) ?? ''} onChange={ev => { e.value = ev.target.value; changed(); }} />}
      {clear}
    </span>;
  }
  if (e.type === 'param') return (
    <span className={`blk blk-param${zone.cls}`} {...zone.props}>
      <Choice label="Contest date" options={ANCHORS.map(([k, l]) => [k, l[0].toUpperCase() + l.slice(1)] as [string, string])} value={e.anchor}
        onPick={a => { e.anchor = a as any; changed(); }} />{clear}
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
          <Choice label="Decimal places" options={[0, 1, 2, 3].map(n => [n, `${n} dp`] as [number, string])} value={e.dp ?? 0} onPick={n => { e.dp = n; changed(); }} /></>}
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
