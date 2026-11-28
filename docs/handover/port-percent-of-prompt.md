# Prompt: add "% of" and formula conditions (and check the other missing changes)

Copy everything below the line into the agent working on the parallel codebase.

---

You're working on the Contest Configurator: an npm workspaces monorepo with `packages/rule-engine`, `packages/contest`, `apps/api` (Fastify + pg) and `apps/web` (React + Vite). Your codebase branched off `main` of `git@github.com:smfahad/contestconfigurator.git` at commit `ab0ccda` ("Add the developer's drag-and-drop rule builder"). Since then, other work landed on that `main` that your branch doesn't have. Part 1 is the change you must add. Part 2 lists the rest, so you can check what else is missing.

**If you can reach that repo,** run `git fetch` and `git cherry-pick 71dfbb4` (Part 1), then fix any conflicts against your code. Read the commit before you start. **If you can't reach it,** build Part 1 from the spec below. Either way, adapt it to how your code is laid out now rather than copying it line for line, and keep the rule logic in `packages/rule-engine` only.

**Why this matters now:** the production Neon database already has a published rule, DERIVED_MDRT_FYP v2, that uses both features. If your code reads that database without them, that rule won't compile, show or validate.

## Part 1 · "% of" and formula conditions (decision D-061)

The user's formula, which must be stored exactly as written, with no worked-out numbers like 199,200 or ×0.1:

> IF 100% of YTD_FYP_COMBINED + 10% of FYP_YTD_GROUP_INSURANCE + 6% of YTD_FYP_SP ≥ 50% of 398,400 AND 6% of YTD_FYP_UNIT_TRUST ≥ 0 THEN (that sum) + 6% of YTD_FYP_UNIT_TRUST ELSE (that sum)

The engine couldn't express it for two reasons: there was no "percent of" function, and a condition could only compare one column with a value. You need to add two things.

### 1. A `PERCENT_OF` function

**`packages/rule-engine/src/registry.ts`:**
- Add an optional `text?: string` to `FuncSpec`. It's a plain-English template for when "name(a, b)" doesn't read well.
- Add this row to `FUNCS`, after `MULTIPLY`:

```ts
PERCENT_OF: { label: '% of', name: 'Percent of', cat: 'Maths', infix: true, op: true, args: ['NUMBER', 'NUMBER'], argNames: ['percent', 'value'], returns: 'NUMBER',
  sql: '{1} * {0} / 100', py: '{1} * {0} / 100', text: '{0}% of {1}', note: '10 % of FYP is FYP × 10 ÷ 100' },
```

- The arguments are the percent first, then the value: `{ "type": "call", "fn": "PERCENT_OF", "args": [10, FYP] }`. Spark SQL is `FYP * 10 / 100`.

**`packages/rule-engine/src/text.ts`:** in `exprText`, for a `call`, use `s.text` when it's set, before the infix handling. Render each argument with `nested = true`. Don't bracket the result: "10% of FYP" reads clearly inside a sum, while a sum inside it does get brackets.

```ts
if (s.text) return s.text.replace(/\{(\d)\}/g, (_, i) => exprText(e.args[Number(i)], scope, true));
```

### 2. A `compare` condition node (a "formula condition")

This node has a formula on each side, compared as numbers. It can go anywhere a condition can: in a Yes / No flag's conditions, in an aggregate's row filter, and in an If / then's WHEN.

**`types.ts`:**

```ts
export interface Compare { id: string; type: 'compare'; left: Expr; operator: string; right: Expr }
export type CondNode = Group | Condition | Compare;
```

**`registry.ts`:** add `export const COMPARE_OPS = ['GTE', 'GT', 'LTE', 'LT', 'EQ', 'NEQ'] as const;`. It reuses the existing `SQL_OP` / `PY_OP` maps.

**`model.ts`:**
- A factory: `export const K = (left = X(), operator = 'GTE', right = X()): Compare => ({ id: nid(), type: 'compare', left, operator, right });`
- `compareExprs(d)`: walk every condition root and return `left` and `right` of each compare.
- `findExpr` must also search `compareExprs(d)`, so the builder can edit expressions inside a compare.
- `refsOf` must include fields read inside compares. **This is important:** it's how the rules a compare reads get pinned in `depends_on` and built into the combined SQL and PySpark.
- In `collectIssues`, add `checkCompare` and call it from `checkGroup` when `c.type === 'compare'`. Use these exact messages, put on the compare's node id:
  - an empty slot, or a literal with no value → `Formula condition: fill N empty slot(s)`
  - a `case` inside either side → `Formula condition: If / then can't go inside it`
  - an operator not in `COMPARE_OPS` → `Formula condition: choose how to compare`
  - either side not a NUMBER → `Formula condition: both sides must be numbers, not <type label, lower case>`
  - a field not in scope → `<FIELD> isn't available in this rule`
  - an unknown function → `Unknown function <fn>`

