import { useState } from 'react';
import { Link } from 'react-router-dom';
import { AGGS, CATALOGUE_TYPE_LABEL, FUNCS, TYPE_LABEL, fillTpl } from '@cc/rule-engine';
import { BusinessTag, business } from '../business.tsx';
import { api, type CatalogueField, type CatalogueTableRow } from '../api.ts';
import { Loading, Modal, useConfirm, useLoad, useToast } from '../ui.tsx';

/* The tables and columns every builder dropdown comes from, and the function reference */

type TableForm = Omit<CatalogueTableRow, 'id' | 'fields'>;
type FieldForm = Omit<CatalogueField, 'id'>;

export function CataloguePage() {
  const toast = useToast();
  const confirm = useConfirm();
  const cat = useLoad(() => api.catalogue(), []);
  const [tableDlg, setTableDlg] = useState<{ id: string | null; form: TableForm } | null>(null);
  const [fieldDlg, setFieldDlg] = useState<{ tableId: string; id: string | null; form: FieldForm } | null>(null);

  async function delTable(t: CatalogueTableRow) {
    if (!(await confirm({ title: `Delete ${t.code}?`, body: `The table and its ${t.fields.length} columns are removed from the catalogue. Rules that use it block this.`, confirm: 'Delete table', danger: true }))) return;
    try { await api.deleteTable(t.id); toast(`Deleted ${t.code}`); cat.reload(); } catch (e: any) { toast(e.message); }
  }
  async function delField(f: CatalogueField) {
    if (!(await confirm({ title: `Delete ${f.name}?`, body: 'The column is removed from the catalogue. Rules that use it block this.', confirm: 'Delete column', danger: true }))) return;
    try { await api.deleteField(f.id); toast(`Deleted ${f.name}`); cat.reload(); } catch (e: any) { toast(e.message); }
  }

  return (
    <>
      <div className="page-head">
        <div>
          <span className="crumbs"><Link to="/contests">Contest Setup ({business.code})</Link> &gt; <span>Catalogue</span></span>
          <div className="row" style={{ gap: 12 }}><h1 className="page-title">Catalogue</h1><BusinessTag /></div>
          <p className="lead">Every field in the rule builder comes from here. Agent tables have one row per agent; fact tables have many rows per agent and are read by aggregated metric rules.</p>
        </div>
        <button className="btn primary" onClick={() => setTableDlg({ id: null, form: { code: '', label: '', physical_name: '', grain: '', role: 'FACT', description: '' } })}>+ New table</button>
      </div>
      {!cat.data ? <Loading error={cat.error} /> : cat.data.tables.map(t => (
        <section className="card" key={t.id} aria-label={t.code}>
          <div className="section-head">
            <div>
              <h2 className="row" style={{ gap: 8 }}><code>{t.code}</code><span className={t.role === 'AGENT' ? 'badge accent' : 'badge'}>{t.role === 'AGENT' ? 'Agent table' : 'Fact table'}</span></h2>
              <p className="sub">{t.label} · <code>{t.physical_name}</code>{t.grain && ` · ${t.grain}`}</p>
            </div>
            <div className="row">
              <button className="btn sm" onClick={() => setFieldDlg({ tableId: t.id, id: null, form: { name: '', label: '', type: 'STRING', values: [], description: '' } })}>+ Column</button>
              <button className="btn sm" onClick={() => setTableDlg({ id: t.id, form: { code: t.code, label: t.label, physical_name: t.physical_name, grain: t.grain, role: t.role, description: t.description } })}>Edit table</button>
              <button className="btn sm danger" onClick={() => delTable(t)}>Delete</button>
            </div>
          </div>
          <div className="tbl">
            <table>
              <thead><tr><th>Column</th><th>Type</th><th>Values or notes</th><th className="actions"></th></tr></thead>
              <tbody>
                {t.fields.map(f => (
                  <tr key={f.id}>
                    <td>{f.label}<br /><code className="sub">{f.name}</code></td>
                    <td>{CATALOGUE_TYPE_LABEL[f.type]}</td>
                    <td>{f.values.length > 0 && <>{f.values.map(v => v.value === v.label ? v.value : `${v.value} (${v.label})`).join(', ')}{f.description && <br />}</>}
                      {f.description && <span className="muted">{f.description}</span>}</td>
                    <td className="actions">
                      <button className="btn sm" onClick={() => setFieldDlg({ tableId: t.id, id: f.id, form: { name: f.name, label: f.label, type: f.type, values: f.values, description: f.description } })}>Edit</button>{' '}
                      <button className="btn sm danger" onClick={() => delField(f)}>Delete</button>
                    </td>
                  </tr>
                ))}
                {t.fields.length === 0 && <tr><td colSpan={4} className="muted">No columns yet.</td></tr>}
              </tbody>
            </table>
          </div>
        </section>
      ))}

      <section className="card" aria-labelledby="fn-h">
        <div className="section-head"><div><h2 id="fn-h">Functions</h2>
          <p className="muted">Every function in the formula picker, with its Spark SQL. Adding one means a row in the rule engine's registry and a test.</p></div></div>
        <div className="tbl">
          <table>
            <thead><tr><th>Function</th><th>Inputs → output</th><th>Spark SQL</th></tr></thead>
            <tbody>
              {Object.entries(FUNCS).map(([k, s]) => (
                <tr key={k}>
                  <td>{s.infix ? `${s.label} ${s.name}` : s.label}<br /><code className="sub">{k}</code></td>
                  <td>{s.args.map(t => (t === 'T' ? 'any' : TYPE_LABEL[t])).join(', ')}{s.scale ? ', decimal places' : ''} → {s.returns === 'T' ? 'same as input' : TYPE_LABEL[s.returns]}
                    {s.note && <><br /><span className="muted">{s.note}</span></>}</td>
                  <td><code>{fillTpl(s.sql, ['a', 'b'], 'n' as any)}</code></td>
                </tr>
              ))}
              {Object.entries(AGGS).map(([k, s]) => (
                <tr key={k}><td>{s.label}<br /><code className="sub">{k}</code></td>
                  <td>Rows of a fact table → one value per agent<br /><span className="muted">Aggregated metric rules only</span></td>
                  <td><code>{s.sql}(a)</code></td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {tableDlg && <TableDialog init={tableDlg.form} isNew={!tableDlg.id} onClose={() => setTableDlg(null)} onSave={async f => {
        if (tableDlg.id) await api.updateTable(tableDlg.id, f); else await api.createTable(f);
        toast(`Saved ${f.code}`); setTableDlg(null); cat.reload();
      }} />}
      {fieldDlg && <FieldDialog init={fieldDlg.form} isNew={!fieldDlg.id} onClose={() => setFieldDlg(null)} onSave={async f => {
        if (fieldDlg.id) await api.updateField(fieldDlg.id, f); else await api.createField(fieldDlg.tableId, f);
        toast(`Saved ${f.name}`); setFieldDlg(null); cat.reload();
      }} />}
    </>
  );
}

const upperName = (s: string) => s.toUpperCase().replace(/[\s-]+/g, '_');

function TableDialog({ init, isNew, onSave, onClose }: { init: TableForm; isNew: boolean; onSave: (f: TableForm) => Promise<void>; onClose: () => void }) {
  const [f, setF] = useState(init);
  const [err, setErr] = useState<string | null>(null);
  const set = (k: keyof TableForm, v: string) => setF(x => ({ ...x, [k]: v }));
  const submit = () => onSave(f).catch(e => setErr(e.message));
  return (
    <Modal title={isNew ? 'New table' : `Edit ${init.code}`} onClose={onClose} footer={<>
      <button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" onClick={submit}>Save table</button></>}>
      {err && <div className="error-box">{err}</div>}
      <div className="form-grid">
        <div className="fl"><label htmlFor="t-code">Code</label><input id="t-code" className="mono" value={f.code} onChange={e => set('code', upperName(e.target.value))} placeholder="PRODUCTION_FACT" /></div>
        <div className="fl"><label htmlFor="t-label">Label</label><input id="t-label" value={f.label} onChange={e => set('label', e.target.value)} /></div>
        <div className="fl wide"><label htmlFor="t-phys">Databricks table</label><input id="t-phys" className="mono" value={f.physical_name} onChange={e => set('physical_name', e.target.value)} placeholder="catalog.schema.table" /></div>
        <div className="fl"><label htmlFor="t-role">Role</label>
          <select id="t-role" value={f.role} onChange={e => set('role', e.target.value)}>
            <option value="AGENT">Agent table (one row per agent)</option><option value="FACT">Fact table (many rows per agent)</option>
          </select></div>
        <div className="fl"><label htmlFor="t-grain">Grain</label><input id="t-grain" value={f.grain} onChange={e => set('grain', e.target.value)} placeholder="One row per policy event" /></div>
        <div className="fl wide"><label htmlFor="t-desc">Description</label><textarea id="t-desc" rows={2} value={f.description} onChange={e => set('description', e.target.value)} /></div>
      </div>
    </Modal>
  );
}

function FieldDialog({ init, isNew, onSave, onClose }: { init: FieldForm; isNew: boolean; onSave: (f: FieldForm) => Promise<void>; onClose: () => void }) {
  const [f, setF] = useState(init);
  const [values, setValues] = useState(init.values.map(v => (v.value === v.label ? v.value : `${v.value} | ${v.label}`)).join('\n'));
  const [err, setErr] = useState<string | null>(null);
  const submit = () => {
    const parsed = values.split('\n').map(l => l.trim()).filter(Boolean).map(l => {
      const [value, label] = l.split('|').map(x => x.trim());
      return { value, label: label || value };
    });
    onSave({ ...f, values: f.type === 'ENUM' ? parsed : [] }).catch(e => setErr(e.message));
  };
  return (
    <Modal title={isNew ? 'New column' : `Edit ${init.name}`} onClose={onClose} footer={<>
      <button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" onClick={submit}>Save column</button></>}>
      {err && <div className="error-box">{err}</div>}
      <div className="form-grid">
        <div className="fl"><label htmlFor="f-name">Column name</label><input id="f-name" className="mono" value={f.name} onChange={e => setF({ ...f, name: upperName(e.target.value) })} placeholder="PRODUCT_TYPE" /></div>
        <div className="fl"><label htmlFor="f-label">Label in the builder</label><input id="f-label" value={f.label} onChange={e => setF({ ...f, label: e.target.value })} placeholder="Product type" /></div>
        <div className="fl"><label htmlFor="f-type">Type</label>
          <select id="f-type" value={f.type} onChange={e => setF({ ...f, type: e.target.value as FieldForm['type'] })}>
            {Object.entries(CATALOGUE_TYPE_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select></div>
        {f.type === 'ENUM' && <div className="fl wide"><label htmlFor="f-values">Values, one per line</label>
          <textarea id="f-values" rows={5} className="mono" value={values} onChange={e => setValues(e.target.value)} placeholder={'Regular\nSingle\nY | Yes'} />
          <span className="help">Write <code>VALUE | Label</code> to show a friendlier label.</span></div>}
        <div className="fl wide"><label htmlFor="f-desc">Description</label><textarea id="f-desc" rows={2} value={f.description} onChange={e => setF({ ...f, description: e.target.value })} /></div>
      </div>
    </Modal>
  );
}
