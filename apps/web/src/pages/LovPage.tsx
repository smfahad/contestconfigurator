import { useState } from 'react';
import { Link } from 'react-router-dom';
import { LOV_LISTS } from '@cc/contest';
import { BusinessTag, business } from '../business.tsx';
import { api, type LovItem } from '../api.ts';
import { Loading, Modal, useConfirm, useLoad, useToast } from '../ui.tsx';

/* Admin page for the wizard's dropdown values (D-026). Codes are fixed; labels, order and active can change. */

const REWARD_LISTS = new Set(['REWARD_RESOLUTION', 'REWARD_CAP_INSTANCE', 'RECURRENCE', 'TOTAL_REWARDS']);

export function LovPage() {
  const toast = useToast();
  const confirm = useConfirm();
  const lovs = useLoad(() => api.lovs(), []);
  const [list, setList] = useState('AGENT_LEVEL');
  const [edit, setEdit] = useState<LovItem | 'new' | null>(null);
  const items = lovs.data?.lists[list] || [];
  const parentChild = !!LOV_LISTS[list]?.parentChild;

  async function move(i: number, dir: -1 | 1) {
    const a = items[i], b = items[i + dir];
    if (!b) return;
    try {
      await api.updateLov(a.id, { label: a.label, active: a.active, attrs: a.attrs, sort_order: b.sort_order });
      await api.updateLov(b.id, { label: b.label, active: b.active, attrs: b.attrs, sort_order: a.sort_order });
      lovs.reload();
    } catch (e: any) { toast(e.message); }
  }
  async function toggle(it: LovItem) {
    try { await api.updateLov(it.id, { label: it.label, active: !it.active, attrs: it.attrs, sort_order: it.sort_order }); lovs.reload(); } catch (e: any) { toast(e.message); }
  }
  async function remove(it: LovItem) {
    if (!(await confirm({ title: `Delete ${it.label}?`, body: 'Only values no contest uses can be deleted. Otherwise make it inactive.', confirm: 'Delete value', danger: true }))) return;
    try { await api.deleteLov(it.id); toast(`Deleted ${it.label}`); lovs.reload(); } catch (e: any) { toast(e.message); }
  }

  return (
    <>
      <div className="page-head">
        <div>
          <span className="crumbs"><Link to="/contests">Contest Setup ({business.code})</Link> &gt; <span>Lists of values</span></span>
          <div className="row" style={{ gap: 12 }}><h1 className="page-title">Lists of values</h1><BusinessTag /></div>
          <p className="lead">The choices in the contest wizard's dropdowns. Contests save the code, so renaming a label never changes a contest. Inactive values stay on contests that already use them but can't be picked again.</p>
        </div>
      </div>
      {!lovs.data ? <Loading error={lovs.error} /> : (
        <div className="lov-layout">
          <nav className="card lov-lists" aria-label="Lists">
            {Object.entries(LOV_LISTS).map(([k, l]) => (
              <button key={k} aria-current={k === list} onClick={() => setList(k)}>
                {l.label} ({(lovs.data!.lists[k] || []).length})<span>{l.usedBy}</span>
              </button>
            ))}
          </nav>
          <section className="card">
            <div className="section-head">
              <div><h2>{LOV_LISTS[list].label}</h2><p className="muted">Used by {LOV_LISTS[list].usedBy}.{parentChild && ' Each value is a parent (fact or metric table) and an attribute (field); contests save PARENT.ATTRIBUTE.'}</p></div>
              <button className="btn primary" onClick={() => setEdit('new')}>+ Add value</button>
            </div>
            <div className="tbl">
              <table>
                <thead><tr><th>Order</th><th>Label</th><th>Code{parentChild ? ' (parent.attribute)' : ''}</th>{REWARD_LISTS.has(list) && <th>Help text</th>}<th>Status</th><th className="actions"></th></tr></thead>
                <tbody>
                  {items.map((it, i) => (
                    <tr key={it.id}>
                      <td className="row" style={{ gap: 2 }}>
                        <button className="icon-btn" style={{ margin: 0 }} disabled={i === 0} onClick={() => move(i, -1)} aria-label={`Move ${it.label} up`}>↑</button>
                        <button className="icon-btn" style={{ margin: 0 }} disabled={i === items.length - 1} onClick={() => move(i, 1)} aria-label={`Move ${it.label} down`}>↓</button>
                      </td>
                      <td>{it.label}</td>
                      <td><code>{it.code}</code></td>
                      {REWARD_LISTS.has(list) && <td className="muted">{it.attrs.help}</td>}
                      <td><button className={`badge ${it.active ? 'ok' : ''}`} style={{ border: 0, cursor: 'pointer' }} onClick={() => toggle(it)}
                        title={it.active ? 'Make inactive' : 'Make active'}>{it.active ? 'Active' : 'Inactive'}</button></td>
                      <td className="actions">
                        <button className="btn sm" onClick={() => setEdit(it)}>Edit</button>{' '}
                        <button className="btn sm danger" onClick={() => remove(it)}>Delete</button>
                      </td>
                    </tr>
                  ))}
                  {!items.length && <tr><td colSpan={6} className="muted">No values yet.</td></tr>}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}
      {edit && <LovDialog list={list} item={edit === 'new' ? null : edit} onClose={() => setEdit(null)}
        onSaved={() => { setEdit(null); lovs.reload(); toast('Saved'); }} />}
    </>
  );
}

function LovDialog({ list, item, onClose, onSaved }: { list: string; item: LovItem | null; onClose: () => void; onSaved: () => void }) {
  const parentChild = !!LOV_LISTS[list]?.parentChild;
  const [label, setLabel] = useState(item?.label || '');
  const [code, setCode] = useState(item?.code || '');
  const [parent, setParent] = useState(item?.attrs.parent || '');
  const [attribute, setAttribute] = useState(item?.attrs.attribute || '');
  const [help, setHelp] = useState(item?.attrs.help || '');
  const [err, setErr] = useState<string | null>(null);
  const attrs = { ...(parentChild ? { parent, attribute } : {}), ...(REWARD_LISTS.has(list) ? { help } : {}) };
  const save = async () => {
    try {
      if (item) await api.updateLov(item.id, { label, active: item.active, sort_order: item.sort_order, attrs });
      else await api.createLov({ list_code: list, code: code || label, label, attrs });
      onSaved();
    } catch (e: any) { setErr(e.message); }
  };
  return (
    <Modal title={item ? `Edit ${item.label}` : `New ${LOV_LISTS[list].label.toLowerCase()}`} onClose={onClose} footer={<>
      <button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" onClick={save}>Save</button></>}>
      {err && <div className="error-box">{err}</div>}
      <div className="form-grid">
        <div className="fl"><label htmlFor="lov-label">Label</label><input id="lov-label" value={label} onChange={e => setLabel(e.target.value)} placeholder="Shown in the dropdown" /></div>
        {parentChild ? <>
          <div className="fl"><label htmlFor="lov-parent">Parent</label><input id="lov-parent" className="mono" value={parent} disabled={!!item}
            onChange={e => setParent(e.target.value.toUpperCase())} placeholder="PRODUCTION_FACT" /><span className="help">Fact or metric table</span></div>
          <div className="fl"><label htmlFor="lov-attr">Attribute</label><input id="lov-attr" className="mono" value={attribute} disabled={!!item}
            onChange={e => setAttribute(e.target.value.toUpperCase())} placeholder="FYP" /><span className="help">Field in the parent. Saved as {parent || 'PARENT'}.{attribute || 'ATTRIBUTE'}</span></div>
        </> : (
          <div className="fl"><label htmlFor="lov-code">Code</label><input id="lov-code" className="mono" value={code} disabled={!!item}
            onChange={e => setCode(e.target.value.toUpperCase().replace(/\s+/g, '_'))} placeholder={label ? label.toUpperCase().replace(/\s+/g, '_') : 'CODE'} />
            <span className="help">{item ? 'Codes can\'t change; contests store them.' : 'What contests store. Defaults to the label.'}</span></div>
        )}
        {REWARD_LISTS.has(list) && <div className="fl wide"><label htmlFor="lov-help">Help text</label>
          <textarea id="lov-help" rows={2} value={help} onChange={e => setHelp(e.target.value)} /><span className="help">One line shown under the dropdown.</span></div>}
      </div>
    </Modal>
  );
}