**`compile.ts`:**
- **SQL:** `groupSql` renders a compare as `${exprSql(left)} ${SQL_OP[op]} ${exprSql(right)}`.
- **PySpark:** `groupPy` renders it bracketed as a whole, `(${exprPy(left, …, true)} ${PY_OP[op]} ${exprPy(right, …, true)})`. The brackets are needed because Python's `&` and `|` bind tighter than comparisons.

**`text.ts`:** add `compareText(c, scope)`. It gives the left text, then the NUMBER operator's label from `OPS.NUMBER` (for example "is at least"), then the right text. Use it in `groupSentence`.

### 3. Builder (`apps/web/src/rule-editor/`)

- **`dnd.ts`:** add `{ kind: 'compare' }` to `DragItem`.
- **`Palette.tsx`:** add a "Formula ≥ formula" chip in the Connectors section. Its tooltip: "Compare two formulas, for example 100% of A + 10% of B is at least 50% of 398,400. Drop inside a group."
- **`Builder.tsx`:**
  - The group drop zone accepts `compare`. The new `K()` replaces the blank starter condition if that's the only child; otherwise it goes at the end.
  - Add a `CompareView`: a "Formula" pill, the left `ExprView` (expected NUMBER, no If / then allowed), an operator dropdown limited to `COMPARE_OPS`, the right `ExprView` and a remove button.
  - A number operator dropped on it changes the operator. Mark it incomplete like other nodes.
- **`Summary.tsx`** (Plain English tab): show a compare as `compareText(c, scope)`.
- `% of` appears in the Maths palette automatically, from the `FUNCS` row.

If your builder also has a chips/text mode, its parser and printer need `% of` and compares too. Every existing rule must still round-trip with identical SQL and PySpark.

### 4. Docs

- **`docs/decisions.md`:** add D-061 (or your next free number): "Rules can say '% of', and compare two formulas in a condition", with the reasoning above.
- **`docs/rule-definition.md`:**
  - Add the `compare` node JSON: `{ "id": "c3", "type": "compare", "left": {…}, "operator": "GTE", "right": {…} }`.
  - Say that group children can now be groups, conditions or compares.
  - Add `PERCENT_OF` to the function list.

### 5. Tests: add `packages/rule-engine/test/formula.test.ts`

Build the DERIVED_MDRT_FYP formula above as a CALC rule that reads four published General aggregates. Each aggregate is a SUM of one column over the contest period. Then check that:

1. **The rule compiles cleanly:** no issues, output type NUMBER, and readable text that starts `… = if (100% of A + 10% of B) + 6% of C is at least 50% of 398,400 and 6% of D is at least 0 then …`.
2. **The SQL has these exact lines:**
   - `WHEN ((A * 100 / 100) + (B * 10 / 100)) + (C * 6 / 100) >= 398400 * 50 / 100`
   - `AND D * 6 / 100 >= 0`
3. **The PySpark has** `(F.col("D") * F.lit(6) / 100) >= F.lit(0))`.
4. **Pinning works:** `depends_on` holds the four aggregate rules, and the combined SQL has a WITH step for each.
5. **Compares work outside If / then:** in a flag (`A + B > 25% of C`) and in an aggregate filter (`WHERE X * 10 / 100 <= Y`).
6. **The three validation messages appear:** one empty slot, a text column on one side, and the `IN` operator.

`npm test` and `npm run typecheck` must pass.

## Part 2 · Other changes on `main` since `ab0ccda`

Check whether your branch already has each of these. If it doesn't, ask the user before you port it. Commits are in order:

