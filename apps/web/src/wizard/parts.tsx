import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { PURPOSES, ruleCode, type Purpose } from '@cc/rule-engine';
import type { ContestDoc, FileRef, RuleRef } from '@cc/contest';
import { api, ApiIssues, type Lovs, type RuleInfo, type RuleListRow } from '../api.ts';
import { RuleEditor } from '../rule-editor/RuleEditor.tsx';
import { Modal, useToast } from '../ui.tsx';
import { apiUrl } from '../business.tsx';

/* Building blocks shared by the wizard steps. The doc is edited in place and changed() re-renders. */

export interface WizardCtx {
  doc: ContestDoc;
  changed: () => void;
  readOnly: boolean;
  /** The error to show for a field path, once its step has been checked */
  err: (path: string) => string | undefined;
  lovs: Lovs;
  rules: RuleListRow[];
  reloadRules: () => void;
  info: Record<string, RuleInfo>;
  addInfo: (i: RuleInfo) => void;
}
const Ctx = createContext<WizardCtx>(null as any);
export const WizardProvider = Ctx.Provider;
export const useWizard = () => useContext(Ctx);

export const SvgIcon = ({ d }: { d: string }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
);
export const PATHS = {
  pencil: 'M4 20h4L19 9l-4-4L4 16v4ZM13.5 6.5l4 4',
  bin: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6',
  up: 'M6 15l6-6 6 6',
  down: 'M6 9l6 6 6-6',
  upload: 'M12 16V4M7 9l5-5 5 5M4 17v3h16v-3',
};

/** A labelled field that shows its error once the step has been checked */
export function F({ label, required, path, children, help, className }: {
  label: ReactNode; required?: boolean; path?: string; children: ReactNode; help?: ReactNode; className?: string;
}) {
  const { err } = useWizard();
  const e = path ? err(path) : undefined;
  return (
    <div className={`f${e ? ' invalid' : ''}${className ? ` ${className}` : ''}`}>
      <span className="lbl">{label}{required && <span className="req"> *</span>}</span>
      {children}
      {e ? <span className="err" role="alert">{e}</span> : help && <span className="help muted">{help}</span>}
    </div>
  );
}

/** A collapsible card with the pencil / bin / chevron header from the screens */
export function WCard({ title, onDelete, onEdit, children, deleteLabel = 'Delete', canCollapse = true }: {
  title: ReactNode; onDelete?: () => void; onEdit?: () => void; children: ReactNode; deleteLabel?: string; canCollapse?: boolean;
}) {
  const { readOnly } = useWizard();
  const [open, setOpen] = useState(true);
  return (
    <section className="wcard">
      <div className="wcard-head">
        <h3>{title}</h3>
        {onEdit && <button className="head-btn" onClick={onEdit} disabled={readOnly} aria-label="Edit name" title="Edit name"><SvgIcon d={PATHS.pencil} /></button>}
        {onDelete && <button className="head-btn danger" onClick={onDelete} disabled={readOnly} aria-label={deleteLabel} title={deleteLabel}><SvgIcon d={PATHS.bin} /></button>}
        {canCollapse && <button className="head-btn" onClick={() => setOpen(o => !o)} aria-expanded={open} aria-label={open ? 'Collapse' : 'Expand'}><SvgIcon d={open ? PATHS.up : PATHS.down} /></button>}
      </div>
      {open && <div className="wcard-body">{children}</div>}
    </section>
  );
}

function useOutside(ref: React.RefObject<HTMLElement>, onOut: () => void, active: boolean) {
  useEffect(() => {
    if (!active) return;
    const h = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) onOut(); };
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onOut(); };
    document.addEventListener('mousedown', h);
    document.addEventListener('keydown', k);
    return () => { document.removeEventListener('mousedown', h); document.removeEventListener('keydown', k); };
  }, [active, onOut, ref]);
}

/** Places a dropdown under its button, or above it when the fixed footer leaves too little room below. */
function usePopPlacement(ref: React.RefObject<HTMLElement>, open: boolean): CSSProperties {
  const [style, setStyle] = useState<CSSProperties>({});
  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const dd = ref.current, btn = dd?.querySelector('.fake-select');
      if (!dd || !btn) return;
      const box = dd.getBoundingClientRect(), b = btn.getBoundingClientRect();
      const floor = document.querySelector('.wizard-foot')?.getBoundingClientRect().top ?? window.innerHeight;
      const ceiling = document.querySelector('.shell-top')?.getBoundingClientRect().bottom ?? 0;
      const below = floor - b.bottom - 16, above = b.top - ceiling - 16;
      setStyle(below < 240 && above > below
        ? { top: 'auto', bottom: box.bottom - b.top + 8, maxHeight: Math.min(380, above) }
        : { top: b.bottom - box.top + 8, maxHeight: Math.min(380, Math.max(below, 160)) });
    };
    place();
    window.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
    return () => { window.removeEventListener('scroll', place, true); window.removeEventListener('resize', place); };
  }, [open, ref]);
  return style;
}

