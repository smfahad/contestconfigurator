import { useEffect, useMemo, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { Link, useNavigate } from '../links.tsx';
import { COMMON, STEPS, TABS, emptyDoc, normaliseConfig, scopeFor, tabFor, validateStep, type ContestDoc, type StatusCode, type StepIssue, type StepKey } from '@cc/contest';
import { api, ApiIssues, type ContestDetail, type RuleInfo } from '../api.ts';
import { apiUrl, business, listUrl, scopeText, setupLabel, severalBusinesses, viewOf } from '../business.tsx';
import { CodePane, Loading, Modal, useConfirm, useLoad, useToast } from '../ui.tsx';
import { WizardProvider } from './parts.tsx';
import { ContentStep, EligibilityStep, MetricsStep, OverviewStep, PreviewStep, RewardsStep } from './steps.tsx';

/*
 * The six-step New Contest wizard (docs/screens.md). Save & Exit saves whatever is filled in;
 * Next checks the step first; Create checks everything and submits for approval (D-019, D-043).
 */

const STEP_VIEW: Record<StepKey, () => JSX.Element> = {
  overview: OverviewStep, eligibility: EligibilityStep, metrics: MetricsStep, rewards: RewardsStep, preview: PreviewStep, content: ContentStep,
};

export function ContestWizard() {
  const params = useParams();
  const [search, setSearch] = useSearchParams();
  const nav = useNavigate();
  const toast = useToast();
  const confirm = useConfirm();
  const [id, setId] = useState<string | null>(params.id || null);
  const [detail, setDetail] = useState<Omit<ContestDetail, 'doc' | 'rule_info'> | null>(null);
  const [doc, setDoc] = useState<ContestDoc | null>(params.id ? null : { ...emptyDoc(), scope: scopeFor(business, search.get('for') === 'both' ? COMMON : null) });
  const [loadError, setLoadError] = useState<string | null>(null);
  const [info, setInfo] = useState<Record<string, RuleInfo>>({});
  const [, setTick] = useState(0);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [checked, setChecked] = useState<Set<StepKey>>(new Set());
  const [serverIssues, setServerIssues] = useState<StepIssue[]>([]);
  const [rejecting, setRejecting] = useState<string | null>(null);
  const [exported, setExported] = useState<{ py: string; json: string; tab: 'py' | 'json' } | null>(null);
  const step = Math.min(Math.max(Number(search.get('step') || 0), 0), STEPS.length - 1);
  const lovs = useLoad(() => api.lovs(), []);
  const rules = useLoad(() => api.rules(), []);

  useEffect(() => {
    if (!params.id || params.id === id && doc) return;
    setId(params.id);
    api.contest(params.id).then(d => {
      const { doc: loaded, rule_info, ...rest } = d;
      setDoc({ ...loaded, config: normaliseConfig(loaded.config) });
      setInfo(rule_info);
      setDetail(rest);
      setDirty(false);
    }, e => setLoadError(e.message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.id]);

  const ctx = useMemo(() => {
    const lists = lovs.data?.lists || {};
    return {
      rules: new Map(Object.values(info).map(i => [i.rule_version_id, { purpose: i.purpose, output_type: i.output_type }])),
      lovs: Object.fromEntries(Object.entries(lists).map(([k, items]) => [k, new Set(items.filter(i => i.active).map(i => i.code))])),
    };
  }, [info, lovs.data]);

  if (loadError) return <div className="error-box">{loadError}{severalBusinesses ? ` in ${business.code}. It may belong to another business, or have been deleted.` : '. It may have been deleted.'} <Link to="/contests">Go to Contest Setup</Link></div>;
  if (!doc || !lovs.data || !rules.data) return <Loading error={lovs.error || rules.error} />;

  const status: StatusCode = detail?.status || 'DRAFT';
  const readOnly = status !== 'DRAFT';
  const issuesFor = (k: StepKey) => validateStep(k, doc, ctx);
  const current = STEPS[step].key;
  const shown = new Map<string, string>();
  [...serverIssues, ...STEPS.filter(s => checked.has(s.key)).flatMap(s => issuesFor(s.key))]
    .forEach(i => { if (!shown.has(i.path)) shown.set(i.path, i.msg); });
  // Steps up to and including the first incomplete one can be opened
  let reachable = 0;
  while (reachable < STEPS.length - 1 && !issuesFor(STEPS[reachable].key).length) reachable++;

  const changed = () => { setTick(t => t + 1); setDirty(true); setServerIssues([]); };
  const go = (i: number) => { setSearch(p => { p.set('step', String(i)); return p; }, { replace: true }); window.scrollTo({ top: 0 }); };

  async function save(): Promise<string | null> {
    setBusy(true);
    try {
      const body = { ...doc!, config: doc!.config };
      let cid = id;
      if (cid) await api.saveContest(cid, body);
      else {
        cid = (await api.createContest(body)).id;
        setId(cid);
        setDetail({ id: cid, status: 'DRAFT', tab: 'DRAFT', submitted_at: null, approved_at: null, rejection_comment: '', updated_at: '' });
        nav(`/contests/${cid}?step=${step}`, { replace: true });
      }
      setDirty(false);
      return cid;
    } catch (e: any) { toast(e.message); return null; } finally { setBusy(false); }
  }
  const list = (tab?: string) => listUrl(viewOf(doc!.scope), tab);
  async function saveExit() {
    if (readOnly) return nav(list(detail?.tab || 'DRAFT'));
    if (await save()) { toast('Saved as a draft'); nav(list('DRAFT')); }
  }
  async function next() {
    if (readOnly) return go(step + 1);
    const issues = issuesFor(current);
    setChecked(c => new Set(c).add(current));
    if (issues.length) { toast(`Fill in the ${issues.length} highlighted field${issues.length === 1 ? '' : 's'} to continue`); return; }
    if (await save()) go(step + 1);
  }
  async function create() {
    setChecked(new Set(STEPS.map(s => s.key)));
    const all = STEPS.flatMap(s => issuesFor(s.key));
    if (all.length) {
      go(STEPS.findIndex(s => s.key === all[0].step));
      toast(`${all.length} thing${all.length === 1 ? '' : 's'} to fix before submitting`);
      return;
    }
    const cid = await save();
    if (!cid) return;
    setBusy(true);
    try {
      await api.submitContest(cid);
      toast('Submitted for approval');
      nav(list('PENDING_APPROVAL'));
    } catch (e) {
      const ai = e as ApiIssues;
      if (ai.stepIssues?.length) { setServerIssues(ai.stepIssues); go(STEPS.findIndex(s => s.key === ai.stepIssues[0].step)); }
      toast(ai.message);
    } finally { setBusy(false); }
  }
  async function approve() {
    if (!(await confirm({ title: `Approve ${doc!.name}?`, body: 'The contest is locked and moves to Scheduled, Ongoing or Ended by its dates.', confirm: 'Approve' }))) return;
    try {
      await api.approveContest(id!);
      toast('Approved');
      nav(list(tabFor('APPROVED', doc!.start_date, doc!.end_date, new Date().toLocaleDateString('en-CA'))));
    } catch (e: any) { toast(e.message); }
  }
  async function reject() {
    try { await api.rejectContest(id!, rejecting || ''); toast('Sent back to Draft'); nav(list('DRAFT')); } catch (e: any) { toast(e.message); }
  }
  async function remove() {
    if (!(await confirm({ title: `Delete ${doc!.name || 'this contest'}?`, body: 'The contest is deleted. Rules it used stay in the library.', confirm: 'Delete contest', danger: true }))) return;
    try { await api.deleteContest(id!); toast('Contest deleted'); nav(list()); } catch (e: any) { toast(e.message); }
  }
  async function showExport() {
    try {
      const [py, json] = await Promise.all([api.exportContestPy(id!), api.exportContest(id!)]);
      setExported({ py, json: JSON.stringify(json, null, 2), tab: 'py' });
    } catch (e: any) { toast(e.message); }
  }

  const View = STEP_VIEW[current];
  const tabLabel = TABS.find(t => t[0] === detail?.tab)?.[1];
  const scope = scopeFor(business, doc.scope);
  const title = id ? doc.name || 'Untitled contest' : 'New Contest';

  return (
    <WizardProvider value={{
      doc, changed, readOnly, err: p => shown.get(p), lovs: lovs.data.lists, rules: rules.data, reloadRules: rules.reload,
      info, addInfo: i => setInfo(x => ({ ...x, [i.rule_version_id]: i })),
    }}>
      <span className="crumbs"><Link to={list()}>{setupLabel(viewOf(doc.scope))}</Link> &gt; <span>{title}</span></span>
      <div className="page-head">
        <div>
          <div className="row" style={{ gap: 12 }}>
            <h1 className="page-title">{title}</h1>
            {scope && severalBusinesses && <span className="biz-tag">{scopeText(scope).label}</span>}
          </div>
          {id && <div className="row"><span className={`badge ${status === 'APPROVED' ? 'ok' : 'warn'}`}>{tabLabel}</span>{dirty && <span className="sub">Unsaved changes</span>}</div>}
        </div>
        <div className="row" style={{ gap: 12 }}>
          {id && <button className="btn text" onClick={showExport}>Pipeline export</button>}
          {id && status !== 'APPROVED' && <button className="btn text danger" onClick={remove}>Delete</button>}
          <button className="btn outline lg" onClick={() => nav('/rules')}>Rule Library</button>
        </div>
      </div>

      {detail?.rejection_comment && status === 'DRAFT' && <div className="banner error" role="alert"><b>Rejected:</b> {detail.rejection_comment}</div>}
      {readOnly && <div className="banner info">{status === 'PENDING_APPROVAL' ? 'Waiting for approval. Approve it, or reject it back to Draft with a comment.' : 'Approved contests are locked.'}</div>}

      <div className="wizard">
        <nav className="stepper" aria-label="Steps">
          {STEPS.map((s, i) => {
            const ok = !issuesFor(s.key).length;
            const done = ok && i !== step && (i < step || i <= reachable);
            const flagged = checked.has(s.key) && !ok;
            return (
              <button key={s.key} className={`step${i === step ? ' current' : ''}${done ? ' done' : ''}${i <= Math.max(step, 0) ? ' reached' : ''}${flagged ? ' has-errors' : ''}`}
                disabled={!readOnly && i > reachable && i > step} aria-current={i === step ? 'step' : undefined} onClick={() => go(i)}>
                <span className="dot">{done ? '✓' : ''}</span>{s.label}
              </button>
            );
          })}
        </nav>
        <div className="step-body"><View /></div>
      </div>

      <footer className="wizard-foot">
        <p className="status">{busy ? 'Saving…' : ''}</p>
        {status === 'PENDING_APPROVAL' && <>
          <button className="btn outline lg" onClick={() => setRejecting('')}>Reject</button>
          <button className="btn primary lg" onClick={approve}>Approve</button>
        </>}
        <button className="btn text lg" onClick={saveExit} disabled={busy}>{readOnly ? 'Exit' : 'Save & Exit'}</button>
        <button className="btn outline lg" onClick={() => go(step - 1)} disabled={step === 0 || busy}>Previous</button>
        {step < STEPS.length - 1
          ? <button className="btn primary lg" onClick={next} disabled={busy}>Next</button>
          : !readOnly && <button className="btn primary lg" onClick={create} disabled={busy}>Create</button>}
      </footer>

      {rejecting !== null && (
        <Modal title="Reject contest" onClose={() => setRejecting(null)} footer={<>
          <button className="btn" onClick={() => setRejecting(null)}>Cancel</button>
          <button className="btn primary" disabled={!rejecting.trim()} onClick={reject}>Reject</button>
        </>}>
          <div className="f"><label htmlFor="reject-why">Why is it being rejected? <span className="req">*</span></label>
            <textarea id="reject-why" rows={4} value={rejecting} onChange={e => setRejecting(e.target.value)} autoFocus /></div>
        </Modal>
      )}
      {exported && (
        <Modal size="mid" title="Pipeline export" onClose={() => setExported(null)}>
          <div className="tabs export-tabs" role="tablist">
            <button className="tab" role="tab" aria-selected={exported.tab === 'py'} onClick={() => setExported({ ...exported, tab: 'py' })}>PySpark</button>
            <button className="tab" role="tab" aria-selected={exported.tab === 'json'} onClick={() => setExported({ ...exported, tab: 'json' })}>JSON</button>
            <a className="btn text export-download" href={apiUrl(`/contests/${id}/export.py`)} download>Download .py</a>
          </div>
          {exported.tab === 'py'
            ? <CodePane lang="py" code={exported.py} caption={<>One script for a Databricks notebook that works out this contest's results: segments, derived metrics, qualifications, milestones and rewards, with every rule and the rules they read built in. Reward options are listed for the pipeline to apply. <code>GET {apiUrl(`/contests/${id}/export.py`)}</code></>} />
            : <CodePane lang="json" code={exported.json} caption={<>What the data pipeline reads for this contest: the configuration, every pinned rule version with its compiled code and stage, base metric parents and participant IDs. <code>GET {apiUrl(`/contests/${id}/export`)}</code></>} />}
        </Modal>
      )}
    </WizardProvider>
  );
}
