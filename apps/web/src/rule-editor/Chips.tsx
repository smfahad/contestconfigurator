import { useState, type DragEvent, type KeyboardEvent } from 'react';
import {
  ANCHORS, CMP_SYMBOL, FUNCS, KEYWORD_LABEL, MATH_SYMBOL, UNITS, elementTokens, enumLabel, tokenEmpty,
  type ChipParse, type Element, type Field, type Scope, type Token,
} from '@cc/rule-engine';
import { CHIP, currentDrag, readElement, useDrag } from './dnd.ts';
import { NumInput } from './Builder.tsx';

/*
 * The Chips canvas: the rule as a free row of chips, like the PRUForce "Create Rule Here" box.
 * Elements can be dropped anywhere in the row, chips can be dragged to move them, and an
 * empty slot (dashed) is filled by dropping onto it. The parse runs on every change, and
 * anything that doesn't read correctly is marked on the chip at fault.
 */

export interface Cursor { at: number; hole?: string }

interface Props {
  label: string;
  tokens: Token[];
  onChange: (tokens: Token[]) => void;
  parse: ChipParse<unknown>;
  scope: Scope;
  allow: (el: Element) => true | string;
  /** Where clicks on the palette land; null when another canvas has focus */
  cursor: Cursor | null;
  onCursor: (c: Cursor) => void;
  onRefused: (why: string) => void;
}

/** Drops the element's chips at the cursor, filling the empty slot if one is selected */
export function insertAt(tokens: Token[], cur: Cursor, el: Element): { tokens: Token[]; cursor: Cursor } {
  const add = elementTokens(el);
  const hi = cur.hole ? tokens.findIndex(t => t.id === cur.hole) : -1;
  const at = hi >= 0 ? hi : Math.min(cur.at, tokens.length);
  const next = [...tokens.slice(0, at), ...add, ...tokens.slice(hi >= 0 ? at + 1 : at)];
  // Templates such as LEAST ( … , … ) select their first empty slot
  const firstHole = add.find(t => t.t === 'hole');
  return { tokens: next, cursor: firstHole ? { at: at + add.indexOf(firstHole), hole: firstHole.id } : { at: at + add.length } };
}

