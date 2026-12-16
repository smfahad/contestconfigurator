import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { SCOPES, TABS, type Tab } from '@cc/contest';
import { api } from '../api.ts';
import { BusinessSwitch, business } from '../business.tsx';
import { Loading, useLoad } from '../ui.tsx';

/** DD/MM/YYYY, as the screens show dates */
export const ddmmyyyy = (iso: string | null) => (iso ? iso.split('-').reverse().join('/') : '');

export function ContestListPage() {
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  // Every PBTB contest is PBTB only, so the column would say the same on each row
  const showScope = business.scopes.length > 1;
  const tab = (params.get('tab') as Tab) || 'DRAFT';
  const [q, setQ] = useState(params.get('q') || '');
  const contests = useLoad(() => api.contests(), []);
  const counts = useMemo(() => Object.fromEntries(TABS.map(([t]) => [t, (contests.data || []).filter(c => c.tab === t).length])), [contests.data]);
  const list = (contests.data || []).filter(c => c.tab === tab)
    .filter(c => !q || `${c.bulletin_number} ${c.name}`.toLowerCase().includes(q.toLowerCase()));

  return (
    <>
      <div className="page-head" style={{ marginTop: 16 }}>
        <div>
          <div className="row" style={{ gap: 16 }}>
            <h1 className="page-title">Contest Setup</h1>
            <BusinessSwitch />
          </div>
          <p className="muted">{business.about}</p>
        </div>
        <div className="row" style={{ gap: 12 }}>
          <button className="btn text" onClick={() => nav('/lovs')}>Lists of values</button>
          <button className="btn text" onClick={() => nav('/catalogue')}>Catalogue</button>
          <button className="btn outline lg" onClick={() => nav('/rules')}>Rule Library</button>
          <button className="btn primary lg" onClick={() => nav('/contests/new')}>+&nbsp; New Contest</button>
        </div>
      </div>
      <section className="panel">
        <div className="list-tabs" role="tablist">
          {TABS.map(([t, label]) => (
            <button key={t} role="tab" className="list-tab" aria-selected={tab === t}
              onClick={() => setParams(p => { p.set('tab', t); return p; })}>{label}&nbsp; {counts[t] ?? 0}</button>
          ))}
        </div>
        <div className="list-search">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14Zm5-2 4 4" /></svg>
          <input type="search" placeholder="Enter keywords to search" aria-label="Search contests" value={q} onChange={e => setQ(e.target.value)} />
        </div>
        {!contests.data ? <Loading error={contests.error} /> : (
          <div className="ctable">
            <table>
              <thead><tr><th>Bulletin Number</th><th>Contest Title</th>{showScope && <th>For</th>}<th>Start Date</th><th>End Date</th><th style={{ width: 80 }}><span className="sr-only">Open</span></th></tr></thead>
              <tbody>
                {list.map(c => (
                  <tr key={c.id} onClick={() => nav(`/contests/${c.id}`)}>
                    <td>{c.bulletin_number || <span className="muted">Not set</span>}</td>
                    <td>{c.name || <span className="muted">Untitled contest</span>}</td>
                    {showScope && <td style={{ whiteSpace: 'nowrap' }}>{c.scope ? SCOPES[c.scope].label : <span className="muted">Not set</span>}</td>}
                    <td>{ddmmyyyy(c.start_date)}</td>
                    <td>{ddmmyyyy(c.end_date)}</td>
                    <td><span className="chev" aria-hidden="true">›</span><span className="sr-only">Open {c.name}</span></td>
                  </tr>
                ))}
                {list.length === 0 && <tr><td colSpan={showScope ? 6 : 5} className="muted" style={{ textAlign: 'center', cursor: 'default' }}>
                  {q ? 'No contests match your search.' : 'No contests here.'}</td></tr>}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
