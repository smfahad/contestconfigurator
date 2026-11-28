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
  } else if (def.kind === 'RANK') {
    const r = def.rank!;
    body = <>
      <p>{out} is each agent's <b>place</b>{r.partition ? <> within each <b>{scope.fd(r.partition)?.label ?? r.partition}</b></> : null}, 1 being the top. Ties share a place.</p>
      <ol>{r.order.map(o => <li key={o.id}><ExprSummary e={o.expr} scope={scope} /> ({o.dir === 'ASC' ? 'lowest' : 'highest'} first)</li>)}</ol>
      {r.among ? <><p>Only these agents are ranked; others get no place:</p><GroupList g={r.among} scope={scope} /></> : <p>Every agent is ranked.</p>}
    </>;
  } else if (def.kind === 'ROLLUP') {
    const t = def.rollup!;
    body = <>
      <p>{out} is the <b>{AGGS[t.fn].label.toLowerCase()}</b> this value over each leader's team, where <b>{scope.fd(t.by)?.label || t.by || '…'}</b> says whose team an agent is in:</p>
      <ExprSummary e={t.expr} scope={scope} />
      {t.filter ? <><p>Counting only agents where:</p><GroupList g={t.filter} scope={scope} /></> : <p>Every agent in the team counts.</p>}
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