export function ChipCanvas({ label, tokens, onChange, parse, scope, allow, cursor, onCursor, onRefused }: Props) {
  const { dragging, setDragging } = useDrag();
  const [overGap, setOverGap] = useState<number | null>(null);
  const [overHole, setOverHole] = useState<string | null>(null);
  const errIds = new Set(parse.errors.map(e => e.tokenId).filter(Boolean));
  const set = (t: Token, patch: Partial<Token>) => onChange(tokens.map(x => (x.id === t.id ? { ...x, ...patch } as Token : x)));
  const remove = (i: number) => { onChange(tokens.filter((_, j) => j !== i)); onCursor({ at: i }); };

  const takes = (d: typeof dragging) => !!d && ('chip' in d || allow(d.el) === true);
  const canTake = takes(dragging);
  const dropElement = (e: DragEvent, at: number, hole?: string) => {
    e.preventDefault(); e.stopPropagation();
    setOverGap(null); setOverHole(null);
    const chipId = e.dataTransfer.getData(CHIP);
    setDragging(null);
    if (chipId) {
      const from = tokens.findIndex(t => t.id === chipId);
      if (from < 0) return;
      const moving = tokens[from];
      const rest = tokens.filter((_, j) => j !== from);
      let to = at > from ? at - 1 : at;
      if (hole) { const hi = rest.findIndex(t => t.id === hole); rest.splice(hi, 1); to = hi; }
      onChange([...rest.slice(0, to), moving, ...rest.slice(to)]);
      onCursor({ at: to + 1 });
      return;
    }
    const el = readElement(e);
    if (!el) return;
    const ok = allow(el);
    if (ok !== true) return onRefused(ok);
    const r = insertAt(tokens, { at, hole }, el);
    onChange(r.tokens);
    onCursor(r.cursor);
  };
  const over = (e: DragEvent) => {
    const d = currentDrag();
    if (!takes(d)) return false;
    e.preventDefault(); e.stopPropagation();
    e.dataTransfer.dropEffect = d && 'chip' in d ? 'move' : 'copy';
    return true;
  };

  const gap = (at: number) => (
    <span key={`g${at}`} className={`chip-gap${overGap === at ? ' over' : ''}${canTake ? ' live' : ''}${cursor && !cursor.hole && cursor.at === at ? ' caret' : ''}`}
      onDragEnter={e => { if (over(e) && overGap !== at) setOverGap(at); }}
      onDragOver={e => { if (over(e) && overGap !== at) setOverGap(at); }}
      onDragLeave={() => setOverGap(g => (g === at ? null : g))}
      onDrop={e => dropElement(e, at)}
      onClick={e => { e.stopPropagation(); onCursor({ at }); }} aria-hidden="true" />
  );

  const onKey = (e: KeyboardEvent, i: number) => {
    if ((e.key === 'Delete' || e.key === 'Backspace') && e.target === e.currentTarget) { e.preventDefault(); remove(i); }
    else if (e.key === 'ArrowLeft' && e.target === e.currentTarget) (e.currentTarget.previousElementSibling?.previousElementSibling as HTMLElement | null)?.focus();
    else if (e.key === 'ArrowRight' && e.target === e.currentTarget) (e.currentTarget.nextElementSibling?.nextElementSibling as HTMLElement | null)?.focus();
  };

  return (
    <div className={`chip-canvas${canTake ? ' live' : ''}${cursor ? ' focused' : ''}`} role="group" aria-label={label}
      onClick={() => onCursor({ at: tokens.length })}
      onDragEnter={e => { over(e); }}
      onDragOver={e => { if (over(e) && overGap !== tokens.length) setOverGap(tokens.length); }}
      onDrop={e => dropElement(e, tokens.length)}>
      {!tokens.length && <p className="chip-empty">Drag &amp; drop here to create the rule<br /><span>Use rule elements</span></p>}
      {tokens.map((t, i) => (
        <span key={t.id} style={{ display: 'contents' }}>
          {gap(i)}
          <span className={`tchip tc-${t.t}${errIds.has(t.id) ? ' err' : ''}${tokenEmpty(t) ? ' empty' : ''}${cursor?.hole === t.id ? ' sel' : ''}${overHole === t.id ? ' over' : ''}`}
            tabIndex={0} draggable title={chipTitle(t, scope)} data-id={t.id}
            onDragStart={e => { e.stopPropagation(); e.dataTransfer.setData(CHIP, t.id); e.dataTransfer.effectAllowed = 'move'; setDragging({ chip: t.id }); }}
            onDragEnd={() => setDragging(null)}
            onDragEnter={t.t === 'hole' ? e => { if (over(e)) setOverHole(t.id); } : undefined}
            onDragOver={t.t === 'hole' ? e => { if (over(e)) setOverHole(t.id); } : undefined}
            onDragLeave={t.t === 'hole' ? () => setOverHole(null) : undefined}
            onDrop={t.t === 'hole' ? e => dropElement(e, i, t.id) : undefined}
            onClick={e => { e.stopPropagation(); onCursor(t.t === 'hole' ? { at: i, hole: t.id } : { at: i + 1 }); }}
            onKeyDown={e => onKey(e, i)}>
            <ChipBody t={t} field={parse.fieldOf.get(t.id)} scope={scope} set={p => set(t, p)} />
            <button type="button" className="tchip-x" aria-label={`Remove ${chipTitle(t, scope)}`} title="Remove"
              onClick={e => { e.stopPropagation(); remove(i); }}>×</button>
          </span>
        </span>
      ))}
      {gap(tokens.length)}
    </div>
  );
}

function chipTitle(t: Token, scope: Scope) {
  switch (t.t) {
    case 'field': { const f = scope.fd(t.name); return f ? `${f.label} (${t.name})` : `${t.name} (not available)`; }
    case 'cmp': return CMP_SYMBOL[t.op];
    case 'fn': return FUNCS[t.fn]?.label || t.fn;
    case 'hole': return 'Empty slot: drop something here';
    default: return t.t;
  }
}

