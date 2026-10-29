import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { fmtDate } from '@cc/rule-engine';

/* Shared bits: toasts, dialogs, loading, code panes, dates */

const ToastCtx = createContext<(msg: string) => void>(() => {});
export const useToast = () => useContext(ToastCtx);
export function ToastProvider({ children }: { children: ReactNode }) {
  const [msg, setMsg] = useState<string | null>(null);
  const timer = useRef<number>();
  const show = useCallback((m: string) => {
    setMsg(m);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setMsg(null), 3500);
  }, []);
  return (
    <ToastCtx.Provider value={show}>
      {children}
      {msg && <div className="toast" role="status">{msg}</div>}
    </ToastCtx.Provider>
  );
}

export function Modal({ title, onClose, children, footer, size }: {
  title: ReactNode; onClose: () => void; children: ReactNode; footer?: ReactNode; size?: 'wide' | 'mid';
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = prev; };
  }, [onClose]);
  return (
    <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={`modal ${size || ''}`} role="dialog" aria-modal="true" aria-label={typeof title === 'string' ? title : undefined}>
        <div className="modal-head">
          <h2>{title}</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Close" title="Close">×</button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  );
}

/** A promise-based confirm dialog: `if (await confirm({...})) ...` */
type ConfirmOpts = { title: string; body: ReactNode; confirm: string; danger?: boolean };
const ConfirmCtx = createContext<(o: ConfirmOpts) => Promise<boolean>>(async () => false);
export const useConfirm = () => useContext(ConfirmCtx);
export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<(ConfirmOpts & { resolve: (v: boolean) => void }) | null>(null);
  const ask = useCallback((o: ConfirmOpts) => new Promise<boolean>(resolve => setState({ ...o, resolve })), []);
  const done = (v: boolean) => { state?.resolve(v); setState(null); };
  return (
    <ConfirmCtx.Provider value={ask}>
      {children}
      {state && (
        <Modal title={state.title} onClose={() => done(false)} footer={<>
          <button className="btn" onClick={() => done(false)}>Cancel</button>
          <button className={`btn ${state.danger ? 'primary' : 'primary'}`} onClick={() => done(true)} autoFocus>{state.confirm}</button>
        </>}>
          <div>{state.body}</div>
        </Modal>
      )}
    </ConfirmCtx.Provider>
  );
}

/** Loads data once (and again when deps change); `reload` refetches */
export function useLoad<T>(fn: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [n, setN] = useState(0);
  useEffect(() => {
    let live = true;
    setError(null);
    fn().then(d => { if (live) setData(d); }, e => { if (live) setError(e.message || String(e)); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, n]);
  return { data, error, reload: () => setN(x => x + 1), setData };
}

export function Loading({ error }: { error?: string | null }) {
  if (error) return <div className="error-box">{error}</div>;
  return <p className="muted">Loading…</p>;
}

export const fmtWhen = (iso?: string | null) => {
  if (!iso) return '';
  const d = new Date(iso);
  return d.toLocaleString('en-NZ', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });
};
export const fmtPeriod = (start?: string | null, end?: string | null) =>
  start || end ? `${fmtDate(start) || '…'} to ${fmtDate(end) || '…'}` : 'No dates yet';

/* ---------- Code panes ---------- */
export function hl(code: string, lang: 'json' | 'sql' | 'py') {
  const e = code.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  if (lang === 'json') return e.replace(/("(?:[^"\\]|\\.)*")(\s*:)?|(-?\b\d+(?:\.\d+)?\b)|\b(true|false|null)\b/g,
    (_m, s, colon, num, kw) => s ? `<span class="${colon ? 't-key' : 't-str'}">${s}</span>${colon || ''}` : num ? `<span class="t-num">${num}</span>` : `<span class="t-kw">${kw}</span>`);
  if (lang === 'sql') return e.replace(/('(?:[^'\\]|\\.)*')|(--.*$)|(:\w+)|\b(SELECT|FROM|WHERE|AND|OR|NOT|IN|BETWEEN|IS|NULL|CASE|WHEN|THEN|ELSE|END|AS|DATE|GROUP|BY|SUM|COUNT|AVG|MIN|MAX)\b|\b(\d+(?:\.\d+)?)\b/gm,
    (_m, s, cm, param, kw, num) => s ? `<span class="t-str">${s}</span>` : cm ? `<span class="t-cm">${cm}</span>` : param ? `<span class="t-key">${param}</span>` : kw ? `<span class="t-kw">${kw}</span>` : `<span class="t-num">${num}</span>`);
  return e.replace(/("(?:[^"\\]|\\.)*")|(#.*$)|\b(from|import|as)\b|\b(F\.\w+)|\b(\d+(?:\.\d+)?)\b/gm,
    (_m, s, cm, kw, fn, num) => s ? `<span class="t-str">${s}</span>` : cm ? `<span class="t-cm">${cm}</span>` : kw ? `<span class="t-kw">${kw}</span>` : fn ? `<span class="t-fn">${fn}</span>` : `<span class="t-num">${num}</span>`);
}
export function CodePane({ code, lang, caption, banner }: { code: string; lang: 'json' | 'sql' | 'py'; caption?: ReactNode; banner?: ReactNode }) {
  const [label, setLabel] = useState('Copy');
  const copy = () => navigator.clipboard.writeText(code).then(() => { setLabel('Copied'); setTimeout(() => setLabel('Copy'), 1500); }, () => setLabel('Copy failed'));
  return (
    <>
      {banner}
      <div className="pane-cap"><span>{caption}</span><button className="copy" onClick={copy}>{label}</button></div>
      <pre className="code" dangerouslySetInnerHTML={{ __html: hl(code, lang) }} />
    </>
  );
}

export function KindBadge({ kind }: { kind: string }) {
  const label = { FLAG: 'Flag', AGGREGATE: 'Aggregate', CALC: 'Calculated' }[kind] || kind;
  return <span className="badge">{label}</span>;
}
export function StatusBadge({ latest, hasDraft, archived }: { latest: number | null; hasDraft: boolean; archived: boolean }) {
  if (archived) return <span className="badge">Archived</span>;
  if (!latest) return <span className="badge warn">Draft, never published</span>;
  return <span className="row" style={{ gap: 4 }}>
    <span className="badge ok">v{latest}</span>
    {hasDraft && <span className="badge warn">Unpublished changes</span>}
  </span>;
}
