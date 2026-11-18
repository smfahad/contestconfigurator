import { useEffect, useRef, useState } from 'react';
import {
  AGGS, KINDS, PURPOSES, Scope, TYPE_LABEL, compileRule, dependsOn, emptyDefinition, exprText, exprTokens, findExpr, findNode, groupTokens,
  inferType, parseCondition, parseFormula, ruleCode, sqlType, withAllParts,
  C, G, type AggFn, type ChipParse, type Element, type Purpose, type RuleDefinition, type RuleHeader, type RuleKind, type Token,
} from '@cc/rule-engine';
import { api, ApiError, type RuleDetail } from '../api.ts';
import { CodePane, Loading, StatusBadge, fmtWhen, useConfirm, useLoad, useToast } from '../ui.tsx';
import { BuilderProvider, ExprView, GroupView } from './Builder.tsx';
import { applyDrop, targetLabel, type Target } from './blocks.ts';
import { ChipCanvas, ChipErrors, insertAt, type Cursor } from './Chips.tsx';
import { DragCtx, useDragState } from './dnd.ts';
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

/* Blocks: the structured builder, with drops. Chips: a free row of chips, parsed as you go. */
type BuildMode = 'blocks' | 'chips';
type CanvasKey = 'cond' | 'value' | 'filter' | 'formula';
interface Canvas { key: CanvasKey; kind: 'condition' | 'formula'; label: string }
const MODE_KEY = 'rule-builder-mode';
const savedMode = (): BuildMode => { try { return localStorage.getItem(MODE_KEY) === 'chips' ? 'chips' : 'blocks'; } catch { return 'blocks'; } };

