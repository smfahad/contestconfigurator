import { useRef, useState } from 'react';
import {
  NOTES_MAX, derivedNames, emptyGate, emptyMetric, emptyMilestone, emptyRoute, emptySegment, emptyDefinition, routeLabel,
  type Milestone, type RewardDefinition,
} from '@cc/contest';
import { NumInput } from '../rule-editor/Builder.tsx';
import { business, scopeText, severalBusinesses } from '../business.tsx';
import { useConfirm } from '../ui.tsx';
import { F, FileDrop, LovSelect, MultiSelect, PATHS, RuleSelect, SvgIcon, WCard, useWizard, type Option } from './parts.tsx';

/* The six steps of docs/screens.md. Each edits the wizard's doc in place. */

const DateInput = ({ value, onChange, label }: { value: string | null; onChange: (v: string | null) => void; label: string }) => {
  const { readOnly } = useWizard();
  return <input type="date" aria-label={label} value={value || ''} disabled={readOnly} onChange={e => onChange(e.target.value || null)} />;
};
const TextInput = ({ value, onChange, label, placeholder, maxLength }: { value: string; onChange: (v: string) => void; label: string; placeholder?: string; maxLength?: number }) => {
  const { readOnly } = useWizard();
  return <input type="text" aria-label={label} value={value} placeholder={placeholder} maxLength={maxLength} disabled={readOnly} onChange={e => onChange(e.target.value)} />;
};
const AddLink = ({ children, onClick, dark }: { children: string; onClick: () => void; dark?: boolean }) => {
  const { readOnly } = useWizard();
  return readOnly ? null : <button type="button" className={`add-link${dark ? ' dark' : ''}`} onClick={onClick}>+&nbsp; {children}</button>;
};
const BinButton = ({ onClick, label, disabled }: { onClick: () => void; label: string; disabled?: boolean }) => {
  const { readOnly } = useWizard();
  return <button type="button" className="head-btn" style={{ marginTop: 34 }} onClick={onClick} disabled={readOnly || disabled} aria-label={label} title={label}><SvgIcon d={PATHS.bin} /></button>;
};
const useSegmentOptions = (): Option[] => useWizard().doc.config.segments.map(s => ({ value: s.id, label: s.name.trim() || 'Unnamed segment' }));

/* ---------- 1. Overview ---------- */
export function OverviewStep() {
  const { doc: d, changed, readOnly } = useWizard();
  const set = <K extends keyof typeof d>(k: K, v: (typeof d)[K]) => { d[k] = v; changed(); };
  const { scopes } = business;
  return (
    <div className="box">
      {/* Only the home business has a choice, such as PAMB: PBTB's contests are always PBTB only (D-076) */}
      {severalBusinesses && <F label="Who is this contest for?" required={scopes.length > 1} path="scope">
        {scopes.length > 1 ? (
          <div className="radios" role="radiogroup" aria-label="Who is this contest for?">
            {scopes.map(v => (
              <label key={v}><input type="radio" name="scope" checked={d.scope === v} disabled={readOnly} onChange={() => set('scope', v)} />
                <span>{scopeText(v).label} <span className="muted">({scopeText(v).help})</span></span></label>
            ))}
          </div>
        ) : <p className="fixed-value">{scopeText(scopes[0]).label} <span className="muted">({scopeText(scopes[0]).help})</span></p>}
      </F>}
      <div className="grid3">
        <F label="Bulletin Number" required path="bulletin_number" help="Letters, numbers, - and _. Must be unique.">
          <TextInput label="Bulletin Number" placeholder="Enter Bulletin Number" value={d.bulletin_number} maxLength={40} onChange={v => set('bulletin_number', v)} />
        </F>
        <F label="Contest Name" required path="name">
          <TextInput label="Contest Name" placeholder="Enter Contest Name" value={d.name} maxLength={160} onChange={v => set('name', v)} />
        </F>
        <span />
        <F label="Contest Start Date" required path="start_date"><DateInput label="Contest Start Date" value={d.start_date} onChange={v => set('start_date', v)} /></F>
        <F label="Contest End Date" required path="end_date"><DateInput label="Contest End Date" value={d.end_date} onChange={v => set('end_date', v)} /></F>
        <F label="Visible Until" required path="visible_until" help="How long agents can see the contest. On or after the end date.">
          <DateInput label="Visible Until" value={d.visible_until} onChange={v => set('visible_until', v)} />
        </F>
      </div>
      <F label="Is Submission Period different from Contest Period?" required path="submission_different">
        <div className="radios" role="radiogroup" aria-label="Is Submission Period different from Contest Period?">
          {([[true, 'Yes'], [false, 'No']] as const).map(([v, l]) => (
            <label key={l}><input type="radio" name="sub-diff" checked={d.submission_different === v} disabled={readOnly}
              onChange={() => set('submission_different', v)} />{l}</label>
          ))}
        </div>
      </F>
      {d.submission_different && (
        <div className="grid3">
          <F label="Submission Start Date" required path="submission_start_date"><DateInput label="Submission Start Date" value={d.submission_start_date} onChange={v => set('submission_start_date', v)} /></F>
          <F label="Submission End Date" required path="submission_end_date"><DateInput label="Submission End Date" value={d.submission_end_date} onChange={v => set('submission_end_date', v)} /></F>
        </div>
      )}
    </div>
  );
}