export interface Option { value: string; label: string; hint?: string }

/** Chips with a checkbox dropdown. `allValue` adds an "All" choice that clears the others (D-027). */
export function MultiSelect({ options, value, onChange, placeholder = 'Select Option', allValue, selectAll, label }: {
  options: Option[]; value: string[]; onChange: (v: string[]) => void; placeholder?: string;
  allValue?: Option; selectAll?: boolean; label: string;
}) {
  const { readOnly } = useWizard();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useOutside(ref, () => setOpen(false), open);
  const popStyle = usePopPlacement(ref, open);
  const known = [...(allValue ? [allValue] : []), ...options];
  const labelOf = (v: string) => known.find(o => o.value === v)?.label || `${v} (removed)`;
  const toggle = (v: string) => {
    if (allValue && v === allValue.value) return onChange(value.includes(v) ? [] : [v]);
    const rest = value.filter(x => !allValue || x !== allValue.value);
    onChange(rest.includes(v) ? rest.filter(x => x !== v) : [...rest, v]);
  };
  const all = options.length > 0 && options.every(o => value.includes(o.value));
  return (
    <div className="dd" ref={ref}>
      <button type="button" className="fake-select" aria-label={label} aria-haspopup="listbox" aria-expanded={open} disabled={readOnly}
        onClick={() => setOpen(o => !o)}>
        {value.length ? value.map(v => (
          <span className="tag" key={v}>{labelOf(v)}
            {!readOnly && <span role="button" tabIndex={0} aria-label={`Remove ${labelOf(v)}`} className="tag-x"
              onClick={e => { e.stopPropagation(); onChange(value.filter(x => x !== v)); }}
              onKeyDown={e => { if (e.key === 'Enter') { e.stopPropagation(); onChange(value.filter(x => x !== v)); } }}
              style={{ cursor: 'pointer', padding: '2px 6px', fontSize: 16, lineHeight: 1 }}>×</span>}
          </span>
        )) : <span className="ph">{placeholder}</span>}
      </button>
      {open && (
        <div className="pop" style={popStyle} role="listbox" aria-multiselectable="true" aria-label={label}>
          {selectAll && options.length > 1 && <>
            <button type="button" className="opt" onClick={() => onChange(all ? [] : options.map(o => o.value))}>
              <input type="checkbox" readOnly checked={all} tabIndex={-1} /><span>Select All</span></button>
            <div className="opt-sep" />
          </>}
          {allValue && <button type="button" className="opt" onClick={() => toggle(allValue.value)}>
            <input type="checkbox" readOnly checked={value.includes(allValue.value)} tabIndex={-1} />
            <span className="opt-main"><span>{allValue.label}</span>{allValue.hint && <span className="opt-sub">{allValue.hint}</span>}</span></button>}
          {options.map(o => (
            <button type="button" className="opt" key={o.value} onClick={() => toggle(o.value)}>
              <input type="checkbox" readOnly checked={value.includes(o.value)} tabIndex={-1} /><span>{o.label}</span></button>
          ))}
          {!options.length && <p className="muted" style={{ padding: '8px 20px' }}>Nothing to choose yet.</p>}
        </div>
      )}
    </div>
  );
}

/** A single-select list of values, with the selected option's help text under it */
export function LovSelect({ list, value, onChange, label, placeholder = 'Select Option' }: {
  list: string; value: string | null; onChange: (v: string | null) => void; label: string; placeholder?: string;
}) {
  const { lovs, readOnly } = useWizard();
  const items = (lovs[list] || []).filter(i => i.active || i.code === value);
  const sel = items.find(i => i.code === value);
  return (
    <>
      <select aria-label={label} value={value || ''} disabled={readOnly} onChange={e => onChange(e.target.value || null)}>
        <option value="" disabled>{placeholder}</option>
        {value && !sel && <option value={value}>{value} (no longer in the list)</option>}
        {items.map(i => <option key={i.code} value={i.code}>{i.label}{i.active ? '' : ' (inactive)'}</option>)}
      </select>
      {sel?.attrs.help && <span className="help muted">{sel.attrs.help}</span>}
    </>
  );
}

