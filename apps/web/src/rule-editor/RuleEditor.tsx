import { useEffect, useState, type ReactNode } from 'react';
import {
  AGGS, KINDS, PURPOSES, Scope, TYPE_LABEL, mapT, rankOrder, combinedJson, combinedPy, combinedSql, compileRule, dependsOn, emptyDefinition, exprText, inferType, ruleCode, sqlType, withAllParts,
  C, G, type Catalogue, type DependsOn, type OwnRule, type Purpose, type RulePart, type RuleDefinition, type RuleHeader, type RuleKind,
} from '@cc/rule-engine';
import { api, ApiError, type RuleDetail } from '../api.ts';
import { CodePane, Loading, StatusBadge, fmtWhen, useConfirm, useLoad, useToast } from '../ui.tsx';
import { useUnsaved } from '../business.tsx';
import { AggPicker, BuilderProvider, ExprView, GroupView } from './Builder.tsx';
import { Palette } from './Palette.tsx';
import { Summary } from './Summary.tsx';

export interface PublishedRef { rule_id: string; rule_version_id: string; version: number; output_column: string }
interface Props {
  ruleId: string | null;
  mode: 'page' | 'modal';
  /** Contest dates, when the editor is opened from a contest */
  period?: { start: string | null; end: string | null };
  /** Kind for a new rule */
  initialKind?: RuleKind;
  /** Purpose for a new rule, when opened from a contest dropdown */
  initialPurpose?: Purpose;
  onCreated?: (id: string) => void;
  onPublished?: (ref: PublishedRef) => void;
  onClose?: () => void;
  onDeleted?: () => void;
}
type Doc = { header: RuleHeader; def: RuleDefinition; purpose: Purpose };
type Tab = 'summary' | 'json' | 'sql' | 'py' | 'versions';

function docFrom(d: RuleDetail): Doc {
  const r = d.rule;
  const def = r.draft || d.versions[0]?.definition || emptyDefinition(r.kind);
  return { header: { rule_no: r.rule_no, name: r.name, output_column: r.output_column, description: r.description }, def: withAllParts(structuredClone(def)), purpose: r.purpose };
}

