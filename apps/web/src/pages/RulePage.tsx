import { Link, useNavigate, useParams } from 'react-router-dom';
import { business } from '../business.tsx';
import { RuleEditor } from '../rule-editor/RuleEditor.tsx';

export function RulePage() {
  const { id } = useParams();
  const nav = useNavigate();
  return (
    <>
      <div className="page-head">
        <div>
          <span className="crumbs"><Link to="/contests">Contest Setup ({business.code})</Link> &gt; <Link to="/rules">Rule Library</Link> &gt; <span>{id ? 'Edit rule' : 'New rule'}</span></span>
          <h1 className="page-title">{id ? 'Edit rule' : 'New rule'}</h1>
        </div>
      </div>
      <RuleEditor key={id || 'new'} mode="page" ruleId={id || null}
        onCreated={rid => nav(`/rules/${rid}`, { replace: true })}
        onDeleted={() => nav('/rules')} />
    </>
  );
}