const infoFromRow = (r: RuleListRow): RuleInfo => ({
  rule_version_id: r.latest_version_id!, rule_id: r.id, rule_no: r.rule_no, name: r.name, output_column: r.output_column,
  version: r.latest_version!, purpose: r.purpose, output_type: r.output_type, latest_version: r.latest_version,
  latest_version_id: r.latest_version_id, archived_at: r.archived_at,
});

/**
 * The "rule" dropdown from the screens: lists published rules of one purpose, with
 * "+ Add Rule" opening the rule builder in a popup (D-024, D-032). Stores a pinned version.
 */
export function RuleSelect({ value, onChange, purpose, label }: {
  value: RuleRef | null; onChange: (v: RuleRef | null) => void; purpose: Purpose; label: string;
}) {
  const { rules, reloadRules, info, addInfo, readOnly, doc } = useWizard();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [editor, setEditor] = useState<null | 'new' | 'edit'>(null);
  const [q, setQ] = useState('');
  const ref = useRef<HTMLDivElement>(null);
  useOutside(ref, () => setOpen(false), open);
  const popStyle = usePopPlacement(ref, open);
  const needs = PURPOSES[purpose].needs;
  const options = rules.filter(r => r.purpose === purpose && r.latest_version && !r.archived_at)
    .filter(r => !q || `${r.name} ${r.output_column}`.toLowerCase().includes(q.toLowerCase()));
  const cur = value ? info[value.rule_version_id] : null;
  const why = (r: RuleListRow) => (needs && !needs.includes(r.output_type as any)
    ? `Needs a rule that gives ${needs.map(n => (n === 'FLAG' ? 'Yes / No' : n === 'NUMBER' ? 'a number' : 'text')).join(' or ')}` : null);

  const pick = (r: RuleListRow) => { addInfo(infoFromRow(r)); onChange({ rule_id: r.id, rule_version_id: r.latest_version_id! }); setOpen(false); };
  const published = async (p: { rule_id: string; rule_version_id: string }) => {
    const d = await api.rule(p.rule_id);
    const v = d.versions.find(x => x.id === p.rule_version_id)!;
    addInfo({ rule_version_id: v.id, rule_id: d.rule.id, rule_no: d.rule.rule_no, name: v.name, output_column: v.output_column, version: v.version,
      purpose: v.purpose, output_type: v.output_type, latest_version: d.rule.latest_version, latest_version_id: d.versions[0].id, archived_at: d.rule.archived_at });
    if (v.purpose !== purpose) toast(`${v.name} is a ${PURPOSES[v.purpose].label} rule, so it can't be used here. Change its purpose to ${PURPOSES[purpose].label}.`);
    else onChange(p);
    setEditor(null);
    reloadRules();
  };

  return (
    <div className="dd" ref={ref}>
      <button type="button" className="fake-select" aria-label={label} aria-haspopup="listbox" aria-expanded={open} disabled={readOnly}
        onClick={() => setOpen(o => !o)}>
        {cur ? <span>{cur.name}</span> : value ? <span className="ph">Rule version not found</span> : <span className="ph">Select Option</span>}
      </button>
      {cur && (
        <div className="rule-meta" style={{ marginTop: 6 }}>
          <span>{ruleCode(cur.rule_no)} · <code>{cur.output_column}</code> · v{cur.version}</span>
          {cur.archived_at && <span className="badge">Archived</span>}
          {!readOnly && cur.latest_version && cur.latest_version > cur.version && cur.latest_version_id && (
            <button type="button" className="btn-link" onClick={async () => {
              await published({ rule_id: cur.rule_id, rule_version_id: cur.latest_version_id! });
            }}>v{cur.latest_version} available · Use it</button>
          )}
          {!readOnly && <button type="button" className="btn-link" onClick={() => setEditor('edit')}>Edit rule</button>}
        </div>
      )}
      {open && (
        <div className="pop" style={popStyle} role="listbox" aria-label={label}>
          <div className="pop-add"><button type="button" className="add-link" onClick={() => { setOpen(false); setEditor('new'); }}>+ Add Rule</button></div>
          {rules.filter(r => r.purpose === purpose).length > 8 && (
            <div className="pop-search"><input type="search" placeholder="Search rules" aria-label="Search rules" value={q} onChange={e => setQ(e.target.value)} autoFocus /></div>
          )}
          {options.map(r => {
            const w = why(r);
            return (
              <button type="button" key={r.id} className="opt" disabled={!!w} title={w || r.readable_text || ''} onClick={() => pick(r)}>
                <input type="radio" readOnly checked={value?.rule_id === r.id} tabIndex={-1} />
                <span className="opt-main"><span>{r.name}</span><span className="opt-sub">{w || `${ruleCode(r.rule_no)} · ${r.output_column} · v${r.latest_version}`}</span></span>
              </button>
            );
          })}
          {!options.length && <p className="muted" style={{ padding: '8px 20px' }}>No published {PURPOSES[purpose].label.toLowerCase()} rules yet. Use + Add Rule.</p>}
          {value && <><div className="opt-sep" /><button type="button" className="opt" onClick={() => { onChange(null); setOpen(false); }}>Clear selection</button></>}
        </div>
      )}
      {editor && (
        <Modal size="wide" title={editor === 'new' ? `New ${PURPOSES[purpose].label.toLowerCase()} rule` : `Edit ${cur?.name}`} onClose={() => setEditor(null)}>
          <RuleEditor mode="modal" ruleId={editor === 'edit' ? cur!.rule_id : null} initialPurpose={purpose}
            initialKind={purpose === 'DERIVATION' ? 'AGGREGATE' : 'FLAG'}
            period={{ start: doc.start_date, end: doc.end_date }}
            onPublished={published} onClose={() => setEditor(null)} />
        </Modal>
      )}
    </div>
  );
}