export function RuleEditor({ ruleId, mode, period, initialKind, initialPurpose, onCreated, onPublished, onClose, onDeleted }: Props) {
  const toast = useToast();
  const confirm = useConfirm();
  const [id, setId] = useState(ruleId);
  const ctx = useLoad(() => api.engineContext(), []);
  const detail = useLoad(() => (id ? api.rule(id) : Promise.resolve(null)), [id]);
  const [doc, setDoc] = useState<Doc | null>(null);
  const [, setTick] = useState(0);
  const [dirty, setDirty] = useState(false);
  useUnsaved(dirty);
  const [busy, setBusy] = useState(false);
  const [serverError, setServerError] = useState<{ msg: string; issues: string[] } | null>(null);
  const [tab, setTab] = useState<Tab>('summary');

  useEffect(() => {
    if (!id) {
      // Waits for the catalogue, so a new aggregate starts on the first fact table
      if (!ctx.data) return;
      const kind = initialKind || 'FLAG';
      const def = emptyDefinition(kind, kind === 'AGGREGATE' ? ctx.data.catalogue.tables.find(t => t.role === 'FACT')?.code ?? null : null);
      setDoc({ header: { name: '', output_column: '', description: '' }, def, purpose: initialPurpose || 'GENERAL' });
      return;
    }
    if (detail.data) { setDoc(docFrom(detail.data)); setDirty(false); }
  }, [detail.data, id, initialKind, initialPurpose, ctx.data]);

  const changed = () => { setTick(t => t + 1); setDirty(true); setServerError(null); };

  const err = ctx.error || detail.error;
  if (err || !ctx.data || !doc || (id && !detail.data)) return <Loading error={err} />;

  const { header: h, def } = doc;
  const rule = detail.data?.rule;
  const published = !!rule?.latest_version;
  const scopeCtx = { ...ctx.data, ruleId: id, purpose: doc.purpose };
  const scope = new Scope(def, scopeCtx);
  const factTables = ctx.data.catalogue.tables.filter(t => t.role === 'FACT');
  const taken = new Set([...ctx.data.rules.filter(r => r.rule_id !== id).map(r => r.output_column), ...ctx.data.catalogue.tables.flatMap(t => t.fields.map(f => f.name))]);
  const compiled = compileRule(h, def, scopeCtx, { takenOutputs: taken });
  const issues = compiled.issues;
  const incomplete = new Set(issues.map(i => i.nodeId).filter(Boolean) as string[]);
  const builderIssues = issues.filter(i => i.builder).length;
  const canPublish = !issues.length && !rule?.archived_at && (dirty || !!rule?.draft || !published);

  /* ---------- Actions ---------- */
  const body = () => ({ name: h.name.trim(), output_column: h.output_column, description: h.description, purpose: doc.purpose, definition: def });
  const fail = (e: unknown) => {
    const ae = e as ApiError;
    setServerError({ msg: ae.message, issues: (ae.issues || []).map(i => i.msg) });
    toast(ae.message);
  };
  async function save(quiet = false): Promise<string | null> {
    setBusy(true);
    try {
      let rid = id;
      if (!rid) {
        const r = await api.createRule(body());
        rid = r.id;
        setId(rid);
      } else {
        await api.saveRule(rid, body());
        detail.reload();
      }
      setDirty(false);
      if (!quiet) toast('Draft saved. Publish it when it is ready for contests to use.');
      return rid;
    } catch (e) { fail(e); return null; } finally { setBusy(false); }
  }
  // A page editor moves to the rule's own URL once a new rule exists, after the action finishes
  async function saveDraft() {
    const wasNew = !id;
    const rid = await save();
    if (wasNew && rid) onCreated?.(rid);
  }
  async function publish() {
    const wasNew = !id;
    const rid = dirty || !id ? await save(true) : id;
    if (!rid) return;
    setBusy(true);
    try {
      const res = await api.publishRule(rid);
      const fresh = await api.rule(rid);
      const v = fresh.versions[0];
      const also = [
        res.updated.length && `${res.updated.length} rule${res.updated.length === 1 ? '' : 's'} that read${res.updated.length === 1 ? 's' : ''} it got a new version too (${res.updated.map(u => `${ruleCode(u.rule_no)} ${u.output_column} v${u.version}`).join(', ')})`,
        res.contests_moved.length && `${res.contests_moved.length} draft contest${res.contests_moved.length === 1 ? '' : 's'} moved to the new versions`,
        res.skipped.length && `Not updated: ${res.skipped.map(x => `${ruleCode(x.rule_no)} ${x.output_column} (${x.why})`).join('; ')}`,
      ].filter(Boolean).join('. ');
      toast(res.unchanged ? `Nothing changed since v${res.version}, so no new version was made`
        : `Published ${ruleCode(fresh.rule.rule_no)} ${fresh.rule.output_column} v${res.version}${also ? `. ${also}.` : ''}`);
      detail.setData(fresh);
      ctx.reload();
      onPublished?.({ rule_id: rid, rule_version_id: v.id, version: v.version, output_column: v.output_column });
    } catch (e) { fail(e); } finally { setBusy(false); }
    if (wasNew) onCreated?.(rid);
  }
  async function discard() {
    if (!id) { onClose?.(); return; }
    if (rule?.draft && published) {
      if (!(await confirm({ title: 'Discard unpublished changes?', body: `The rule goes back to version ${rule.latest_version}.`, confirm: 'Discard changes', danger: true }))) return;
      try { await api.discardDraft(id); toast(`Back to v${rule.latest_version}`); } catch (e) { return fail(e); }
    }
    setServerError(null);
    detail.reload();
  }
  async function remove() {
    if (!id || !rule) return;
    if (!(await confirm({ title: `Delete ${rule.output_column}?`, body: 'The rule and all its versions are deleted. This cannot be undone.', confirm: 'Delete rule', danger: true }))) return;
    try { await api.deleteRule(id); toast(`Deleted ${rule.output_column}`); onDeleted?.(); } catch (e) { fail(e); }
  }
  async function archive(archived: boolean) {
    if (!id) return;
    try { await api.archiveRule(id, archived); toast(archived ? 'Archived. Contests keep their version, but nothing new can pick it.' : 'Unarchived'); detail.reload(); ctx.reload(); } catch (e) { fail(e); }
  }
  async function close() {
    if (dirty && !(await confirm({ title: 'Close without saving?', body: 'Your changes to this rule will be lost.', confirm: 'Close without saving', danger: true }))) return;
    onClose?.();
  }

  /* ---------- Editing ---------- */
  const setKind = (k: RuleKind) => {
    def.kind = k;
    if (k === 'AGGREGATE' && !factTables.some(t => t.code === def.source)) def.source = factTables[0]?.code || null;
    changed();
  };
  const setPurpose = (p: Purpose) => {
    doc.purpose = p;
    // A new rule starts with the type its purpose usually needs
    if (!published && p === 'DERIVATION' && def.kind === 'FLAG') setKind('AGGREGATE');
    else if (!published && p !== 'DERIVATION' && p !== 'GENERAL' && def.kind !== 'FLAG') setKind('FLAG');
    else changed();
  };
  const uses = dependsOn(def, scope).map(d => d.output_column);
  const usedBy = detail.data?.used_by;

  let builder;
  if (def.kind === 'FLAG') {
    builder = <>
      <div className="tokens">
        <span className="pill">Select</span><span className="pill pill-field">{h.output_column || 'OUTPUT'}</span><span className="pill">if</span>
        <GroupView g={def.condition!} depth={0} />
      </div>
      <div className="otherwise">Otherwise <span className="yn n">N</span></div>
    </>;
  } else if (def.kind === 'AGGREGATE') {
    const a = def.aggregate!;
    builder = <>
      <div className="out-line"><code className="out-name">{h.output_column || 'OUTPUT'}</code><span>=</span>
        <AggPicker a={a} />
        <span className="muted">per agent, from {def.source || '…'}</span>
      </div>
      <div className="col-expr"><ExprView e={a.expr} expected={AGGS[a.fn].arg} label="value" /></div>
      <p className="formula">{exprText(a.expr, scope)}</p>
      <div className="filter-block">{a.filter
        ? <><div className="filter-head"><span>Only count rows where</span><button className="btn-ghost" onClick={() => { a.filter = null; changed(); }}>Count all rows</button></div>
          <GroupView g={a.filter} depth={0} /></>
        : <div><button className="add-btn" onClick={() => { a.filter = G('ALL', [C()]); changed(); }}>+ Only count some rows (for example, within the contest period)</button></div>}
      </div>
    </>;
  } else if (def.kind === 'RANK') {
    const r = def.rank!;
    const textFields = scope.fields.filter(f => mapT(f.type) === 'TEXT');
    builder = <>
      <div className="out-line"><code className="out-name">{h.output_column || 'OUTPUT'}</code><span>=</span>
        <span className="type-pill">Place</span><span className="muted">1 is the top; ties share a place</span></div>
      <div className="filter-block">{r.among
        ? <><div className="filter-head"><span>Only rank agents where</span><button className="btn-ghost" onClick={() => { r.among = null; changed(); }}>Rank everyone</button></div>
          <GroupView g={r.among} depth={0} /></>
        : <div><button className="add-btn" onClick={() => { r.among = G('ALL', [C()]); changed(); }}>+ Only rank some agents (for example, the candidates)</button></div>}
      </div>
      <div className="fl rank-part">
        <label htmlFor="rank-partition">Ranked separately within each</label>
        <select id="rank-partition" value={r.partition || ''} onChange={e => { r.partition = e.target.value || null; changed(); }}>
          <option value="">Nothing: one ranking for everyone</option>
          {r.partition && !scope.fd(r.partition) && <option value={r.partition}>{r.partition} (not available)</option>}
          {textFields.map(f => <option key={f.name} value={f.name}>{f.label}</option>)}
        </select>
      </div>
      {r.order.map((o, i) => (
        <div key={o.id} className="rank-order">
          <span className="pill">{i ? `Then by (tie-break ${i})` : 'Rank by'}</span>
          <div className="col-expr"><ExprView e={o.expr} expected="NUMBER" label={i ? `tie-break ${i}` : 'rank by'} /></div>
          <select aria-label={`${i ? `Tie-break ${i}` : 'Rank by'} order`} value={o.dir} onChange={e => { o.dir = e.target.value as 'DESC' | 'ASC'; changed(); }}>
            <option value="DESC">Highest first</option><option value="ASC">Lowest first</option>
          </select>
          {i > 0 && <button className="btn-ghost" onClick={() => { r.order.splice(i, 1); changed(); }}>Remove</button>}
        </div>
      ))}
      {r.order.length < 3 && <button className="add-btn" onClick={() => { r.order.push(rankOrder()); changed(); }}>+ Add a tie-break</button>}
    </>;
  } else if (def.kind === 'ROLLUP') {
    const t = def.rollup!;
    const textFields = scope.fields.filter(f => mapT(f.type) === 'TEXT');
    builder = <>
      <div className="out-line"><code className="out-name">{h.output_column || 'OUTPUT'}</code><span>=</span>
        <AggPicker a={t} /><span className="muted">over each leader's team</span></div>
      <div className="fl rank-part">
        <label htmlFor="rollup-by">Team is set by</label>
        <select id="rollup-by" value={t.by} onChange={e => { t.by = e.target.value; changed(); }}>
          <option value="" disabled>Choose the column naming each agent's leader</option>
          {t.by && !scope.fd(t.by) && <option value={t.by}>{t.by} (not available)</option>}
          {textFields.map(f => <option key={f.name} value={f.name}>{f.label}</option>)}
        </select>
        <span className="help">Each agent counts towards the agent this column names, for example their unit leader. Leaders with no one in their team get no value.</span>
      </div>
      <div className="col-expr"><ExprView e={t.expr} expected={AGGS[t.fn].arg} label="value" /></div>
      <p className="formula">{exprText(t.expr, scope)}</p>
      <div className="filter-block">{t.filter
        ? <><div className="filter-head"><span>Only count agents where</span><button className="btn-ghost" onClick={() => { t.filter = null; changed(); }}>Count every agent</button></div>
          <GroupView g={t.filter} depth={0} /></>
        : <div><button className="add-btn" onClick={() => { t.filter = G('ALL', [C()]); changed(); }}>+ Only count some agents (for example, validated new agents)</button></div>}
      </div>
    </>;
  } else {
    const t = inferType(def.expression, scope);
    builder = <>
      <div className="out-line"><code className="out-name">{h.output_column || 'OUTPUT'}</code><span>=</span>
        <span className="type-pill">{t ? TYPE_LABEL[t] : 'Type set by the formula'}</span></div>
      <div className="col-expr"><ExprView e={def.expression!} expected="ANY" label="formula" /></div>
      <p className="formula">{exprText(def.expression, scope)}</p>
    </>;
  }
  const builderSub = {
    FLAG: 'Sets the output to Y when the conditions are true, otherwise N. Other rules can then check it.',
    AGGREGATE: 'Adds up (or counts) rows from a fact table for each agent. The value can be a field or a formula, including If / then.',
    CALC: "A formula built from fields, other rules' outputs, maths, functions and If / then.",
    RANK: 'Gives each agent their place among the ranked agents, by a metric with up to two tie-breaks, optionally within each region or other group.',
    ROLLUP: "Adds up (or counts) a value over each leader's team, for example a unit's TPC or a recruiter's new agents, and gives the total to the leader.",
  }[def.kind];

  /* ---------- Output tabs ---------- */
  const banner = builderIssues ? <p className="banner">{builderIssues} item{builderIssues === 1 ? '' : 's'} still to finish in this rule. Gaps show as «incomplete».</p> : null;
  const stored = {
    rule_id: ruleCode(h.rule_no), version: (rule?.latest_version || 0) + 1, status: 'DRAFT',
    name: h.name, output_column: h.output_column, kind: def.kind, description: h.description,
    output_type: compiled.output_type, column_type: sqlType(compiled.output_type), output_values: compiled.output_values,
    depends_on: compiled.depends_on, readable_text: compiled.readable_text, definition_hash: compiled.definition_hash, definition: compiled.definition,
  };
  const own: OwnRule = { output_column: h.output_column || 'OUTPUT', kind: def.kind, sql: compiled.compiled_sql, py: compiled.compiled_pyspark, deps: compiled.depends_on };
  let pane;
  if (tab === 'summary') pane = <Summary header={h} def={def} scope={scope} />;
  else if (tab === 'json' || tab === 'sql' || tab === 'py') pane = <WithReads key={tab} view={tab} own={own} stored={stored} catalogue={ctx.data.catalogue} banner={tab === 'json' ? null : banner} />;
  else pane = <Versions detail={detail.data} catalogue={ctx.data.catalogue} />;

  const status = issues.length
    ? `${issues.length} thing${issues.length === 1 ? '' : 's'} to fix before publishing: ${issues[0].msg}`
    : rule?.archived_at ? 'Archived rules cannot be published'
    : dirty ? 'Unsaved changes' : rule?.draft ? 'Draft saved, not yet published' : published ? `Up to date with v${rule!.latest_version}` : 'Ready to publish';

  const actions = <>
    <p className={`status${!issues.length && !dirty ? ' ready' : ''}`} aria-live="polite">{status}</p>
    {mode === 'modal' && <button className="btn" onClick={close} disabled={busy}>Cancel</button>}
    {mode === 'page' && (dirty || (rule?.draft && published)) && <button className="btn" onClick={discard} disabled={busy}>Discard changes</button>}
    <button className="btn" onClick={saveDraft} disabled={busy || !dirty}>Save draft</button>
    <button className="btn primary" onClick={publish} disabled={busy || !canPublish}
      title={issues.length ? 'Finish the rule first' : ''}>{mode === 'modal' && onPublished ? 'Publish and use' : 'Publish'}</button>
    {mode === 'modal' && onPublished && published && !dirty && !rule?.draft && (
      <button className="btn primary" onClick={() => {
        const v = detail.data!.versions[0];
        onPublished({ rule_id: id!, rule_version_id: v.id, version: v.version, output_column: v.output_column });
      }}>Use v{rule!.latest_version}</button>
    )}
  </>;

  return (
    <BuilderProvider value={{ scope, changed, incomplete, period }}>
      <div className="editor-grid">
        <section className="card" aria-label="Rule">
          <div className="editor-head">
            <div>
              <span className="eyebrow">{ruleCode(h.rule_no)} · {PURPOSES[doc.purpose].label} · {KINDS[def.kind].short}</span>
              <h2 id="rule-title">{h.output_column || 'New rule'}</h2>
              <div className="editor-meta">
                {id && rule ? <StatusBadge latest={rule.latest_version} hasDraft={!!rule.draft || dirty} archived={!!rule.archived_at} /> : <span className="badge warn">Not saved yet</span>}
                {rule?.draft_updated_at && rule.draft && <span className="sub">Draft saved {fmtWhen(rule.draft_updated_at)}</span>}
              </div>
            </div>
            {mode === 'page' && id && rule && (
              <div className="row">
                {published && <button className="btn-ghost" onClick={() => archive(!rule.archived_at)}>{rule.archived_at ? 'Unarchive' : 'Archive'}</button>}
                <button className="btn-ghost" onClick={remove}>Delete rule</button>
              </div>
            )}
          </div>

          {serverError && <div className="error-box" role="alert">{serverError.msg}
            {serverError.issues.length > 0 && <ul>{serverError.issues.map((m, i) => <li key={i}>{m}</li>)}</ul>}</div>}

          <div className="details" style={{ marginTop: serverError ? 12 : 0 }}>
            <div className="fl">
              <label htmlFor="rule-name">Rule name <span className="req">*</span></label>
              <input id="rule-name" type="text" className="mono" spellCheck={false} value={h.name} placeholder="For example ROOKIE_AGENT_RULE"
                onChange={e => { h.name = e.target.value; changed(); }} />
            </div>
            <div className="fl">
              <label htmlFor="rule-output">Output column <span className="req">*</span></label>
              <input id="rule-output" type="text" className="mono" spellCheck={false} value={h.output_column} readOnly={published}
                placeholder="For example ROOKIE_AGENT"
                onChange={e => { h.output_column = e.target.value.toUpperCase().replace(/[\s-]+/g, '_'); changed(); }} />
              <span className="help">{published ? 'Fixed once published, because contests and other rules use this name.' : 'Other rules and contests refer to this name. It is fixed once published.'}</span>
            </div>
            <div className="fl">
              <label htmlFor="rule-purpose">Purpose</label>
              <select id="rule-purpose" value={doc.purpose} onChange={e => setPurpose(e.target.value as Purpose)}>
                {Object.entries(PURPOSES).map(([k, p]) => <option key={k} value={k}>{p.label}</option>)}
              </select>
              <span className="help">{PURPOSES[doc.purpose].help}</span>
            </div>
            <div className="fl">
              <label htmlFor="rule-kind">Rule type</label>
              <select id="rule-kind" value={def.kind} onChange={e => setKind(e.target.value as RuleKind)}>
                {Object.entries(KINDS).map(([k, s]) => <option key={k} value={k}>{s.long}</option>)}
              </select>
            </div>
            <div className="fl">
              <label htmlFor="rule-source">Reads from</label>
              {def.kind === 'AGGREGATE'
                ? <select id="rule-source" value={def.source || ''} onChange={e => { def.source = e.target.value; changed(); }}>
                  {!def.source && <option value="" disabled>Choose a fact table</option>}
                  {factTables.map(t => <option key={t.code} value={t.code}>{t.code} ({(t.grain || 'fact table').toLowerCase()})</option>)}
                </select>
                : <select id="rule-source" disabled><option>Agent table: agent-level columns and other rules</option></select>}
            </div>
            <div className="fl span-2">
              <label htmlFor="rule-desc">Description</label>
              <textarea id="rule-desc" rows={2} maxLength={500} value={h.description} onChange={e => { h.description = e.target.value; changed(); }} />
            </div>
          </div>

          <p className="deps">
            Uses {uses.length ? uses.map((u, i) => <span key={u}>{i > 0 && ', '}<code>{u}</code></span>) : def.kind === 'AGGREGATE' ? <><code>{def.source}</code> rows</> : 'source columns only'}
            {' · '}Used by {usedBy && (usedBy.rules.length || usedBy.contests.length)
              ? <>{usedBy.rules.map((r, i) => <span key={r.id}>{i > 0 && ', '}<code>{r.output_column}</code></span>)}
                {usedBy.rules.length > 0 && usedBy.contests.length > 0 && ' and '}
                {usedBy.contests.length > 0 && `${usedBy.contests.length} contest${usedBy.contests.length === 1 ? '' : 's'}`}</>
              : 'nothing yet'}
          </p>

          <div className="builder-head">
            <h3>Builder</h3>
            <p className="muted">{builderSub}</p>
          </div>
          <div className="builder-layout">
            <Palette scope={scope} kind={def.kind} />
            <div className="canvas">
              <div className="canvas-head"><h4>Create Rule Here</h4><span className="muted">Use Rule elements</span></div>
              {builder}
            </div>
          </div>
        </section>

        <div className="side">
          <section className="card" aria-label="Rule output">
            <div className="tabs" role="tablist">
              {([['summary', 'Plain English'], ['json', 'Stored JSON'], ['sql', 'Spark SQL'], ['py', 'PySpark'], ['versions', `Versions${rule?.latest_version ? ` (${rule.latest_version})` : ''}`]] as [Tab, string][])
                .map(([k, l]) => <button key={k} className="tab" role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>{l}</button>)}
            </div>
            <div role="tabpanel">{pane}</div>
          </section>
        </div>
      </div>
      {mode === 'page'
        ? <footer className="actions">{actions}</footer>
        : <div className="modal-foot editor-foot">{actions}</div>}
    </BuilderProvider>
  );
}

