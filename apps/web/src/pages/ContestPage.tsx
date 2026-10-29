import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, type Contest, type ContestStatus } from '../api.ts';
import { RuleField, type RuleRef } from '../components/RuleField.tsx';
import { CodePane, Loading, useConfirm, useLoad, useToast } from '../ui.tsx';
import { STATUS_LABEL } from './ContestsPage.tsx';

/*
 * Contest details plus the rules it uses. The contest form fields still to be designed
 * will sit here; any of them that needs a rule uses RuleField, as the Rules list does.
 */

interface Form { code: string; name: string; description: string; start_date: string; end_date: string; status: ContestStatus; config: Record<string, unknown> }
const blank: Form = { code: '', name: '', description: '', start_date: '', end_date: '', status: 'DRAFT', config: {} };
const toRef = (r: Contest['rules'][number]): RuleRef & { usage: string } => ({
  rule_id: r.rule_id, rule_version_id: r.rule_version_id, version: r.version, rule_no: r.rule_no, name: r.name, output_column: r.output_column,
  kind: r.kind, output_type: r.output_type, readable_text: r.readable_text, latest_version: r.latest_version,
  latest_version_id: r.latest_version_id, archived_at: r.archived_at, usage: r.usage,
});

export function ContestPage() {
  const { id } = useParams();
  const nav = useNavigate();
  const toast = useToast();
  const confirm = useConfirm();
  const contest = useLoad(() => (id ? api.contest(id) : Promise.resolve(null)), [id]);
  const pipeline = useLoad(() => (id ? api.pipeline(id) : Promise.resolve(null)), [id]);
  const [form, setForm] = useState<Form>(blank);
  const [rules, setRules] = useState<(RuleRef & { usage: string })[]>([]);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(0);

  useEffect(() => {
    const c = contest.data;
    if (!c) return;
    setForm({ code: c.code, name: c.name, description: c.description, start_date: c.start_date || '', end_date: c.end_date || '', status: c.status, config: c.config });
    setRules(c.rules.map(toRef));
    setDirty(false);
  }, [contest.data]);

  if (id && !contest.data) return <Loading error={contest.error} />;

  const set = <K extends keyof Form>(k: K, v: Form[K]) => { setForm(f => ({ ...f, [k]: v })); setDirty(true); setError(null); };
  const setRule = (i: number, v: RuleRef | null) => {
    setRules(rs => v ? rs.map((r, j) => (j === i ? { ...v, usage: r.usage } : r)) : rs.filter((_, j) => j !== i));
    setDirty(true);
  };
  const period = { start: form.start_date || null, end: form.end_date || null };
  const problems = [
    !form.name.trim() && 'Add a contest name',
    !form.code.trim() && 'Add a contest code',
    form.start_date && form.end_date && form.end_date < form.start_date && 'The contest must end on or after its start date',
  ].filter(Boolean) as string[];

  async function save() {
    if (problems.length) { setError(problems.join('. ')); return; }
    setBusy(true);
    const body = {
      code: form.code.trim(), name: form.name.trim(), description: form.description, status: form.status, config: form.config,
      start_date: form.start_date || null, end_date: form.end_date || null,
      rules: rules.map(r => ({ rule_id: r.rule_id, rule_version_id: r.rule_version_id, usage: r.usage })),
    };
    try {
      if (id) { await api.saveContest(id, body); contest.reload(); pipeline.reload(); toast('Contest saved'); }
      else { const r = await api.createContest(body); toast('Contest created'); nav(`/contests/${r.id}`, { replace: true }); }
      setDirty(false);
    } catch (e: any) { setError(e.message); } finally { setBusy(false); }
  }
  async function remove() {
    if (!id || !(await confirm({ title: `Delete ${form.name}?`, body: 'The contest is deleted. The rules it used stay in the library.', confirm: 'Delete contest', danger: true }))) return;
    try { await api.deleteContest(id); toast(`Deleted ${form.name}`); nav('/contests'); } catch (e: any) { toast(e.message); }
  }

  const p = pipeline.data;
  const stages = p ? [...new Set(p.steps.map(s => s.stage))].sort((a, b) => a - b) : [];

  return (
    <>
      <div className="page-head">
        <div>
          <span className="crumb"><Link to="/contests">Contests</Link> /</span>
          <h1>{id ? form.name || 'Contest' : 'New contest'}</h1>
        </div>
        {id && <button className="btn-ghost" onClick={remove}>Delete contest</button>}
      </div>

      {error && <div className="error-box" role="alert">{error}</div>}

      <section className="card" aria-labelledby="details-h">
        <div className="section-head"><h2 id="details-h">Details</h2></div>
        <div className="form-grid">
          <div className="fl"><label htmlFor="c-name">Contest name <span className="req">*</span></label>
            <input id="c-name" value={form.name} onChange={e => set('name', e.target.value)} placeholder="For example MDRT 2026" /></div>
          <div className="fl"><label htmlFor="c-code">Code <span className="req">*</span></label>
            <input id="c-code" className="mono" value={form.code} onChange={e => set('code', e.target.value.toUpperCase().replace(/\s+/g, '-'))} placeholder="MDRT-2026" />
            <span className="help">The pipeline uses this to find the contest.</span></div>
          <div className="fl"><label htmlFor="c-status">Status</label>
            <select id="c-status" value={form.status} onChange={e => set('status', e.target.value as ContestStatus)}>
              {Object.entries(STATUS_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select></div>
          <div className="fl"><label htmlFor="c-start">Contest period starts</label>
            <input id="c-start" type="date" value={form.start_date} onChange={e => set('start_date', e.target.value)} /></div>
          <div className="fl"><label htmlFor="c-end">Contest period ends</label>
            <input id="c-end" type="date" value={form.end_date} onChange={e => set('end_date', e.target.value)} /></div>
          <div className="fl wide"><label htmlFor="c-desc">Description</label>
            <textarea id="c-desc" rows={2} value={form.description} onChange={e => set('description', e.target.value)} /></div>
        </div>
      </section>

      <section className="card" aria-labelledby="rules-h">
        <div className="section-head">
          <div><h2 id="rules-h">Rules</h2>
            <p className="muted">Pick rules from the library or create them here. Each one is pinned to a published version; rules they read come along automatically.</p></div>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {rules.map((r, i) => (
            <RuleField key={r.rule_id} value={r} onChange={v => setRule(i, v)} period={period} exclude={rules.map(x => x.rule_id)} />
          ))}
          <RuleField key={`add-${adding}`} value={null} period={period} exclude={rules.map(x => x.rule_id)} placeholder="Add a rule to this contest"
            onChange={v => { if (v) { setRules(rs => [...rs, { ...v, usage: 'GENERAL' }]); setDirty(true); setAdding(n => n + 1); } }} />
        </div>
      </section>

      {id && (
        <section className="card" aria-labelledby="pipe-h">
          <div className="section-head">
            <div><h2 id="pipe-h">Pipeline</h2>
              <p className="muted">{dirty ? 'Save the contest to update this.' : 'What the data pipeline runs for this contest, built from the pinned rule versions.'}</p></div>
          </div>
          {!p ? <Loading error={pipeline.error} /> : p.steps.length === 0 ? <p className="muted">No rules yet.</p> : <>
            {p.warnings.length > 0 && <div className="banner"><b>Check these:</b><ul className="warn-list">{p.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul></div>}
            <ol className="stage-list">
              {stages.map(s => (
                <li key={s}><b>Stage {s}</b><span>{p.steps.filter(x => x.stage === s).map(x => (
                  <code key={x.rule_id} title={x.attached ? x.name : `${x.name}: added because another rule reads it`}>{x.output_column} v{x.version}{x.attached ? '' : ' *'}</code>
                ))}</span></li>
              ))}
            </ol>
            {p.steps.some(x => !x.attached) && <p className="help" style={{ marginBottom: 10 }}>* Not on the list above, but another rule reads it, so it runs too.</p>}
            <CodePane lang="py" code={p.pyspark} caption="The contest's rules as one PySpark job, in stage order." />
          </>}
        </section>
      )}

      <footer className="actions">
        <p className="status">{dirty ? 'Unsaved changes' : id ? 'All changes saved' : ''}</p>
        <button className="btn" onClick={() => (id ? contest.reload() : nav('/contests'))} disabled={busy || (!!id && !dirty)}>{id ? 'Discard changes' : 'Cancel'}</button>
        <button className="btn primary" onClick={save} disabled={busy || (!!id && !dirty)}>{id ? 'Save contest' : 'Create contest'}</button>
      </footer>
    </>
  );
}
