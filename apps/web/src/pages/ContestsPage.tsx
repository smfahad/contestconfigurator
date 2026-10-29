import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, type ContestListRow } from '../api.ts';
import { Loading, fmtPeriod, fmtWhen, useConfirm, useLoad, useToast } from '../ui.tsx';

export const STATUS_LABEL = { DRAFT: 'Draft', ACTIVE: 'Active', CLOSED: 'Closed' } as const;
export const statusClass = (s: string) => (s === 'ACTIVE' ? 'badge ok' : s === 'DRAFT' ? 'badge warn' : 'badge');

export function ContestsPage() {
  const nav = useNavigate();
  const toast = useToast();
  const confirm = useConfirm();
  const contests = useLoad(() => api.contests(), []);
  const [q, setQ] = useState('');
  const list = useMemo(() => (contests.data || []).filter(c => !q || `${c.code} ${c.name}`.toLowerCase().includes(q.toLowerCase())), [contests.data, q]);

  async function remove(c: ContestListRow) {
    if (!(await confirm({ title: `Delete ${c.name}?`, body: 'The contest is deleted. The rules it used stay in the library.', confirm: 'Delete contest', danger: true }))) return;
    try { await api.deleteContest(c.id); toast(`Deleted ${c.name}`); contests.reload(); } catch (e: any) { toast(e.message); }
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Contests</h1>
          <p className="lead">Each contest pins the rule versions it uses. The data pipeline reads the contest and runs its rules in stage order.</p>
        </div>
        <button className="btn primary" onClick={() => nav('/contests/new')}>+ New contest</button>
      </div>
      <div className="toolbar">
        <input type="search" placeholder="Search contests" aria-label="Search contests" value={q} onChange={e => setQ(e.target.value)} />
      </div>
      {!contests.data ? <Loading error={contests.error} /> : (
        <div className="list">
          {list.length === 0 ? (
            <div className="empty-state"><p>{contests.data.length ? 'No contests match.' : 'No contests yet.'}</p>
              <button className="btn" onClick={() => nav('/contests/new')}>Create a contest</button></div>
          ) : (
            <table>
              <thead><tr><th>Contest</th><th>Period</th><th>Status</th><th className="num">Rules</th><th>Updated</th><th className="actions"></th></tr></thead>
              <tbody>
                {list.map(c => (
                  <tr key={c.id}>
                    <td><Link className="link" to={`/contests/${c.id}`}>{c.name}</Link><div className="sub">{c.code}</div></td>
                    <td>{fmtPeriod(c.start_date, c.end_date)}</td>
                    <td><span className={statusClass(c.status)}>{STATUS_LABEL[c.status]}</span></td>
                    <td className="num">{c.rule_count}</td>
                    <td className="sub">{fmtWhen(c.updated_at)}</td>
                    <td className="actions">
                      <button className="btn sm" onClick={() => nav(`/contests/${c.id}`)}>Edit</button>{' '}
                      <button className="btn sm danger" onClick={() => remove(c)}>Delete</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </>
  );
}