| Commits | Decision | What it does |
|---|---|---|
| `cdd263f`, `e684724`, `e32a054`, `c80827d` | D-057 | **Combined code.** The rule editor's Spark SQL, PySpark and JSON tabs show the rule with every rule it reads built in: WITH steps from each pinned version's stored code, in stage order. Adds `packages/rule-engine/src/combined.ts` and `POST /api/rule-versions/closure`. Rules that read no other rules read the agent tables instead of `contest_agent_table`. PySpark raises an error if one rule is read at two versions. |
| `b74fba1` | – | **Tests.** Engine tests for a complex nested rule set (`combined-complex.test.ts`). |
| `a371628`, `c473fc0` | D-058, D-059 | **PySpark export.** The contest's Pipeline export popup shows one PySpark script that works out segments, metrics, qualifications, milestones and rewards (`packages/contest/src/pipeline.ts`, `GET /api/contests/:id/export.py`). Adds an AGENT_LEVEL column to the AGENT_FACT catalogue (migration `003_agent_level_column.sql`). |
| `4adc9fe`, `aea0a80` | D-060 | **Automatic republishing.** Publishing a rule gives every rule that reads it a new version reading the latest, in stage order. Draft contests move to the new versions. Each version stores `combined_sql` and `combined_pyspark` (migration `004_combined_code.sql`), and `npm run db:refresh` rebuilds them. |
| `71dfbb4` | D-061 | **Part 1 above.** It also makes `/api/health` return `commit: RENDER_GIT_COMMIT`. |

**Migrations, if you share the production Neon database:**
- Neon's `schema_migrations` table already records `003_agent_level_column.sql` and `004_combined_code.sql`. Migrations are tracked by file name.
- If your branch has its own `003_*.sql` or `004_*.sql` with different names, they'll run as new migrations, and anything that touches the same columns will clash.
- Renumber your own migrations after 004, and never edit one that's already applied.

**When you're done,** report what you added, what you skipped and why, and the test results.

## Part 3 · Added on 27 Nov 2026: rewards moved, and a new contest

Two more changes landed on `main` after this prompt was written. Port them too.

| Commits | Decision | What it does |
|---|---|---|
| `1345762` | D-062 | **Rewards are one list for the contest.** `Milestone.rewards` is gone; `ContestConfig.rewards` holds every reward, after all the Reward Definition blocks, with a "+ New Reward" button. A reward is earned when its reward rule is Y (no "milestone reached" condition any more). `normaliseConfig` lifts old milestone rewards into the list, keeping ids so `reward:<id>` usage rows still match. The export JSON gains `rewards`, and the PySpark script writes `REWARDn_EARNED`. |
| `1c6d33f` | D-063 | **PWP 2027 contest from user story ARVIJ-225.** `apps/api/src/scripts/contests/pwp-2027.ts` and `npm run db:load-contest -- pwp`: catalogue additions (PERSISTENCY_FACT and new columns and values), 21 rules named `PWP_…`, and the contest. The seed runs it too. |

**Urgent if you share the production Neon database:** contest PWP_2027 is saved in the new shape, with no `rewards` on its milestones. Code that reads `milestone.rewards` without a fallback will crash or show nothing for it. Port D-062 first, or at least read `config.rewards` when `milestone.rewards` is missing.

**And D-064 (`ed48c05`), also on 27 Nov 2026:** each reward has an optional `milestone_id`. With it the reward is earned by reaching that milestone, and with Highest Tier Wins only when it's the agent's highest. The reward rule becomes optional. `normaliseConfig` gives rewards lifted off milestones their original `milestone_id`. PWP now has 12 rules: its tiers use the shared Milestone Threshold Rule, its rewards pick their tiers, and 9 rules are archived.

