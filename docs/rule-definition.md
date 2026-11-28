# Rule definition format (schema_version 1)

This is for the data team. Every published rule version stores its logic in `rule_version.definition` (jsonb). That JSON is the source of truth. `compiled_sql`, `compiled_pyspark` and `readable_text` are generated from it by `packages/rule-engine`.

## Top level

```json
{
  "schema_version": 1,
  "kind": "FLAG | AGGREGATE | CALC | RANK | ROLLUP",
  "source": "PRODUCTION_FACT",
  "condition": { "...group..." },
  "aggregate": { "fn": "SUM", "expr": { "...expression..." }, "filter": { "...group..." } },
  "expression": { "...expression..." },
  "rank": { "...RANK only..." },
  "rollup": { "...ROLLUP only..." }
}
```

Which fields are used depends on `kind`. The others are `null`; `rank` and `rollup` only appear on their own kind.

| kind | Uses | Output |
|---|---|---|
| `FLAG` | `condition` | `'Y'` when the condition is true, otherwise `'N'` |
| `AGGREGATE` | `source` (a FACT table code) and `aggregate` | `fn(expr)` per `AGENT_CODE` over the rows that match `filter` (or all rows when it's null) |
| `CALC` | `expression` | The value of the expression, per agent |
| `RANK` | `rank` | Each agent's place among the ranked agents (D-068) |
| `ROLLUP` | `rollup` | A team total given to the leader (D-068) |

FLAG, CALC, RANK and ROLLUP rules read the one-row-per-agent table: the AGENT catalogue tables plus earlier rules' outputs. AGGREGATE rules read their fact table and are joined back on `AGENT_CODE`.

## Groups and conditions

```json
{ "id": "a1", "type": "group", "mode": "ALL | ANY | NONE", "children": [ ... ] }
{ "id": "b2", "type": "condition", "field": "PRODUCT_TYPE", "operator": "EQ", "value": { ... } }
{ "id": "c3", "type": "compare", "left": { "...expression..." }, "operator": "GTE", "right": { "...expression..." } }
```

- `ALL` is AND, `ANY` is OR, and `NONE` is NOT (a OR b). Groups nest; children are groups, conditions or compares.
- A `compare` (a formula condition, D-061) compares two expressions as numbers, for a test one column can't express: "100% of A + 10% of B is at least 50% of 398,400". Its operator is one of `EQ` `NEQ` `GT` `GTE` `LT` `LTE`. Spark SQL: `left >= right`. Neither side may contain a `case`.
- `field` is a catalogue column name or another rule's `output_column`.
- `id` values only identify nodes inside one rule. Ignore them.

| operator | Field types | value |
|---|---|---|
| `EQ` `NEQ` `GT` `GTE` `LT` `LTE` | NUMBER, DATE, STRING/ENUM (EQ, NEQ) | `literal`, `field` or `relative_date` |
| `IN` `NOT_IN` | ENUM | `literal` with an array |
| `BETWEEN` | NUMBER, DATE | `literal` with `[low, high]`, inclusive |
| `CONTAINS` `STARTS_WITH` `ENDS_WITH` | STRING | `literal` |
| `IS_NULL` `IS_NOT_NULL` | any | none |
| `IN_CONTEST_PERIOD` | DATE | none: `BETWEEN :contest_start_date AND :contest_end_date` |
| `IN_SUBMISSION_PERIOD` | DATE | none: `BETWEEN :submission_start_date AND :submission_end_date` (the contest period when the submission period isn't different) |
| `WITHIN` | DATE | `window`: the last *n* units before a contest date |

Values:

```json
{ "type": "literal", "value": 240000 }
{ "type": "literal", "value": ["Regular", "Single"] }
{ "type": "field", "field": "OTHER_COLUMN" }
{ "type": "relative_date", "amount": 3, "unit": "days|months|years", "dir": "before|after", "anchor": "contest.start_date|contest.end_date|contest.submission_start_date|contest.submission_end_date|segment.as_on_date" }
{ "type": "window", "amount": 12, "unit": "months", "anchor": "contest.start_date" }
```

Dates are `YYYY-MM-DD` strings. Empty values follow SQL's three-valued logic: `NEQ` and `NOT_IN` don't match empty values.

## Expressions

```json
{ "type": "field", "field": "FYP" }
{ "type": "literal", "kind": "NUMBER|TEXT|DATE", "value": 0.06 }
{ "type": "param", "anchor": "contest.start_date" }
{ "type": "call", "fn": "MULTIPLY", "args": [ { ... }, { ... } ] }
{ "type": "call", "fn": "ROUND", "args": [ { ... } ], "dp": 2 }
{ "type": "case", "whens": [ { "when": { "...group..." }, "then": { ... } } ], "else": { ... } }
```

`case` is CASE WHEN ... THEN ... ELSE ... END, and the first match wins.

The functions (`fn`) and their Spark SQL are in `FUNCS` in `packages/rule-engine/src/registry.ts`. The app's Catalogue page lists them too:

- `ADD`, `SUBTRACT`, `MULTIPLY`
- `PERCENT_OF` (D-061): `args` are the percent then the value, so 10% of FYP is `{ "fn": "PERCENT_OF", "args": [10, FYP] }`. Spark SQL: `value * percent / 100`.
- `DIVIDE` (`try_divide`)
- `LEAST`, `GREATEST`, `ROUND`, `COALESCE`
- `MONTHS_BETWEEN`, `DAYS_BETWEEN`
- `CONCAT`, `UPPER`

The aggregates (`aggregate.fn`) are `SUM`, `COUNT`, `AVG`, `MIN` and `MAX`.

## Rankings and team totals (D-068)

**RANK** gives each agent their place, 1 being the top. Ties share a place (`RANK()`), so a "top 3" can have more than three winners.

```json
"rank": {
  "among": { "...group..." },
  "partition": "REGION",
  "order": [
    { "id": "o1", "expr": { "type": "field", "field": "PERSONAL_TPC" }, "dir": "DESC" },
    { "id": "o2", "expr": { "type": "field", "field": "CASE_COUNT" }, "dir": "DESC" }
  ]
}
```

- `among`: who is ranked. Other agents get no place and don't take one. `null` ranks everyone.
- `partition`: an agent-level column or rule output (for example a region). Each value is ranked on its own. `null` for one ranking.
- `order`: one to three keys, the metric then up to two tie-breaks, each `DESC` (highest first) or `ASC`. Empty values come last.

Spark SQL: `CASE WHEN among THEN RANK() OVER (PARTITION BY CASE WHEN among THEN 1 END, partition ORDER BY key1 DESC NULLS LAST, …) END`. PySpark ranks the filtered rows with a `Window` and joins the places back.

**ROLLUP** adds up (or counts) a value over each leader's team and gives the total to the leader.

```json
"rollup": { "fn": "SUM", "by": "UNIT_LEADER_ID", "expr": { "type": "field", "field": "PERSONAL_TPC" }, "filter": { "...group..." } }
```

- `by`: an agent-level text column naming each agent's leader (for example UNIT_LEADER_ID, AM_UPLINE_ID or a recruiter's UPLINE_ID).
- `fn` and `expr`: as for an aggregate, over the agent-level rows. `filter` keeps only some agents (for example validated new agents).
- A leader with no one in their team gets an empty value, not 0. Whether a leader counts towards their own team depends on the data.

Spark SQL: `SELECT by AS AGENT_CODE, fn(expr) FROM … WHERE by IS NOT NULL AND (filter) GROUP BY by`.

## Complete rules (D-066)

Every rule is complete: its SQL runs as it is and gives each agent's answer. There are no placeholders for a contest to fill in. Thresholds are typed into the rule, for example `MDRT_FYP = Y when DERIVED_FYP >= 398400`. Only dates are parameters: the contest and submission dates (`:contest_start_date` and so on, D-004, D-017) and the segment's As On Date (`segment.as_on_date` compiles to `:as_on_date` and `as_on`).

Two versions published before 28 Nov 2026 (Production Rule and Milestone Threshold Rule, both archived) used `$BASE_METRIC`, `$DERIVED_METRIC` and `$MILESTONE_VALUE`. Their stored code still shows `{base_metric}`, `{derived_metric}` and `:milestone_value`. No contest uses them.

## Alongside the definition (rule_version)

| Column | Meaning |
|---|---|
| `output_column` | The column the rule adds. It's fixed once published. |
| `purpose` | ELIGIBILITY, DERIVATION, MILESTONE, REWARD or GENERAL. Decides which contest dropdowns list the rule and the output type it must give. |
| `output_type` | `FLAG`, `NUMBER`, `TEXT` or `DATE` |
| `output_values` | For FLAG: `["Y","N"]`. For a CASE that only returns fixed text: those values. |
| `depends_on` | `[{ "rule_id", "version", "output_column" }]`: the exact rule versions this one reads |
| `definition_hash` | `fnv1a:` hash of the definition, to spot identical logic |
| `compiled_sql` / `compiled_pyspark` | Generated code. Named parameters are `:contest_start_date` and `:contest_end_date` in SQL, and `start` and `end` in PySpark. |

## Example: DERIVED_FYC

```json
{
  "schema_version": 1, "kind": "AGGREGATE", "source": "MDRT_FYC_FACT",
  "condition": null, "expression": null,
  "aggregate": {
    "fn": "SUM",
    "expr": { "id": "x1", "type": "field", "field": "FYC" },
    "filter": { "id": "g1", "type": "group", "mode": "ALL", "children": [
      { "id": "c1", "type": "condition", "field": "BUSINESS_DATE", "operator": "IN_CONTEST_PERIOD", "value": null }
    ] }
  }
}
```

It compiles to:

```sql
SELECT AGENT_CODE, SUM(FYC) AS DERIVED_FYC
FROM gold.contest.mdrt_fyc_fact
WHERE BUSINESS_DATE BETWEEN :contest_start_date AND :contest_end_date
GROUP BY AGENT_CODE;
```
