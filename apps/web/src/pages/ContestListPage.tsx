import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Link, useNavigate } from '../links.tsx';
import { TABS, type Tab } from '@cc/contest';
import { api, type ContestListRow } from '../api.ts';
import { BusinessSwitch, viewFor, viewOf } from '../business.tsx';
import { Loading, useLoad } from '../ui.tsx';

/** DD/MM/YYYY, as the screens show dates */
export const ddmmyyyy = (iso: string | null) => (iso ? iso.split('-').reverse().join('/') : '');

export function ContestListPage() {
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const view = viewFor(params.get('for') === 'both');
  const tab = (params.get('tab') as Tab) || 'DRAFT';
  const [q, setQ] = useState(params.get('q') || '');
  const contests = useLoad(() => api.contests(), []);
  const matches = (c: ContestListRow) => !q || `${c.bulletin_number} ${c.name}`.toLowerCase().includes(q.toLowerCase());
  const mine = useMemo(() => (contests.data || []).filter(c => viewOf(c.scope) === view), [contests.data, view]);
  const counts = useMemo(() => Object.fromEntries(TABS.map(([t]) => [t, mine.filter(c => c.tab === t).length])), [mine]);
  const list = mine.filter(c => c.tab === tab).filter(matches);
  // The home business and Both share one list, so a search that finds nothing in one can point to the other
  const elsewhere = q ? (contests.data || []).find(c => viewOf(c.scope) !== view && matches(c)) : undefined;

  return (
    <>
      <div className="page-head" style={{ marginTop: 16 }}>
        <div>
          <div className="row" style={{ gap: 16 }}>
            <h1 className="page-title">Contest Setup</h1>
            <BusinessSwitch view={view} />
          </div>
          {view.about && <p className="muted">{view.about}</p>}
        </div>
        <div className="row" style={{ gap: 12 }}>
          <button className="btn text" onClick={() => nav('/lovs')}>Lists of values</button>
          <button className="btn text" onClick={() => nav('/catalogue')}>Catalogue</button>
          <button className="btn outline lg" onClick={() => nav('/rules')}>Rule Library</button>
          <button className="btn primary lg" onClick={() => nav(`/contests/new${view.both ? '?for=both' : ''}`)}>+&nbsp; New Contest</button>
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
              <thead><tr><th>Bulletin Number</th><th>Contest Title</th><th>Start Date</th><th>End Date</th><th style={{ width: 80 }}><span className="sr-only">Open</span></th></tr></thead>
              <tbody>
                {list.map(c => (
                  <tr key={c.id} onClick={() => nav(`/contests/${c.id}`)}>
                    <td>{c.bulletin_number || <span className="muted">Not set</span>}</td>
                    <td>{c.name || <span className="muted">Untitled contest</span>}{!c.scope && <> <span className="badge warn">Choose who it's for</span></>}</td>
                    <td>{ddmmyyyy(c.start_date)}</td>
                    <td>{ddmmyyyy(c.end_date)}</td>
                    <td><span className="chev" aria-hidden="true">›</span><span className="sr-only">Open {c.name}</span></td>
                  </tr>
                ))}
                {list.length === 0 && <tr><td colSpan={5} className="muted" style={{ textAlign: 'center', cursor: 'default' }}>
                  {q ? 'No contests match your search.' : 'No contests here.'}
                  {elsewhere && <> <Link to={`/contests/${elsewhere.id}`}>{elsewhere.name || elsewhere.bulletin_number}</Link> is under {viewOf(elsewhere.scope).label}.</>}</td></tr>}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
