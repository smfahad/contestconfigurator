import { useMemo, useState } from 'react';
import { TYPE_LABEL, ruleCode, type RuleKind, type ValueType } from '@cc/rule-engine';
import { api, type RuleDetail, type RuleListRow } from '../api.ts';
import { RuleEditor, type PublishedRef } from '../rule-editor/RuleEditor.tsx';
import { KindBadge, Loading, Modal, useLoad } from '../ui.tsx';

/*
 * A form field backed by the rule library. It stores a reference to one published
 * rule version. People can pick an existing rule, or create or edit one in a popup
 * without leaving the form. Contest form dropdowns that need a rule use this.
 */

export interface RuleRef {
  rule_id: string;
  rule_version_id: string;
  version: number;
  rule_no: number;
  name: string;
  output_column: string;
  kind: RuleKind;
  output_type: ValueType | null;
  readable_text: string;
  latest_version: number | null;
  latest_version_id: string | null;
  archived_at: string | null;
}

export async function refFor(ruleId: string, versionId?: string): Promise<RuleRef> {
  const d: RuleDetail = await api.rule(ruleId);
  const v = d.versions.find(x => x.id === versionId) || d.versions[0];
  return {
    rule_id: d.rule.id, rule_version_id: v.id, version: v.version, rule_no: d.rule.rule_no, name: v.name, output_column: v.output_column,
    kind: v.kind, output_type: v.output_type, readable_text: v.readable_text,
    latest_version: d.rule.latest_version, latest_version_id: d.versions[0]?.id ?? null, archived_at: d.rule.archived_at,
  };
}

interface FieldProps {
  value: RuleRef | null;
  onChange: (v: RuleRef | null) => void;
  /** Only rules whose output is one of these types can be picked */
  accept?: ValueType[];
  /** Rules already used elsewhere on the form */
  exclude?: string[];
  period?: { start: string | null; end: string | null };
  placeholder?: string;
}

export function RuleField({ value, onChange, accept, exclude, period, placeholder = 'No rule chosen' }: FieldProps) {
  const [dialog, setDialog] = useState<null | 'pick' | 'new' | 'edit'>(null);
  const done = async (ref: PublishedRef) => { onChange(await refFor(ref.rule_id, ref.rule_version_id)); setDialog(null); };
  const newer = value && value.latest_version && value.latest_version > value.version;
  return (
    <div className="rule-field">
      {value ? <>
        <span className="sub">{ruleCode(value.rule_no)}</span>
        <code>{value.output_column}</code>
        <span className="badge ok">v{value.version}</span>
        <KindBadge kind={value.kind} />
        {value.archived_at && <span className="badge">Archived</span>}
        {newer && <button className="badge warn" style={{ border: 0, cursor: 'pointer' }} title="Move to the newest version"
          onClick={async () => onChange(await refFor(value.rule_id, value.latest_version_id!))}>v{value.latest_version} available · Use it</button>}
        <span className="spacer" />
        <button className="btn sm" onClick={() => setDialog('edit')}>Edit rule</button>
        <button className="btn sm" onClick={() => setDialog('pick')}>Change</button>
        <button className="btn sm danger" onClick={() => onChange(null)}>Remove</button>
      </> : <>
        <span className="empty">{placeholder}</span>
        <span className="spacer" />
        <button className="btn sm" onClick={() => setDialog('pick')}>Choose from library</button>
        <button className="btn sm primary" onClick={() => setDialog('new')}>Create rule</button>
      </>}

      {dialog === 'pick' && <RulePickerDialog accept={accept} exclude={exclude} current={value?.rule_id} period={period}
        onPick={async r => { onChange(await refFor(r.id, r.latest_version_id!)); setDialog(null); }}
        onCreate={() => setDialog('new')} onClose={() => setDialog(null)} />}
      {(dialog === 'new' || dialog === 'edit') && (
        <Modal size="wide" title={dialog === 'new' ? 'New rule' : `Edit ${value!.output_column}`} onClose={() => setDialog(null)}>
          <RuleEditor mode="modal" ruleId={dialog === 'edit' ? value!.rule_id : null} period={period}
            initialKind={accept?.length === 1 && accept[0] === 'FLAG' ? 'FLAG' : undefined}
            onPublished={done} onClose={() => setDialog(null)} />
        </Modal>
      )}
    </div>
  );
}

export function RulePickerDialog({ accept, exclude = [], current, onPick, onCreate, onClose }: {
  accept?: ValueType[]; exclude?: string[]; current?: string; period?: FieldProps['period'];
  onPick: (r: RuleListRow) => void; onCreate: () => void; onClose: () => void;
}) {
  const rules = useLoad(() => api.rules(), []);
  const [q, setQ] = useState('');
  const [sel, setSel] = useState<string | null>(current || null);
  const list = useMemo(() => (rules.data || [])
    .filter(r => r.latest_version && !r.archived_at)
    .filter(r => !q || `${r.name} ${r.output_column} ${r.description} ${ruleCode(r.rule_no)}`.toLowerCase().includes(q.toLowerCase())), [rules.data, q]);
  const chosen = list.find(r => r.id === sel);
  const blocked = (r: RuleListRow) => (exclude.includes(r.id) && r.id !== current) ? 'Already on this form'
    : accept && !accept.includes(r.output_type!) ? `Gives ${r.output_type ? TYPE_LABEL[r.output_type] : 'an unknown type'}; this field needs ${accept.map(t => TYPE_LABEL[t]).join(' or ')}` : null;
  return (
    <Modal size="mid" title="Choose a rule" onClose={onClose} footer={<>
      <button className="btn" onClick={onCreate}>+ Create a new rule</button>
      <span className="spacer" />
      <button className="btn" onClick={onClose}>Cancel</button>
      <button className="btn primary" disabled={!chosen || !!blocked(chosen)} onClick={() => chosen && onPick(chosen)}>
        {chosen ? `Use ${chosen.output_column} v${chosen.latest_version}` : 'Use rule'}</button>
    </>}>
      <input type="search" placeholder="Search by name, output or description" value={q} onChange={e => setQ(e.target.value)} autoFocus aria-label="Search rules" />
      {!rules.data ? <Loading error={rules.error} /> : list.length === 0 ? <p className="muted">No published rules match. Create one instead.</p> : (
        <div className="pick-list" role="listbox" aria-label="Published rules">
          {list.map(r => {
            const why = blocked(r);
            return (
              <button key={r.id} className="pick" aria-pressed={sel === r.id} disabled={!!why} title={why || ''} onClick={() => setSel(r.id)}
                onDoubleClick={() => !why && onPick(r)}>
                <div className="pick-main">
                  <div className="row" style={{ gap: 6 }}><span className="sub">{ruleCode(r.rule_no)}</span><code>{r.output_column}</code>
                    <span className="badge ok">v{r.latest_version}</span><KindBadge kind={r.kind} />{r.stage && <span className="stage-pill">Stage {r.stage}</span>}</div>
                  <span>{why || r.readable_text}</span>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </Modal>
  );
}
