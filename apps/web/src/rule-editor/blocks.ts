import {
  C, CMP_SYMBOL, FUNCS, G, MATH_SYMBOL, OPS, TYPE_LABEL, become, defaultValue, inferType, lc, mapT, nid, shape,
  type Condition, type Element, type Expr, type Field, type Group, type Scope, type ValueType,
} from '@cc/rule-engine';

/*
 * What a palette element does when it's dropped on (or clicked into) a part of the Blocks
 * builder. Each drop either changes the rule in place or says why it can't go there, so the
 * structured rule can never become invalid.
 */

export type Target =
  | { k: 'group'; g: Group; depth: number }
  | { k: 'cond'; c: Condition; parent: Group; part: 'field' | 'op' | 'value' }
  | { k: 'slot'; e: Expr; expected: ValueType | 'ANY'; canCase: boolean };

/** null when the drop worked, otherwise why it can't go there */
export type DropResult = string | null;

const MODE = { AND: 'ALL', OR: 'ANY', NOT: 'NONE' } as const;
const typeWord = (f: Field) => ({ STRING: 'text', NUMBER: 'number', DATE: 'date', ENUM: 'list' })[f.type];

export function accepts(t: Target, el: Element, scope: Scope): boolean {
  return dropProblem(t, el, scope) === null;
}

/** Works out whether the drop is allowed, without changing anything */
export function dropProblem(t: Target, el: Element, scope: Scope): DropResult {
  if (t.k === 'group') {
    if (el.k === 'field') return scope.fd(el.name) ? null : 'That column isn\'t available in this rule';
    if (el.k === 'logic' || (el.k === 'paren' && el.open)) return t.depth < 3 ? null : 'Groups can only go three deep';
    if (el.k === 'cmp' || el.k === 'value' || el.k === 'param') return 'Drop a column first, then drop the operator or value on it';
    return 'Formula parts go in a formula slot, not a condition';
  }
  if (t.k === 'cond') {
    const c = t.c, f = scope.fd(c.field);
    if (el.k === 'field') {
      const g = scope.fd(el.name);
      if (!g) return 'That column isn\'t available in this rule';
      if (t.part === 'value' && f && shape(c.operator) === 'single' && mapT(g.type) !== mapT(f.type))
        return `${f.label} is a ${typeWord(f)} column, so it can only be compared with another ${typeWord(f)} column`;
      return null;
    }
    if (el.k === 'logic') return null;
    if (!f) return 'Choose the column first';
    if (el.k === 'cmp') return OPS[f.type].some(o => o[0] === el.op) ? null : `${CMP_SYMBOL[el.op]} can't be used with ${f.label}, which is a ${typeWord(f)} column`;
    if (el.k === 'param') return f.type === 'DATE' ? null : `Contest dates only fit date columns, and ${f.label} is a ${typeWord(f)} column`;
    if (el.k === 'value') {
      const ok = { num: f.type === 'NUMBER', text: f.type === 'STRING' || f.type === 'ENUM', date: f.type === 'DATE', rel: f.type === 'DATE', list: f.type === 'ENUM' }[el.kind];
      return ok ? null : `${f.label} is a ${typeWord(f)} column, so that kind of value doesn't fit`;
    }
    return 'Formula parts go in a formula slot, not a condition';
  }
  // Formula slots only take what gives the type they need
  const fits = (got: ValueType | 'T' | null) => t.expected === 'ANY' || got === 'T' || got === null || got === t.expected;
  const need = t.expected === 'ANY' ? '' : ` This slot needs a ${TYPE_LABEL[t.expected].toLowerCase()}.`;
  if (el.k === 'field') {
    const f = scope.fd(el.name);
    if (!f) return 'That column isn\'t available in this rule';
    return fits(mapT(f.type)) ? null : `${f.label} is a ${typeWord(f)} column.${need}`;
  }
  if (el.k === 'value') {
    const got = ({ num: 'NUMBER', text: 'TEXT', date: 'DATE' } as Record<string, ValueType>)[el.kind];
    if (!got) return 'Value lists and relative dates only go in conditions';
    return fits(got) ? null : `That's a ${TYPE_LABEL[got].toLowerCase()}.${need}`;
  }
  if (el.k === 'param') return fits('DATE') ? null : `Contest dates are dates.${need}`;
  if (el.k === 'fn') return fits(FUNCS[el.fn].returns) ? null : `${FUNCS[el.fn].label} gives a ${TYPE_LABEL[FUNCS[el.fn].returns as ValueType].toLowerCase()}.${need}`;
  if (el.k === 'math') return fits('NUMBER') && (t.e.type === 'empty' || inferType(t.e, scope) !== 'TEXT' && inferType(t.e, scope) !== 'DATE') ? null : `${MATH_SYMBOL[el.fn]} works on numbers.${need}`;
  if (el.k === 'kw' && el.kw === 'CASE') return t.canCase ? null : 'If / then can only go two deep';
  if (el.k === 'cmp' || el.k === 'logic') return 'Operators and connectors go in conditions. Use IF (CASE) to add a condition to a formula';
  return 'In Blocks, brackets, commas and WHEN / THEN / OTHERWISE / END are added for you. Switch to Chips to place them yourself';
}