/* ---------- 2. Agent Eligibility ---------- */
export function EligibilityStep() {
  const { doc, changed, lovs, err } = useWizard();
  const confirm = useConfirm();
  const c = doc.config;
  const inputs = useRef<Record<string, HTMLDivElement | null>>({});
  const levels: Option[] = (lovs.AGENT_LEVEL || []).filter(i => i.active).map(i => ({ value: i.code, label: i.label }));
  async function remove(i: number) {
    const s = c.segments[i];
    const used = [...c.metrics.map(m => m.segment_ids), ...c.gates.map(g => g.segment_ids),
      ...c.reward_definitions.flatMap(d => d.milestones.flatMap(m => m.routes.map(r => r.segment_ids)))].filter(ids => ids.includes(s.id)).length;
    if (used && !(await confirm({ title: `Delete ${s.name || 'this segment'}?`, body: `It's chosen in ${used} place${used === 1 ? '' : 's'} on later steps. Those choices are removed too.`, confirm: 'Delete segment', danger: true }))) return;
    c.segments.splice(i, 1);
    const drop = (ids: string[]) => { const k = ids.indexOf(s.id); if (k >= 0) ids.splice(k, 1); };
    c.metrics.forEach(m => drop(m.segment_ids)); c.gates.forEach(g => drop(g.segment_ids));
    c.reward_definitions.forEach(d => d.milestones.forEach(m => m.routes.forEach(r => drop(r.segment_ids))));
    changed();
  }
  return <>
    {err('segments') && <div className="banner error">{err('segments')}</div>}
    {c.segments.map((s, i) => {
      const p = `segments.${s.id}`;
      return (
        <WCard key={s.id} title={`Eligible Segment ${i + 1}`} deleteLabel="Delete segment" onDelete={() => remove(i)}
          onEdit={() => inputs.current[s.id]?.querySelector('input')?.focus()}>
          <div className="grid4">
            <div ref={el => { inputs.current[s.id] = el; }} style={{ display: 'contents' }}>
              <F label="Agent Segment" required path={`${p}.name`} help="Later steps pick segments by this name.">
                <TextInput label="Agent Segment" placeholder="Enter Agent Segment" value={s.name} maxLength={80} onChange={v => { s.name = v; changed(); }} />
              </F>
            </div>
            <F label="Agent Level" required path={`${p}.levels`}>
              <MultiSelect label="Agent Level" options={levels} value={s.levels} allValue={{ value: 'ALL', label: 'All', hint: 'Every level, including levels added later' }}
                onChange={v => { s.levels = v; changed(); }} />
            </F>
            <F label="As On Date" required path={`${p}.as_on_date`} help="Level and rule are checked as at this date.">
              <DateInput label="As On Date" value={s.as_on_date} onChange={v => { s.as_on_date = v; changed(); }} />
            </F>
            <F label="Agent Rule" path={`${p}.agent_rule`}>
              <RuleSelect label="Agent Rule" purpose="ELIGIBILITY" value={s.agent_rule} onChange={v => { s.agent_rule = v; changed(); }} />
            </F>
          </div>
          <F label="Import Participant List" path={`${p}.participants`} help="Optional. If uploaded, only these agents can be in the segment.">
            <FileDrop kind="PARTICIPANTS" accept=".csv,text/csv" label="Import Participant List" value={s.participants}
              hint="CSV with an AGENT_ID or AGENT_CODE header and one ID per row, max size is 10MB"
              onChange={v => { s.participants = v; changed(); }} />
          </F>
        </WCard>
      );
    })}
    <AddLink onClick={() => { c.segments.push(emptySegment()); changed(); }}>New Eligible Segment</AddLink>
  </>;
}