const readBase64 = (f: File) => new Promise<string>((res, rej) => {
  const r = new FileReader();
  r.onload = () => res(String(r.result).split(',')[1] || '');
  r.onerror = () => rej(r.error);
  r.readAsDataURL(f);
});

/** Drop zone that uploads straight away and stores a file reference (D-025, D-044) */
export function FileDrop({ kind, accept, hint, value, onChange, label }: {
  kind: 'LOGO' | 'BROCHURE' | 'PARTICIPANTS'; accept: string; hint: string; value: FileRef | null; onChange: (v: FileRef | null) => void; label: string;
}) {
  const { readOnly } = useWizard();
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problems, setProblems] = useState<string[]>([]);
  const send = async (f: File | undefined) => {
    if (!f) return;
    setBusy(true); setProblems([]);
    try {
      const r = await api.upload(kind, f.name, f.type, await readBase64(f));
      onChange({ id: r.id, name: r.name, count: r.count });
      toast(kind === 'PARTICIPANTS' ? `${r.count} agent ID${r.count === 1 ? '' : 's'} loaded${r.note ? ` (${r.note})` : ''}` : `${r.name} uploaded`);
    } catch (e) {
      const ae = e as ApiIssues;
      setProblems(ae.lines?.length ? [ae.message, ...ae.lines] : [ae.message]);
    } finally { setBusy(false); }
  };
  const ext = (value?.name.split('.').pop() || '').toLowerCase();
  if (value) return (
    <div className="drop filled">
      <span className="file-chip">
        <span className={`file-icon${ext === 'pdf' ? ' pdf' : ext === 'csv' ? '' : ' img'}`}>{ext.toUpperCase().slice(0, 4)}</span>
        <a href={apiUrl(`/files/${value.id}`)} target="_blank" rel="noreferrer">{value.name}</a>
        {value.count != null && <span className="muted">{value.count.toLocaleString('en-NZ')} agent IDs</span>}
      </span>
      {!readOnly && <button type="button" className="head-btn" aria-label={`Remove ${value.name}`} title="Remove file" onClick={() => onChange(null)}><SvgIcon d={PATHS.bin} /></button>}
    </div>
  );
  return (
    <>
      <div className={`drop${over ? ' over' : ''}`} role="button" tabIndex={readOnly ? -1 : 0} aria-label={label} aria-disabled={readOnly}
        onClick={() => !readOnly && !busy && input.current?.click()}
        onKeyDown={e => { if (!readOnly && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); input.current?.click(); } }}
        onDragOver={e => { e.preventDefault(); if (!readOnly) setOver(true); }} onDragLeave={() => setOver(false)}
        onDrop={e => { e.preventDefault(); setOver(false); if (!readOnly) send(e.dataTransfer.files[0]); }}>
        <SvgIcon d={PATHS.upload} />
        <span className="drop-text"><b>{busy ? 'Uploading…' : readOnly ? 'No file' : 'Drop file here or click to browse'}</b><span>{hint}</span></span>
        <input ref={input} type="file" accept={accept} hidden onChange={e => { send(e.target.files?.[0]); e.target.value = ''; }} />
      </div>
      {problems.length > 0 && <div className="error-box" role="alert">{problems[0]}{problems.length > 1 && <ul>{problems.slice(1).map((p, i) => <li key={i}>{p}</li>)}</ul>}</div>}
    </>
  );
}