**And D-065 (`36e8f1e`), which replaces D-062 and D-064:** a contest has **one** reward, `config.reward` (an object, not a list), with no "+ New Reward" and no milestone picker. Its Reward rule may give text (the agent's reward, for example "PREMIER WEALTH PLANNER") or Yes / No: `PURPOSES.REWARD.needs` is `['TEXT', 'FLAG']`, and `needs` is now a list for every purpose. The PySpark script writes `ELIGIBLE_REWARD`. Contests use complete rules (no `{derived_metric}` / `:milestone_value` templates): PWP's routes use its four tier rules, and 765's use TOT_FYP_RULE … MDRT_INCOME_RULE.

**And D-066 (`310812b`), on 28 Nov 2026: no templates.** The rule builder no longer offers the Base metric, Derived metric or Milestone value placeholders. `PLACEHOLDERS` is gone from `registry.ts`, along with its scope fields in `model.ts`, the compile mapping in `compile.ts`, the template-slot block in `combined.ts` and `Field.placeholder`. A rule that uses `$BASE_METRIC` and the like is now invalid ("isn't available in this rule"). In `pipeline.ts`, rule functions take only `as_on_date`, and cards and routes call their rule with no arguments. A contest that still pins a template version gets a "to check" note. The seed no longer creates Production Rule, Milestone Threshold Rule or Highest MDRT Milestone. **If you share the production Neon database:** MDRT_01's metric cards now pin DERIVED_FYP, DERIVED_FYC and the two TPC rules, and RUL-019 and RUL-020 are archived. If your builder still offers the placeholders, a rule saved with one won't publish on `main`.

**And D-067 (`f4dd402`), on 28 Nov 2026: PRUMDA 2027 and a shared loader.** `apps/api/src/scripts/contests/loader.ts` now holds the story-contest loader (`loadStoryContest`), and `pwp-2027.ts` and `prumda-2027.ts` are definitions on it (`npm run db:load-contest -- prumda`). The seed loads both and then calls `refreshCombined`. **If you share the production Neon database:** contest PRUMDA_2027 (Draft) and 17 `PRUMDA_` rules are there, and METRIC_STORE has four new columns: DIRECT_UNIT_TPC, GROUP_TPC, DIRECT_UNIT_IPR and GROUP_IPR. Nothing in the engine or the contest shape changed.

**And D-068 to D-071 (`534728d`, `4bb585d`, `771b2fd`, `26f0ab7`), on 28 Nov 2026: rankings, team totals and the three ranking contests.**
- **Two new rule kinds:** `RANK` (definition key `rank`: `among` group, `partition` column, `order` of one to three `{expr, dir}`) and `ROLLUP` (key `rollup`: `fn`, `by` column, `expr`, `filter`). They are handled in `types.ts`, `model.ts` (normalise, walkers, scope, validation), `compile.ts` (SQL and PySpark), `text.ts`, `combined.ts`, the builder panels in `RuleEditor.tsx` / `Summary.tsx` / `Palette.tsx`, and `packages/contest/src/pipeline.ts`. PySpark imports `Window` only when a ranking is present (`usesWindow`). Older kinds publish exactly the keys they did. Tests: `packages/rule-engine/test/ranking.test.ts`.
- **Migration `005_rank_rollup_kinds.sql`** widens `rule.kind`; the API's zod enum allows the new kinds.
- **Two functions:** `IF_YES` (Text if Yes) and `JOIN_LIST` (Join non-empty), used by the ranking contests' Reward rule to list every category won.
- **Contests:** TA_2026 (60 `TA26_` rules), RAAP_2026 (44 `RAAP26_`, ranked per region) and PC_2027 (59 `PC27_`), as `apps/api/src/scripts/contests/*.ts` on the shared `loader.ts` and `catalogue.ts`, loaded with `npm run db:load-contest -- top-achievers|raap|presidents-club`.
- **If you share the production Neon database:** those contests and rules are there, with new AGENT_FACT columns (hierarchy, recruitment, region, previous company) and METRIC_STORE columns (PAMB and PBTB IPR, case counts, takaful TPC parts). A builder without the RANK and ROLLUP kinds will fail to open those rules.

**And D-072 to D-074 (`12f4ce3`, `89cbc43`), on 28 Nov 2026: fixes from a review of the stories.**
- **Contest script (`packages/contest/src/pipeline.ts`):** a new step 6, `all_rule_outputs`, runs every rule the contest uses or reads once, in order, and joins their outputs, the agent-table columns they read and `AGENT_NAME` onto the result, so it has the columns each story's AC5 lists. Names already in the result appear once. A test was added in `packages/contest/test/pipeline.test.ts`. Port this if your branch generates the script.
- **New contest MDRT_2027** ("2027 MDRT Series", `apps/api/src/scripts/contests/mdrt-series-2027.ts`, `npm run db:load-contest -- mdrt-series`): `MDRT27_` rules plus the user's RUL-029 MDRT_FYP (with RUL-032 to RUL-035) and 765's FYC and income rules. 765 is unchanged.
- **Loaders:** eligibility rules in Top Achievers, RAAP and Presidents' Club check `STATUS = 'ACTIVE'`; RAAP's and Top Achievers' qualified VNA rules check `BUSINESSUNITNAME = 'PAMB'`; Presidents' Club adds Rule 4 (with a "Direct Unit Leader" segment), the second Rule 13 (PAMB first-year IPR) and Rule 14 (`METRIC_STORE.PBTB_FIRST_YEAR_IPR`), the last two on cards. `catalogue.ts` now holds `AGENT_STATUS` and `IPR_BASE_METRIC`, so each contest loads on its own.
- **If you share the production Neon database:** those rules have new versions, MDRT_2027 is there, and RUL-034 and RUL-029 have a new version each (a label fix). No schema change.