function Versions({ detail, catalogue }: { detail: RuleDetail | null | undefined; catalogue: Catalogue }) {
  if (!detail || !detail.versions.length) return <p className="muted">Not published yet. Publishing makes version 1, which contests can then use.</p>;
  return (
    <div className="versions">
      <p className="pane-cap"><span>Published versions never change. Contests keep the version they picked until someone moves them to a newer one.</span></p>
      {detail.used_by.contests.length > 0 && <p className="help">Used by: {detail.used_by.contests.map(c => `${c.name} (v${c.version})`).join(', ')}</p>}
      {detail.versions.map(v => (
        <div className="version" key={v.id}>
          <div className="version-head"><b>v{v.version}</b><span className="sub">{fmtWhen(v.published_at)}</span>{v.note && <span className="sub">· {v.note}</span>}</div>
          <p>{v.readable_text}</p>
          <VersionSql sql={v.compiled_sql} deps={v.depends_on} catalogue={catalogue} />
        </div>
      ))}
    </div>
  );
}

/** The published versions a rule reads, all the way down, fetched once per set of pins */
function useClosure(deps: DependsOn[], enabled = true) {
  const sig = JSON.stringify(deps.map(d => `${d.rule_id}@${d.version}`).sort());
  return useLoad(() => (enabled && deps.length ? api.ruleClosure(deps) : Promise.resolve([])), [sig, enabled]);
}