/* ---------- 3. Metrics Derivation ---------- */
export function MetricsStep() {
  const { doc, changed, err } = useWizard();
  const segs = useSegmentOptions();
  const c = doc.config;
  return <>
    {err('metrics') && <div className="banner error">{err('metrics')}</div>}
    {c.metrics.map((m, i) => {
      const p = `metrics.${m.id}`;
      return (
        <WCard key={m.id} title={`Metric ${i + 1}`} deleteLabel="Delete metric" onDelete={() => { c.metrics.splice(i, 1); changed(); }}>
          <div className="grid3">
            <F label="Base Metrics" required path={`${p}.base_metric`}>
              <LovSelect list="BASE_METRIC" label="Base Metrics" value={m.base_metric} onChange={v => { m.base_metric = v; changed(); }} />
            </F>
            <F label="Derived Metrics" required path={`${p}.derived_name`} help="Rewards pick derived metrics by this name.">
              <TextInput label="Derived Metrics" placeholder="Enter Derived Metrics" value={m.derived_name} maxLength={80} onChange={v => { m.derived_name = v; changed(); }} />
            </F>
            <F label="Derivation Rule" required path={`${p}.rule`}>
              <RuleSelect label="Derivation Rule" purpose="DERIVATION" value={m.rule} onChange={v => { m.rule = v; changed(); }} />
            </F>
            <F label="Agent Segment" required path={`${p}.segment_ids`} help="Worked out only for agents in these segments.">
              <MultiSelect label="Agent Segment" options={segs} value={m.segment_ids} onChange={v => { m.segment_ids = v; changed(); }} />
            </F>
          </div>
        </WCard>
      );
    })}
    <AddLink onClick={() => { c.metrics.push(emptyMetric()); changed(); }}>New Metric</AddLink>
  </>;
}

/* ---------- 4. Rewards Qualification ---------- */
function MilestoneBlock({ m, def, index }: { m: Milestone; def: RewardDefinition; index: number }) {
  const { doc, changed } = useWizard();
  const segs = useSegmentOptions();
  const metrics: Option[] = derivedNames(doc.config).map(n => ({ value: n, label: n }));
  const p = `milestones.${m.id}`;
  return (
    <div className="milestone">
      <div className="ms-head">
        <F label="Priority" required path={`${p}.priority`} help="1 is the top tier.">
          <NumInput aria-label="Priority" value={m.priority} onChange={v => { m.priority = v; changed(); }} />
        </F>
        <F label="Milestone Name" required path={`${p}.name`}>
          <TextInput label="Milestone Name" placeholder="Enter Milestone Name" value={m.name} maxLength={60} onChange={v => { m.name = v; changed(); }} />
        </F>
        <div style={{ justifySelf: 'end' }}>
          <BinButton label={`Delete milestone ${m.name || index + 1}`} onClick={() => { def.milestones.splice(index, 1); changed(); }} />
        </div>
      </div>
      {m.routes.map((r, ri) => {
        const rp = `routes.${r.id}`;
        return (
          <div key={r.id} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <span className="route-row-label">{ri === 0 ? 'Route' : 'Alternate route'} · {routeLabel(m, r, new Map(doc.config.segments.map(s => [s.id, s.name])))}</span>
            <div className="route-grid">
              <F label="Award/Segment" required path={`${rp}.segment_ids`}>
                <MultiSelect label="Award/Segment" options={segs} value={r.segment_ids} onChange={v => { r.segment_ids = v; changed(); }} />
              </F>
              <F label="Derived Metric Name" required path={`${rp}.derived_names`} help={r.derived_names.length > 1 ? 'Added together, then checked.' : undefined}>
                <MultiSelect label="Derived Metric Name" options={metrics} selectAll value={r.derived_names} onChange={v => { r.derived_names = v; changed(); }} />
              </F>
              <F label="Milestone Value" required path={`${rp}.value`} help={r.value != null ? r.value.toLocaleString('en-NZ') : undefined}>
                <NumInput aria-label="Milestone Value" value={r.value} onChange={v => { r.value = v; changed(); }} />
              </F>
              <F label="Milestone Rule" required path={`${rp}.rule`}>
                <RuleSelect label="Milestone Rule" purpose="MILESTONE" value={r.rule} onChange={v => { r.rule = v; changed(); }} />
              </F>
              <BinButton label="Delete route" disabled={m.routes.length === 1} onClick={() => { m.routes.splice(ri, 1); changed(); }} />
            </div>
          </div>
        );
      })}
      <AddLink dark onClick={() => { m.routes.push(emptyRoute()); changed(); }}>New Alternate Route</AddLink>
    </div>
  );
}

