import { useParams } from 'react-router-dom';
import { Link, useNavigate } from '../links.tsx';
import { BusinessTag, setupLabel } from '../business.tsx';
import { RuleEditor } from '../rule-editor/RuleEditor.tsx';

export function RulePage() {
  const { id } = useParams();
  const nav = useNavigate();
  return (
    <>
      <div className="page-head">
        <div>
          <span className="crumbs"><Link to="/contests">{setupLabel()}</Link> &gt; <Link to="/rules">Rule Library</Link> &gt; <span>{id ? 'Edit rule' : 'New rule'}</span></span>
          <div className="row" style={{ gap: 12 }}><h1 className="page-title">{id ? 'Edit rule' : 'New rule'}</h1><BusinessTag /></div>
        </div>
      </div>
      <RuleEditor key={id || 'new'} mode="page" ruleId={id || null}
        onCreated={rid => nav(`/rules/${rid}`, { replace: true })}
        onDeleted={() => nav('/rules')} />
    </>
  );
}
