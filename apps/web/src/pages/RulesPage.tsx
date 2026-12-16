import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { KINDS, PURPOSES, TYPE_LABEL, ruleCode } from '@cc/rule-engine';
import { COMMON } from '@cc/contest';
import { BusinessTag, business, scopeText, setupLabel } from '../business.tsx';
import { api, type RuleListRow } from '../api.ts';
import { KindBadge, Loading, StatusBadge, fmtWhen, useConfirm, useLoad, useToast } from '../ui.tsx';

type StatusFilter = 'all' | 'published' | 'draft' | 'never' | 'archived';
const STATUS: [StatusFilter, string][] = [['all', 'Any status'], ['published', 'Published'], ['draft', 'Unpublished changes'], ['never', 'Never published'], ['archived', 'Archived']];
const matches = (r: RuleListRow, s: StatusFilter) =>
  s === 'all' ? !r.archived_at
  : s === 'archived' ? !!r.archived_at
  : s === 'published' ? !!r.latest_version && !r.archived_at
  : s === 'draft' ? r.has_draft && !!r.latest_version && !r.archived_at
  : !r.latest_version;

export function RulesPage() {
  const nav = useNavigate();
  const toast = useToast();
  const confirm = useConfirm();
  const rules = useLoad(() => api.rules(), []);
  const [q, setQ] = useState('');
  const [kind, setKind] = useState('');
  const [purpose, setPurpose] = useState('');
  const [status, setStatus] = useState<StatusFilter>('all');

  const list = useMemo(() => (rules.data || []).filter(r =>
    matches(r, status) && (!kind || r.kind === kind) && (!purpose || r.purpose === purpose) &&
    (!q || `${ruleCode(r.rule_no)} ${r.name} ${r.output_column} ${r.description}`.toLowerCase().includes(q.toLowerCase()))), [rules.data, q, kind, purpose, status]);

  async function remove(r: RuleListRow) {
    if (r.contest_count || r.rule_count) {
      toast(`${r.output_column} is used by ${r.contest_count ? `${r.contest_count} contest${r.contest_count === 1 ? '' : 's'}` : ''}${r.contest_count && r.rule_count ? ' and ' : ''}${r.rule_count ? `${r.rule_count} rule${r.rule_count === 1 ? '' : 's'}` : ''}. Archive it instead.`);
      return;
    }
    if (!(await confirm({ title: `Delete ${r.output_column}?`, body: 'The rule and all its versions are deleted. This cannot be undone.', confirm: 'Delete rule', danger: true }))) return;
    try { await api.deleteRule(r.id); toast(`Deleted ${r.output_column}`); rules.reload(); } catch (e: any) { toast(e.message); }
  }

  return (
    <>
      <div className="page-head">
        <div>
          <span className="crumbs"><Link to="/contests">{setupLabel()}</Link> &gt; <span>Rule Library</span></span>
          <div className="row" style={{ gap: 12 }}><h1 className="page-title">Rule Library</h1><BusinessTag /></div>
          <p className="lead">Rules are built once and reused by contests. Each publish makes a new version; contests keep the version they picked.{business.scopes.includes(COMMON) && ` Contests for ${scopeText(COMMON).label} use these rules too.`}</p>
        </div>
        <button className="btn primary" onClick={() => nav('/rules/new')}>+ New rule</button>
      </div>
      <div className="toolbar">
        <input type="search" placeholder="Search rules" aria-label="Search rules" value={q} onChange={e => setQ(e.target.value)} />
        <select aria-label="Purpose" value={purpose} onChange={e => setPurpose(e.target.value)}>
          <option value="">Any purpose</option>
          {Object.entries(PURPOSES).map(([k, p]) => <option key={k} value={k}>{p.label}</option>)}
        </select>
        <select aria-label="Rule type" value={kind} onChange={e => setKind(e.target.value)}>
          <option value="">Any type</option>
          {Object.entries(KINDS).map(([k, s]) => <option key={k} value={k}>{s.short}</option>)}
        </select>
        <select aria-label="Status" value={status} onChange={e => setStatus(e.target.value as StatusFilter)}>
          {STATUS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
        <span className="sub">{rules.data ? `${list.length} of ${rules.data.length} rules` : ''}</span>
      </div>
      {!rules.data ? <Loading error={rules.error} /> : (
        <div className="list">
          {list.length === 0 ? (
            <div className="empty-state"><p>No rules match.</p><button className="btn" onClick={() => nav('/rules/new')}>Create a rule</button></div>
          ) : (
            <table>
              <thead><tr>
                <th>Rule</th><th>Purpose</th><th>Type</th><th>Gives</th><th className="num">Stage</th><th>Status</th><th>Used by</th><th>Updated</th><th className="actions"><span className="sr-only">Actions</span></th>
              </tr></thead>
              <tbody>
                {list.map(r => (
                  <tr key={r.id}>
                    <td>
                      <Link className="link" to={`/rules/${r.id}`}><code>{r.output_column}</code></Link>
                      <div className="sub">{ruleCode(r.rule_no)} · {r.name}</div>
                    </td>
                    <td>{PURPOSES[r.purpose].label}</td>
                    <td><KindBadge kind={r.kind} /></td>
                    <td>{r.output_type ? TYPE_LABEL[r.output_type] : <span className="sub">—</span>}</td>
                    <td className="num">{r.stage === null ? <span className="sub">—</span> : r.stage}</td>
                    <td><StatusBadge latest={r.latest_version} hasDraft={r.has_draft} archived={!!r.archived_at} /></td>
                    <td className="sub">{[r.contest_count && `${r.contest_count} contest${r.contest_count === 1 ? '' : 's'}`, r.rule_count && `${r.rule_count} rule${r.rule_count === 1 ? '' : 's'}`].filter(Boolean).join(', ') || '—'}</td>
                    <td className="sub">{fmtWhen(r.updated_at)}</td>
                    <td className="actions">
                      <button className="btn sm" onClick={() => nav(`/rules/${r.id}`)}>Edit</button>{' '}
                      <button className="btn sm danger" onClick={() => remove(r)}>Delete</button>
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