type View = 'json' | 'sql' | 'py';
const CAPTIONS: Record<View, { whole: ReactNode; only: ReactNode }> = {
  sql: {
    whole: <>One query that runs on its own in Databricks. It reads the agent-level tables, and every rule it reads, directly or through other rules, is built in as a step from the published version it is pinned to.</>,
    only: <>Saved as <b>compiled_sql</b>. It reads <b>contest_agent_table</b>, the one-row-per-agent table the contest pipeline builds up stage by stage.</>,
  },
  py: {
    whole: <>One script that runs on its own in a Databricks notebook. Set the dates at the top. Every rule it reads is built in, in run order, from the published version it is pinned to.</>,
    only: <>Saved as <b>compiled_pyspark</b>. It adds this rule's column to <b>df</b>; a contest's pipeline joins these in stage order.</>,
  },
  json: {
    whole: <>What publishing saves to <b>rule_version</b>, plus <b>reads_rules</b>: the definition of every rule it reads, in run order. Only this rule's part is saved.</>,
    only: <>What publishing saves to <b>rule_version</b>. <b>definition</b> is the source of truth; the SQL, PySpark and text are generated from it.</>,
  },
};

/** Builds one view (SQL, PySpark or JSON) with the rules it reads built in */
function build(view: View, own: OwnRule, stored: object, parts: RulePart[], catalogue: Catalogue) {
  if (view === 'sql') return combinedSql(own, parts, catalogue);
  if (view === 'py') return combinedPy(own, parts, catalogue);
  return JSON.stringify(combinedJson(stored, own.deps, parts), null, 2);
}
const ownCode = (view: View, own: OwnRule, stored: object) => (view === 'sql' ? own.sql : view === 'py' ? own.py : JSON.stringify(stored, null, 2));