export function RewardsStep() {
  const { doc, changed, err } = useWizard();
  const segs = useSegmentOptions();
  const c = doc.config;
  const nextPriority = (d: RewardDefinition) => Math.max(0, ...d.milestones.map(m => m.priority || 0)) + 1;
  return <>
    <WCard title="Reward Qualifications (Common)" canCollapse>
      {c.gates.length === 0 && <p className="muted">No common qualifications. Add one to require something (for example Minimum TPC) before any milestone counts.</p>}
      {c.gates.map((g, i) => {
        const p = `gates.${g.id}`;
        return (
          <div className="gate-grid" key={g.id}>
            <F label="Agent Segment" required path={`${p}.segment_ids`}>
              <MultiSelect label="Agent Segment" placeholder="Choose Option" options={segs} value={g.segment_ids} onChange={v => { g.segment_ids = v; changed(); }} />
            </F>
            <F label="Criteria Name" required path={`${p}.criteria_name`}>
              <TextInput label="Criteria Name" placeholder="Enter Criteria Name" value={g.criteria_name} maxLength={80} onChange={v => { g.criteria_name = v; changed(); }} />
            </F>
            <F label="Milestone Rule" required path={`${p}.rule`}>
              <RuleSelect label="Milestone Rule" purpose="MILESTONE" value={g.rule} onChange={v => { g.rule = v; changed(); }} />
            </F>
            <BinButton label="Delete qualification" onClick={() => { c.gates.splice(i, 1); changed(); }} />
          </div>
        );
      })}
      <AddLink onClick={() => { c.gates.push(emptyGate()); changed(); }}>New Qualifications</AddLink>
    </WCard>

    {err('reward_definitions') && <div className="banner error">{err('reward_definitions')}</div>}
    {c.reward_definitions.map((d, di) => (
      <WCard key={d.id} title={c.reward_definitions.length > 1 ? `Reward Definition ${di + 1}` : 'Reward Definition'} deleteLabel="Delete reward definition"
        onDelete={c.reward_definitions.length > 1 ? () => { c.reward_definitions.splice(di, 1); changed(); } : undefined}>
        {err(`definitions.${d.id}`) && <div className="banner error">{err(`definitions.${d.id}`)}</div>}
        {d.milestones.map((m, mi) => <MilestoneBlock key={m.id} m={m} def={d} index={mi} />)}
        <AddLink onClick={() => { d.milestones.push(emptyMilestone(nextPriority(d))); changed(); }}>New Milestone</AddLink>
      </WCard>
    ))}
    <AddLink dark onClick={() => { c.reward_definitions.push(emptyDefinition()); changed(); }}>New Reward Definition</AddLink>

    {/* The contest's one reward, after every reward definition: its rule gives each agent's reward (D-065) */}
    <WCard title="Reward" canCollapse>
      <div className="grid3">
        <F label="Reward Type" required path="reward.type"><LovSelect list="REWARD_TYPE" label="Reward Type" value={c.reward.type} onChange={v => { c.reward.type = v; changed(); }} /></F>
        <F label="Reward Object/Value" required path="reward.object_value">
          <TextInput label="Reward Object/Value" placeholder="Enter Reward Name" value={c.reward.object_value} maxLength={120} onChange={v => { c.reward.object_value = v; changed(); }} />
        </F>
        <F label="Reward Resolution" required path="reward.resolution"><LovSelect list="REWARD_RESOLUTION" label="Reward Resolution" value={c.reward.resolution} onChange={v => { c.reward.resolution = v; changed(); }} /></F>
        <F label="Reward Cap Value" required path="reward.cap_value"><NumInput aria-label="Reward Cap Value" value={c.reward.cap_value} onChange={v => { c.reward.cap_value = v; changed(); }} /></F>
        <F label="Reward Cap Instance" required path="reward.cap_instance"><LovSelect list="REWARD_CAP_INSTANCE" label="Reward Cap Instance" value={c.reward.cap_instance} onChange={v => { c.reward.cap_instance = v; changed(); }} /></F>
        <F label="Recurrence" required path="reward.recurrence"><LovSelect list="RECURRENCE" label="Recurrence" placeholder="Choose Option" value={c.reward.recurrence} onChange={v => { c.reward.recurrence = v; changed(); }} /></F>
        <F label="Reward Rule" required path="reward.rule" help="Gives each agent's reward, for example their highest milestone or NOT QUALIFIED.">
          <RuleSelect label="Reward Rule" purpose="REWARD" value={c.reward.rule} onChange={v => { c.reward.rule = v; changed(); }} />
        </F>
      </div>
    </WCard>

    <WCard title="Reward Qualifications (Consolidated)" canCollapse>
      <div className="grid3">
        <F label="Total Rewards" required path="total_rewards" help="How rewards from every reward definition add up for one agent.">
          <LovSelect list="TOTAL_REWARDS" label="Total Rewards" value={c.total_rewards} onChange={v => { c.total_rewards = v; changed(); }} />
        </F>
      </div>
    </WCard>
  </>;
}

