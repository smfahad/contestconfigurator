import { Link, useNavigate, useParams } from 'react-router-dom';
import { RuleEditor } from '../rule-editor/RuleEditor.tsx';

export function RulePage() {
  const { id } = useParams();
  const nav = useNavigate();
  return (
    <>
      <div className="page-head">
        <div>
          <span className="crumb"><Link to="/rules">Rule library</Link> /</span>
          <h1>{id ? 'Edit rule' : 'New rule'}</h1>
        </div>
      </div>
      <RuleEditor key={id || 'new'} mode="page" ruleId={id || null}
        onCreated={rid => nav(`/rules/${rid}`, { replace: true })}
        onDeleted={() => nav('/rules')} />
    </>
  );
}