/** Applies the element to the target. Returns why not, if it can't go there. */
export function applyDrop(t: Target, el: Element, scope: Scope): DropResult {
  const why = dropProblem(t, el, scope);
  if (why) return why;
  if (t.k === 'group') {
    if (el.k === 'field') {
      const f = scope.fd(el.name)!;
      const op = OPS[f.type][0][0];
      t.g.children.push(C(f.name, op, defaultValue(f, op)));
    } else if (el.k === 'logic') t.g.children.push(G(MODE[el.op], [C()]));
    else t.g.children.push(G('ALL', [C()]));
    return null;
  }
  if (t.k === 'cond') {
    const c = t.c, f = scope.fd(c.field);
    if (el.k === 'logic') {
      // Dropping a connector on a condition puts it in a group with a new, empty condition
      const i = t.parent.children.indexOf(c);
      t.parent.children[i] = G(MODE[el.op], [c, C()]);
      return null;
    }
    if (el.k === 'field') {
      const g = scope.fd(el.name)!;
      if (t.part === 'value' && f && shape(c.operator) === 'single') { c.value = { type: 'field', field: g.name }; return null; }
      c.field = g.name;
      if (!f || f.type !== g.type || !OPS[g.type].some(o => o[0] === c.operator)) {
        c.operator = OPS[g.type][0][0];
        c.value = defaultValue(g, c.operator);
      }
      return null;
    }
    const field = f!;
    if (el.k === 'cmp') {
      const prev = c.operator;
      c.operator = el.op;
      if (shape(prev) !== shape(el.op)) c.value = defaultValue(field, el.op);
      return null;
    }
    if (el.k === 'param') {
      if (shape(c.operator) !== 'single') c.operator = 'GTE';
      c.value = { type: 'relative_date', amount: 0, unit: 'days', dir: 'before', anchor: el.anchor };
      return null;
    }
    if (el.k === 'value') {
      if (el.kind === 'list') {
        if (shape(c.operator) !== 'list') { c.operator = 'IN'; c.value = defaultValue(field, 'IN'); }
        return null;
      }
      if (el.kind === 'rel') {
        if (c.operator === 'WITHIN') return null;
        if (shape(c.operator) !== 'single') c.operator = 'GTE';
        c.value = { type: 'relative_date', amount: 12, unit: 'months', dir: 'before', anchor: 'contest.start_date' };
        return null;
      }
      if (shape(c.operator) !== 'single') { c.operator = OPS[field.type].find(o => shape(o[0]) === 'single')![0]; }
      c.value = defaultValue(field, c.operator);
      return null;
    }
    return null;
  }
  // Formula slot
  const e = t.e;
  if (el.k === 'field') become(e, `field:${el.name}`);
  else if (el.k === 'value') become(e, `lit:${({ num: 'NUMBER', text: 'TEXT', date: 'DATE' } as Record<string, string>)[el.kind]}`);
  else if (el.k === 'param') become(e, `param:${el.anchor}`);
  else if (el.k === 'fn') become(e, `fn:${el.fn}`);
  else if (el.k === 'kw') become(e, 'case');
  else if (el.k === 'math') {
    // A filled slot keeps its value as the left side: "FYP" + ÷ becomes "FYP ÷ …"
    const left = e.type === 'empty' ? null : { ...structuredClone(e), id: nid() };
    become(e, `fn:${el.fn}`);
    if (left && e.type === 'call') e.args[0] = left as Expr;
  }
  return null;
}

/** A short description of where a click on the palette will land */
export function targetLabel(t: Target | null, scope: Scope): string {
  if (!t) return '';
  if (t.k === 'group') return t.depth === 0 ? 'the conditions' : 'this group';
  if (t.k === 'cond') { const f = scope.fd(t.c.field); return f ? `the ${lc(f.label)} condition` : 'this condition'; }
  return 'the selected slot';
}