function canvasesOf(def: RuleDefinition): Canvas[] {
  if (def.kind === 'FLAG') return [{ key: 'cond', kind: 'condition', label: 'Conditions' }];
  if (def.kind === 'CALC') return [{ key: 'formula', kind: 'formula', label: 'Formula' }];
  return [{ key: 'value', kind: 'formula', label: 'Value' },
    ...(def.aggregate!.filter ? [{ key: 'filter', kind: 'condition', label: 'Only count rows where' } as Canvas] : [])];
}
function tokensOf(key: CanvasKey, def: RuleDefinition): Token[] {
  if (key === 'cond') return groupTokens(def.condition!);
  if (key === 'value') return exprTokens(def.aggregate!.expr);
  if (key === 'filter') return groupTokens(def.aggregate!.filter!);
  return exprTokens(def.expression!);
}
function writeBack(key: CanvasKey, def: RuleDefinition, node: any) {
  if (key === 'cond') def.condition = node;
  else if (key === 'value') def.aggregate!.expr = node;
  else if (key === 'filter') def.aggregate!.filter = node;
  else def.expression = node;
}
const CHIP_ONLY_FORMULA = 'Maths, functions and If / then go in a formula. This part is a condition.';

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
  const [busy, setBusy] = useState(false);
  const [serverError, setServerError] = useState<{ msg: string; issues: string[] } | null>(null);
  const [tab, setTab] = useState<Tab>('summary');
  const [bmode, setBmode] = useState<BuildMode>(savedMode);
  const [chips, setChips] = useState<Partial<Record<CanvasKey, Token[]>>>({});
  // Chips made from the definition are kept until the definition changes underneath them,
  // so their ids (which the cursor and drops refer to) stay the same between renders
  const chipCache = useRef<Partial<Record<CanvasKey, Token[]>>>({});
  const resetChips = () => { chipCache.current = {}; setChips({}); };
  const [cursor, setCursor] = useState<{ canvas: CanvasKey; c: Cursor } | null>(null);
  const [active, setActive] = useState<{ t: Target; id: string } | null>(null);
  const drag = useDragState();

  useEffect(() => {
    if (!id) {
      // Waits for the catalogue, so a new aggregate starts on the first fact table
      if (!ctx.data) return;
      const kind = initialKind || 'FLAG';
      const def = emptyDefinition(kind, kind === 'AGGREGATE' ? ctx.data.catalogue.tables.find(t => t.role === 'FACT')?.code ?? null : null);
      setDoc({ header: { name: '', output_column: '', description: '' }, def, purpose: initialPurpose || 'GENERAL' });
      return;
    }
    if (detail.data) { setDoc(docFrom(detail.data)); setDirty(false); resetChips(); setCursor(null); setActive(null); }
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

  /* ---------- Chips: parsed on every change; problems block saving until fixed ---------- */
  const canvases = canvasesOf(def);
  const toks = (k: CanvasKey) => chips[k] ?? (chipCache.current[k] ??= tokensOf(k, def));
  const parses = Object.fromEntries(canvases.map(c => [c.key,
    c.kind === 'condition' ? parseCondition(toks(c.key), scope) : parseFormula(toks(c.key), scope)])) as Record<CanvasKey, ChipParse<unknown>>;
  const chipProblems = bmode === 'chips' ? canvases.flatMap(c => parses[c.key].errors) : [];
  const setTokens = (c: Canvas, next: Token[]) => {
    setChips(x => ({ ...x, [c.key]: next }));
    const p = c.kind === 'condition' ? parseCondition(next, scope) : parseFormula(next, scope);
    if (p.node) writeBack(c.key, def, p.node);
    changed();
  };
  const canPublish = !issues.length && !chipProblems.length && !rule?.archived_at && (dirty || !!rule?.draft || !published);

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
      toast(res.unchanged ? `Nothing changed since v${res.version}, so no new version was made` : `Published ${ruleCode(fresh.rule.rule_no)} ${fresh.rule.output_column} v${res.version}`);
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
    resetChips(); setCursor(null); setActive(null);
    changed();
  };
  const setFilter = (on: boolean) => {
    def.aggregate!.filter = on ? G('ALL', [C()]) : null;
    delete chipCache.current.filter;
    setChips(({ filter: _drop, ...rest }) => rest);
    changed();
  };

  /* ---------- Rule Elements: where a drop or click lands ---------- */
  const rootTarget = (): Target => def.kind === 'FLAG' ? { k: 'group', g: def.condition!, depth: 0 }
    : def.kind === 'AGGREGATE' ? { k: 'slot', e: def.aggregate!.expr, expected: AGGS[def.aggregate!.fn].arg, canCase: true }
    : { k: 'slot', e: def.expression!, expected: 'ANY', canCase: true };
  const stillThere = (a: { t: Target; id: string }) => a.t.k === 'slot' ? !!findExpr(def, a.t.e.id) : !!findNode(def, a.t.k === 'group' ? a.t.g.id : a.t.c.id);
  const blockTarget = active && stillThere(active) ? active.t : rootTarget();
  const dropOnBlock = (t: Target, el: Element) => {
    const why = applyDrop(t, el, scope);
    if (why) return toast(why);
    // A column dropped on a group becomes a condition, which is then ready for its operator
    if (t.k === 'group' && el.k === 'field') {
      const c = t.g.children[t.g.children.length - 1];
      if (c.type === 'condition') setActive({ t: { k: 'cond', c, parent: t.g, part: 'field' }, id: c.id });
    }
    changed();
  };
  const chipCanvas = canvases.find(c => c.key === cursor?.canvas) || canvases[0];
  // Greyed out means it can't be used anywhere here. Whether it fits the selected part is
  // checked when it's clicked or dropped, so it can still be dragged to a part where it fits.
  const allow = (el: Element): true | string => {
    if (bmode === 'blocks') {
      if ((el.k === 'paren' && !el.open) || el.k === 'comma' || (el.k === 'kw' && el.kw !== 'CASE'))
        return 'In Blocks, brackets, commas and WHEN / THEN / OTHERWISE / END are added for you. Switch to Chips to place them yourself.';
      if (def.kind === 'FLAG' && (el.k === 'math' || el.k === 'fn' || el.k === 'kw')) return 'Yes / No rules only have conditions. Maths, functions and If / then go in formulas.';
      return true;
    }
    if (chipCanvas.kind === 'condition' && (el.k === 'math' || el.k === 'fn' || el.k === 'kw' || el.k === 'comma')) return CHIP_ONLY_FORMULA;
    return true;
  };
  const pick = (el: Element) => {
    if (bmode === 'blocks') return dropOnBlock(blockTarget, el);
    // With nothing selected, a click fills the first empty slot, or adds to the end
    const list = toks(chipCanvas.key);
    const hole = list.find(t => t.t === 'hole');
    const cur = cursor?.canvas === chipCanvas.key ? cursor.c : hole ? { at: list.indexOf(hole), hole: hole.id } : { at: list.length };
    const r = insertAt(list, cur, el);
    setTokens(chipCanvas, r.tokens);
    setCursor({ canvas: chipCanvas.key, c: r.cursor });
  };
  const switchMode = (m: BuildMode) => {
    if (m === bmode) return;
    if (m === 'blocks' && chipProblems.length) return toast(`Fix the chips before switching to Blocks: ${chipProblems[0].msg}`);
    resetChips(); setCursor(null); setActive(null);
    setBmode(m);
    try { localStorage.setItem(MODE_KEY, m); } catch { /* private window: the choice just isn't remembered */ }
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
      <div className="out-line"><code className="out-name">{h.output_column || 'OUTPUT'}</code><span>=</span><span className="yn">Y</span><span>when</span></div>
      <GroupView g={def.condition!} depth={0} />
      <div className="otherwise">Otherwise <span className="yn n">N</span></div>
    </>;
  } else if (def.kind === 'AGGREGATE') {
    const a = def.aggregate!;
    builder = <>
      <div className="out-line"><code className="out-name">{h.output_column || 'OUTPUT'}</code><span>=</span>
        <select aria-label="Aggregation" value={a.fn} onChange={e => { a.fn = e.target.value as AggFn; changed(); }}>
          {Object.entries(AGGS).map(([k, s]) => <option key={k} value={k}>{s.label}</option>)}
        </select>
        <span className="muted">per agent, from {def.source || '…'}</span>
      </div>
      <div className="col-expr"><ExprView e={a.expr} expected={AGGS[a.fn].arg} label="value" /></div>
      <p className="formula">{exprText(a.expr, scope)}</p>
      <div className="filter-block">{a.filter
        ? <><div className="filter-head"><span>Only count rows where</span><button className="btn-ghost" onClick={() => setFilter(false)}>Count all rows</button></div>
          <GroupView g={a.filter} depth={0} /></>
        : <div><button className="add-btn" onClick={() => setFilter(true)}>+ Only count some rows (for example, within the contest period)</button></div>}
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
  const chipBox = (key: CanvasKey) => {
    const c = canvases.find(x => x.key === key)!;
    return <>
      <ChipCanvas label={c.label} tokens={toks(key)} onChange={next => setTokens(c, next)} parse={parses[key]} scope={scope}
        allow={el => (c.kind === 'condition' && (el.k === 'math' || el.k === 'fn' || el.k === 'kw' || el.k === 'comma') ? CHIP_ONLY_FORMULA : true)}
        cursor={cursor?.canvas === key ? cursor.c : null} onCursor={cc => setCursor({ canvas: key, c: cc })} onRefused={toast} />
      <ChipErrors parse={parses[key]} />
    </>;
  };
  let chipBuilder;
  if (def.kind === 'FLAG') {
    chipBuilder = <>
      <div className="out-line"><code className="out-name">{h.output_column || 'OUTPUT'}</code><span>=</span><span className="yn">Y</span><span>when</span></div>
      {chipBox('cond')}
      <div className="otherwise">Otherwise <span className="yn n">N</span></div>
    </>;
  } else if (def.kind === 'AGGREGATE') {
    const a = def.aggregate!;
    chipBuilder = <>
      <div className="out-line"><code className="out-name">{h.output_column || 'OUTPUT'}</code><span>=</span>
        <select aria-label="Aggregation" value={a.fn} onChange={e => { a.fn = e.target.value as AggFn; changed(); }}>
          {Object.entries(AGGS).map(([k, x]) => <option key={k} value={k}>{x.label}</option>)}
        </select>
        <span className="muted">per agent, from {def.source || '…'}</span>
      </div>
      {chipBox('value')}
      <div className="filter-block">{a.filter
        ? <><div className="filter-head"><span>Only count rows where</span><button className="btn-ghost" onClick={() => setFilter(false)}>Count all rows</button></div>
          {chipBox('filter')}</>
        : <div><button className="add-btn" onClick={() => setFilter(true)}>+ Only count some rows (for example, within the contest period)</button></div>}
      </div>
    </>;
  } else {
    const t = inferType(def.expression, scope);
    chipBuilder = <>
      <div className="out-line"><code className="out-name">{h.output_column || 'OUTPUT'}</code><span>=</span>
        <span className="type-pill">{t ? TYPE_LABEL[t] : 'Type set by the formula'}</span></div>
      {chipBox('formula')}
    </>;
  }

  const builderSub = {
    FLAG: 'Sets the output to Y when the conditions are true, otherwise N. Other rules can then check it.',
    AGGREGATE: 'Adds up (or counts) rows from a fact table for each agent. The value can be a field or a formula, including If / then.',
    CALC: "A formula built from fields, other rules' outputs, maths, functions and If / then.",
  }[def.kind];

  /* ---------- Output tabs ---------- */
  const banner = builderIssues ? <p className="banner">{builderIssues} item{builderIssues === 1 ? '' : 's'} still to finish in this rule. Gaps show as «incomplete».</p> : null;
  const stored = {
    rule_id: ruleCode(h.rule_no), version: (rule?.latest_version || 0) + 1, status: 'DRAFT',
    name: h.name, output_column: h.output_column, kind: def.kind, description: h.description,
    output_type: compiled.output_type, column_type: sqlType(compiled.output_type), output_values: compiled.output_values,
    depends_on: compiled.depends_on, readable_text: compiled.readable_text, definition_hash: compiled.definition_hash, definition: compiled.definition,
  };
  let pane;
  if (tab === 'summary') pane = <Summary header={h} def={def} scope={scope} />;
  else if (tab === 'json') pane = <CodePane lang="json" code={JSON.stringify(stored, null, 2)}
    caption={<>What publishing saves to <b>rule_version</b>. <b>definition</b> is the source of truth; the SQL, PySpark and text are generated from it.</>} />;
  else if (tab === 'sql') pane = <CodePane lang="sql" code={compiled.compiled_sql} banner={banner}
    caption={<>Saved as <b>compiled_sql</b> for reading and audit. <b>contest_agent_table</b> is the one-row-per-agent table the pipeline builds up stage by stage.</>} />;
  else if (tab === 'py') pane = <CodePane lang="py" code={compiled.compiled_pyspark} banner={banner}
    caption={<>Saved as <b>compiled_pyspark</b>. A contest's pipeline joins these in stage order.</>} />;
  else pane = <Versions detail={detail.data} />;

  const status = chipProblems.length
    ? `Fix the chips first: ${chipProblems[0].msg}`
    : issues.length
    ? `${issues.length} thing${issues.length === 1 ? '' : 's'} to fix before publishing: ${issues[0].msg}`
    : rule?.archived_at ? 'Archived rules cannot be published'
    : dirty ? 'Unsaved changes' : rule?.draft ? 'Draft saved, not yet published' : published ? `Up to date with v${rule!.latest_version}` : 'Ready to publish';

  const actions = <>
    <p className={`status${!issues.length && !dirty ? ' ready' : ''}`} aria-live="polite">{status}</p>
    {mode === 'modal' && <button className="btn" onClick={close} disabled={busy}>Cancel</button>}
    {mode === 'page' && (dirty || (rule?.draft && published)) && <button className="btn" onClick={discard} disabled={busy}>Discard changes</button>}
    <button className="btn" onClick={saveDraft} disabled={busy || !dirty || chipProblems.length > 0} title={chipProblems.length ? 'Fix the chips first' : ''}>Save draft</button>
    <button className="btn primary" onClick={publish} disabled={busy || !canPublish}
      title={issues.length ? 'Finish the rule first' : ''}>{mode === 'modal' && onPublished ? 'Publish and use' : 'Publish'}</button>
    {mode === 'modal' && onPublished && published && !dirty && !rule?.draft && (
      <button className="btn primary" onClick={() => {
        const v = detail.data!.versions[0];
        onPublished({ rule_id: id!, rule_version_id: v.id, version: v.version, output_column: v.output_column });
      }}>Use v{rule!.latest_version}</button>
    )}
  </>;

  const blocksApi = {
    activeId: active && stillThere(active) ? active.id : null,
    activate: (t: Target, aid: string) => setActive({ t, id: aid }),
    drop: dropOnBlock,
  };
  const usedContests = usedBy?.contests || [];

  return (
    <DragCtx.Provider value={drag}>
    <BuilderProvider value={{ scope, changed, incomplete, period, blocks: bmode === 'blocks' ? blocksApi : undefined }}>
      <div className="rule-editor">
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

          <div className="details re-fields" style={{ marginTop: serverError ? 12 : 0 }}>
            <div className="fl">
              <label htmlFor="rule-name">Rule Name <span className="req">*</span></label>
              <input id="rule-name" type="text" spellCheck={false} value={h.name} placeholder="For example Rookie Agent Identification"
                onChange={e => { h.name = e.target.value; changed(); }} />
            </div>
            <div className="fl">
              <label htmlFor="rule-purpose">Rule Type <span className="req">*</span></label>
              <select id="rule-purpose" value={doc.purpose} onChange={e => setPurpose(e.target.value as Purpose)}>
                {Object.entries(PURPOSES).map(([k, p]) => <option key={k} value={k}>{p.label}</option>)}
              </select>
              <span className="help">{PURPOSES[doc.purpose].help}</span>
            </div>
            <div className="fl">
              <span className="lbl">Contest Mapping</span>
              <div className="contest-map">{usedContests.length
                ? usedContests.map(c => <span key={c.id} className="map-chip" title={`Uses v${c.version}`}>{c.name || c.bulletin_number || 'Untitled contest'}</span>)
                : <span className="help">Not used by a contest yet</span>}</div>
            </div>
            <div className="fl">
              <label htmlFor="rule-output">Output column <span className="req">*</span></label>
              <input id="rule-output" type="text" className="mono" spellCheck={false} value={h.output_column} readOnly={published}
                placeholder="For example ROOKIE_AGENT"
                onChange={e => { h.output_column = e.target.value.toUpperCase().replace(/[\s-]+/g, '_'); changed(); }} />
              <span className="help">{published ? 'Fixed once published, because contests and other rules use this name.' : 'Other rules and contests refer to this name. It is fixed once published.'}</span>
            </div>
            <div className="fl">
              <label htmlFor="rule-kind">Result</label>
              <select id="rule-kind" value={def.kind} onChange={e => setKind(e.target.value as RuleKind)}>
                {Object.entries(KINDS).map(([k, x]) => <option key={k} value={k}>{x.long}</option>)}
              </select>
            </div>
            <div className="fl">
              <label htmlFor="rule-source">Input Sources</label>
              {def.kind === 'AGGREGATE'
                ? <select id="rule-source" value={def.source || ''} onChange={e => { def.source = e.target.value; resetChips(); changed(); }}>
                  {!def.source && <option value="" disabled>Choose a fact table</option>}
                  {factTables.map(t => <option key={t.code} value={t.code}>{t.code} ({(t.grain || 'fact table').toLowerCase()})</option>)}
                </select>
                : <select id="rule-source" disabled><option>Agent tables and other rules' outputs</option></select>}
            </div>
            <div className="fl span-all">
              <label htmlFor="rule-desc">Rule Description</label>
              <textarea id="rule-desc" rows={2} maxLength={500} value={h.description} onChange={e => { h.description = e.target.value; changed(); }} />
              <span className="help">{h.description.length}/500</span>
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
        </section>

        <section className="card" aria-labelledby="rb-title">
          <h2 id="rb-title" className="rb-title">Rule Builder</h2>
          <div className="rb-grid">
            <Palette scope={scope} allow={allow} onPick={pick}
              target={bmode === 'blocks' ? targetLabel(blockTarget, scope) : `the ${chipCanvas.label.toLowerCase()} box`} />
            <div className="rb-canvas">
              <div className="rb-head">
                <div>
                  <h3>Create Rule Here</h3>
                  <p className="muted">{builderSub}</p>
                </div>
                <div className="seg" role="radiogroup" aria-label="How to build the rule">
                  <button type="button" role="radio" aria-checked={bmode === 'blocks'} onClick={() => switchMode('blocks')}
                    title="Structured rows and groups. Drops only go where they fit.">Blocks</button>
                  <button type="button" role="radio" aria-checked={bmode === 'chips'} onClick={() => switchMode('chips')}
                    title="A free row of chips with brackets, checked as you build.">Chips</button>
                </div>
              </div>
              <div>{bmode === 'blocks' ? builder : chipBuilder}</div>
              <p className="formula" aria-live="polite"><b>In plain words{chipProblems.length ? ' (the last version that read correctly)' : ''}:</b> {compiled.readable_text}</p>
            </div>
          </div>
        </section>

        <section className="card" aria-label="Rule output">
          <div className="tabs" role="tablist">
            {([['summary', 'Plain English'], ['json', 'Stored JSON'], ['sql', 'Spark SQL'], ['py', 'PySpark'], ['versions', `Versions${rule?.latest_version ? ` (${rule.latest_version})` : ''}`]] as [Tab, string][])
              .map(([k, l]) => <button key={k} className="tab" role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>{l}</button>)}
          </div>
          <div role="tabpanel">{pane}</div>
        </section>
      </div>
      {mode === 'page'
        ? <footer className="actions">{actions}</footer>
        : <div className="modal-foot editor-foot">{actions}</div>}
    </BuilderProvider>
    </DragCtx.Provider>
  );
}

function Versions({ detail }: { detail: RuleDetail | null | undefined }) {
  if (!detail || !detail.versions.length) return <p className="muted">Not published yet. Publishing makes version 1, which contests can then use.</p>;
  return (
    <div className="versions">
      <p className="pane-cap"><span>Published versions never change. Contests keep the version they picked until someone moves them to a newer one.</span></p>
      {detail.used_by.contests.length > 0 && <p className="help">Used by: {detail.used_by.contests.map(c => `${c.name} (v${c.version})`).join(', ')}</p>}
      {detail.versions.map(v => (
        <div className="version" key={v.id}>
          <div className="version-head"><b>v{v.version}</b><span className="sub">{fmtWhen(v.published_at)}</span>{v.note && <span className="sub">· {v.note}</span>}</div>
          <p>{v.readable_text}</p>
          <details><summary>Spark SQL</summary><pre className="code">{v.compiled_sql}</pre></details>
        </div>
      ))}
    </div>
  );
}