/**
 * A rule's SQL, PySpark or JSON. By default every rule it reads is built in, so it runs (or
 * reads) on its own; "This rule only" shows what is stored for this rule.
 */
function WithReads({ view, own, stored, catalogue, banner }: { view: View; own: OwnRule; stored: object; catalogue: Catalogue; banner?: ReactNode }) {
  const [whole, setWhole] = useState(true);
  const parts = useClosure(own.deps);
  const lang = view === 'json' ? 'json' : view;
  const mine = ownCode(view, own, stored);
  // JSON with nothing to add, or an aggregate's SQL, is already the whole thing. PySpark never is:
  // the stored snippet needs df and the dates set up first.
  const same = !own.deps.length && (view === 'json' || (view === 'sql' && combinedSql(own, [], catalogue) === own.sql));
  if (same) return <CodePane lang={lang} code={mine} banner={banner} caption={view === 'sql'
    ? <>Saved as <b>compiled_sql</b>. It reads its fact table directly, so it runs on its own as it is.</>
    : CAPTIONS[view].only} />;
  const toggle = (
    <div className="sql-mode" role="group" aria-label="What to show">
      <button className="tab" aria-pressed={whole} onClick={() => setWhole(true)}>{own.deps.length ? 'With the rules it reads' : 'Runs on its own'}</button>
      <button className="tab" aria-pressed={!whole} onClick={() => setWhole(false)}>This rule only</button>
    </div>
  );
  if (!whole) return <>{toggle}<CodePane lang={lang} code={mine} banner={banner} caption={CAPTIONS[view].only} /></>;
  if (parts.error || !parts.data) return <>{toggle}<Loading error={parts.error} /></>;
  return <>{toggle}<CodePane lang={lang} code={build(view, own, stored, parts.data, catalogue)} banner={banner} caption={CAPTIONS[view].whole} /></>;
}

function VersionSql({ sql, deps, catalogue }: { sql: string; deps: DependsOn[]; catalogue: Catalogue }) {
  const [open, setOpen] = useState(false);
  const parts = useClosure(deps, open);
  const code = !deps.length ? combinedSql({ sql, deps }, [], catalogue) : parts.data && open ? combinedSql({ sql, deps }, parts.data, catalogue) : null;
  return (
    <details onToggle={e => setOpen((e.target as HTMLDetailsElement).open)}>
      <summary>Spark SQL that runs on its own</summary>
      {open && (code ? <pre className="code">{code}</pre> : <Loading error={parts.error} />)}
    </details>
  );
}
