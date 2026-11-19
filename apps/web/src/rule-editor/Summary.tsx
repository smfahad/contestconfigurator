import { AGGS, compareText, condParts, exprText, groupSentence, readableText, type Expr, type Group, type RuleDefinition, type RuleHeader, type Scope } from '@cc/rule-engine';

/* The Plain English tab: the rule as nested lists, plus the readable_text that gets stored */

function GroupList({ g, scope }: { g: Group; scope: Scope }) {
  if (!g.children.length) return <ul><li className="muted">No conditions yet</li></ul>;
  return (
    <ul>
      {g.children.map(c => {
        if (c.type === 'group') return <li key={c.id}><GroupBlock g={c} scope={scope} /></li>;
        if (c.type === 'compare') return <li key={c.id}><b>{compareText(c, scope)}</b></li>;
        const p = condParts(c, scope);
        return <li key={c.id}>{p
          ? <><b>{p.field}</b> {p.op}{p.value && <> <b>{p.value}</b></>}</>
          : <span className="muted">({c.field || 'choose a field'})</span>}</li>;
      })}
    </ul>
  );
}
function GroupBlock({ g, scope }: { g: Group; scope: Scope }) {
  const word = { ALL: 'All', ANY: 'Any', NONE: 'None' }[g.mode];
  return <><span className="sum-mode">{word} of these are true:</span><GroupList g={g} scope={scope} /></>;
}
function ExprSummary({ e, scope }: { e: Expr | null; scope: Scope }) {
  if (e && e.type === 'case') return (
    <ul>
      {e.whens.map(w => <li key={w.id}>when {groupSentence(w.when, scope)} → <ExprSummary e={w.then} scope={scope} /></li>)}
      <li>otherwise → <ExprSummary e={e.else} scope={scope} /></li>
    </ul>
  );
  return <b>{exprText(e, scope)}</b>;
}

export function Summary({ header, def, scope }: { header: RuleHeader; def: RuleDefinition; scope: Scope }) {
  const out = <code>{header.output_column || 'OUTPUT'}</code>;
  let body;
  if (def.kind === 'FLAG') {
    const word = { ALL: 'all', ANY: 'any', NONE: 'none' }[def.condition!.mode];
    body = <><p>{out} is <b>Y</b> when <b>{word}</b> of these are true, otherwise <b>N</b>:</p><GroupList g={def.condition!} scope={scope} /></>;
  } else if (def.kind === 'AGGREGATE') {
    const a = def.aggregate!;
    body = <>
      <p>{out} is the <b>{AGGS[a.fn].label.toLowerCase()}</b> this value for each agent:</p>
      <ExprSummary e={a.expr} scope={scope} />
      <p>Rows come from <b>{def.source || '…'}</b>{a.filter ? ', counting only rows where:' : '. Every row counts.'}</p>
      {a.filter && <GroupList g={a.filter} scope={scope} />}
    </>;
  } else {
    body = <><p>{out} =</p><ExprSummary e={def.expression} scope={scope} /></>;
  }
  return (
    <div className="sum">
      {body}
      <div className="readable"><code>rule_version.readable_text</code>{readableText(header, def, scope)}</div>
    </div>
  );
}