/** What's inside a chip: a label, or the input for its value */
function ChipBody({ t, field, scope, set }: { t: Token; field?: Field; scope: Scope; set: (p: any) => void }) {
  const stop = { onClick: (e: any) => e.stopPropagation(), onKeyDown: (e: any) => e.stopPropagation(), onDragStart: (e: any) => e.preventDefault(), draggable: false };
  switch (t.t) {
    case 'field': { const f = scope.fd(t.name); return <span className="tchip-l">{f?.label || t.name}</span>; }
    case 'logic': return <span className="tchip-l">{t.op}</span>;
    case 'paren': return <span className="tchip-l">{t.open ? '(' : ')'}</span>;
    case 'cmp': return <span className="tchip-l">{CMP_SYMBOL[t.op]}</span>;
    case 'math': return <span className="tchip-l">{MATH_SYMBOL[t.fn]}</span>;
    case 'fn': return <span className="tchip-l">{FUNCS[t.fn]?.label || t.fn}</span>;
    case 'kw': return <span className="tchip-l">{KEYWORD_LABEL[t.kw]}</span>;
    case 'comma': return <span className="tchip-l">,</span>;
    case 'hole': return <span className="tchip-l">?</span>;
    case 'num': return <NumInput className="tchip-in num" aria-label="Number" value={t.value} onChange={v => set({ value: v })} {...stop} />;
    case 'date': return <input type="date" className="tchip-in" aria-label="Date" value={t.value} onChange={e => set({ value: e.target.value })} {...stop} />;
    case 'text':
      if (field?.type === 'ENUM') return (
        <select className="tchip-in" aria-label={`${field.label} value`} value={t.value} onChange={e => set({ value: e.target.value })} {...stop}>
          {!t.value && <option value="" disabled>Choose a value</option>}
          {(field.values || []).map(v => <option key={v.value} value={v.value}>{v.label}</option>)}
        </select>
      );
      return <input type="text" className="tchip-in" aria-label="Text" placeholder="Text" value={t.value} onChange={e => set({ value: e.target.value })} {...stop} />;
    case 'list': {
      if (!field) return <input type="text" className="tchip-in" aria-label="Values, separated by commas" placeholder="Values, comma separated"
        value={t.values.join(', ')} onChange={e => set({ values: e.target.value.split(',').map(s => s.trim()).filter(Boolean) })} {...stop} />;
      const rest = (field.values || []).filter(v => !t.values.includes(v.value));
      return (
        <span className="tchip-list">
          {t.values.map(k => <span key={k} className="tchip-v">{enumLabel(field, k)}
            <button type="button" aria-label={`Remove ${enumLabel(field, k)}`} onClick={e => { e.stopPropagation(); set({ values: t.values.filter(x => x !== k) }); }}>×</button></span>)}
          {rest.length > 0 && <select className="tchip-in add" aria-label="Add a value" value="" onChange={e => e.target.value && set({ values: [...t.values, e.target.value] })} {...stop}>
            <option value="">+ value</option>
            {rest.map(v => <option key={v.value} value={v.value}>{v.label}</option>)}
          </select>}
        </span>
      );
    }
    case 'param': return (
      <select className="tchip-in" aria-label="Contest date" value={t.anchor} onChange={e => set({ anchor: e.target.value })} {...stop}>
        {ANCHORS.map(([k, l]) => <option key={k} value={k}>{l[0].toUpperCase() + l.slice(1)}</option>)}
      </select>
    );
    case 'rel': return (
      <span className="tchip-rel">
        <NumInput className="tchip-in num" min={0} aria-label="Amount" value={t.amount} onChange={v => set({ amount: v })} {...stop} />
        <select className="tchip-in" aria-label="Unit" value={t.unit} onChange={e => set({ unit: e.target.value })} {...stop}>{UNITS.map(u => <option key={u}>{u}</option>)}</select>
        <select className="tchip-in" aria-label="Before or after" value={t.dir} onChange={e => set({ dir: e.target.value })} {...stop}><option>before</option><option>after</option></select>
        <select className="tchip-in" aria-label="Contest date" value={t.anchor} onChange={e => set({ anchor: e.target.value })} {...stop}>
          {ANCHORS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
      </span>
    );
  }
}

/** The problems list under a canvas. Clicking one focuses the chip at fault. */
export function ChipErrors({ parse }: { parse: ChipParse<unknown> }) {
  if (!parse.errors.length) return null;
  return (
    <ul className="chip-errors" role="alert">
      {parse.errors.map((e, i) => <li key={i}><button type="button" className="linklike" onClick={() => {
        const el = e.tokenId ? document.querySelector<HTMLElement>(`.tchip[data-id="${e.tokenId}"]`) : null;
        el?.focus();
      }}>{e.msg}</button></li>)}
    </ul>
  );
}