/* ---------- 5. Preview Milestones Display (read-only, D-041) ---------- */
export function PreviewStep() {
  const { doc } = useWizard();
  const c = doc.config;
  const [seg, setSeg] = useState(c.segments[0]?.id || '');
  const segName = new Map(c.segments.map(s => [s.id, s.name]));
  const metrics = [...new Set(c.metrics.filter(m => m.segment_ids.includes(seg)).map(m => m.derived_name.trim()).filter(Boolean))];
  const gates = c.gates.filter(g => g.segment_ids.includes(seg));
  // Lowest tier first, as agents see them: Not Qualified / MDRT / COT / TOT
  const milestones = c.reward_definitions.flatMap(d => d.milestones).filter(m => m.routes.some(r => r.segment_ids.includes(seg)))
    .sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0));
  const routes = milestones.flatMap(m => m.routes.filter(r => r.segment_ids.includes(seg)).map(r => ({ id: r.id, label: routeLabel(m, r, segName) })));
  const Yn = () => <span className="yn-icons" aria-label="Met or not met"><span className="y">✓</span><span className="muted">|</span><span className="n">✕</span></span>;
  return <>
    <div className="grid3">
      <div className="f"><label htmlFor="pv-seg">Preview as</label>
        <select id="pv-seg" value={seg} onChange={e => setSeg(e.target.value)}>
          {c.segments.map(s => <option key={s.id} value={s.id}>{s.name || 'Unnamed segment'}</option>)}
        </select>
        <span className="help muted">What an agent in this segment sees. Values come from the pipeline.</span></div>
    </div>
    <WCard title="Current Achievement" canCollapse={false}>
      <div className="pv-table">
        <span className="pv-h">Contest Metrics</span><span className="pv-h">Value</span>
        {metrics.flatMap(n => [<span key={`${n}-n`}>{n}</span>, <span key={`${n}-v`} style={{ color: 'var(--fg)' }}>Placeholder Value</span>])}
        {!metrics.length && <span className="muted">No metrics for this segment.</span>}
      </div>
    </WCard>
    <WCard title="Qualification Requirements" canCollapse={false}>
      <div className="pv-req">
        {[...gates.map(g => ({ id: g.id, label: g.criteria_name || 'Unnamed criteria' })), ...routes].flatMap(x => [<span key={`${x.id}-l`}>{x.label}</span>, <Yn key={`${x.id}-y`} />])}
        {!gates.length && !routes.length && <span className="muted">Nothing to qualify for in this segment.</span>}
      </div>
    </WCard>
    <WCard title="Current Eligible Reward" canCollapse={false}>
      <p className="pv-big">{['Not Qualified', ...milestones.map(m => m.name || 'Milestone')].join(' / ')}</p>
    </WCard>
    <WCard title="Next Target Milestone" canCollapse={false}>
      <p className="pv-big">Placeholder Value</p>
    </WCard>
  </>;
}

/* ---------- 6. Content ---------- */
export function ContentStep() {
  const { doc, changed, readOnly } = useWizard();
  const ct = doc.config.content;
  return (
    <div className="step-body">
      <F label="Upload Contest Logo">
        <FileDrop kind="LOGO" accept="image/jpeg,image/png" label="Upload Contest Logo" hint="supports JPG & PNG, max size is 5MB" value={ct.logo} onChange={v => { ct.logo = v; changed(); }} />
      </F>
      <F label="Upload Brochure">
        <FileDrop kind="BROCHURE" accept="application/pdf,image/jpeg,image/png" label="Upload Brochure" hint="supports PDF, JPG & PNG, max size is 10MB" value={ct.brochure} onChange={v => { ct.brochure = v; changed(); }} />
      </F>
      <F label="Note(s)" path="content.notes">
        <textarea aria-label="Notes" rows={3} maxLength={NOTES_MAX} placeholder="Placeholder" value={ct.notes} disabled={readOnly} onChange={e => { ct.notes = e.target.value; changed(); }} />
        <span className="counter">{ct.notes.length}/{NOTES_MAX}</span>
      </F>
    </div>
  );
}
