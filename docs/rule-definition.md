# Rule definition format (schema_version 1)

This is for the data team. Every published rule version stores its logic in `rule_version.definition` (jsonb). That JSON is the source of truth. `compiled_sql`, `compiled_pyspark` and `readable_text` are generated from it by `packages/rule-engine`.

## Top level

```json
{
  "schema_version": 1,
  "kind": "FLAG | AGGREGATE | CALC",
  "source": "PRODUCTION_FACT",
  "condition": { "...group..." },
  "aggregate": { "fn": "SUM", "expr": { "...expression..." }, "filter": { "...group..." } },
  "expression": { "...expression..." }
}
```

Which fields are used depends on `kind`. The others are `null`.

| kind | Uses | Output |
|---|---|---|
| `FLAG` | `condition` | `'Y'` when the condition is true, otherwise `'N'` |
| `AGGREGATE` | `source` (a FACT table code) and `aggregate` | `fn(expr)` per `AGENT_CODE` over the rows that match `filter` (or all rows when it's null) |
| `CALC` | `expression` | The value of the expression, per agent |

FLAG and CALC rules read the one-row-per-agent table: the AGENT catalogue tables plus earlier rules' outputs. AGGREGATE rules read their fact table and are joined back on `AGENT_CODE`.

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

## Template placeholders (D-029, D-034, D-047)

A rule can leave values for the contest to fill in. These are written as field references with a `$` name. They're only offered to rules of the matching purpose (`rule_version.purpose`).

| Field | Purpose | Spark SQL | PySpark | Filled in by |
|---|---|---|---|---|
| `$BASE_METRIC` | DERIVATION | `{base_metric}` | `F.col(base_metric)` | The metric card's Base Metric (`PARENT.ATTRIBUTE`) |
| `$DERIVED_METRIC` | MILESTONE | `{derived_metric}` | `derived_metric` | The route's derived metrics, added together |
| `$MILESTONE_VALUE` | MILESTONE | `:milestone_value` | `F.lit(milestone_value)` | The route's Milestone Value |

`{name}` is a column the pipeline substitutes, and `:name` is a bound value. The anchor `segment.as_on_date` compiles to `:as_on_date` and `as_on`, taken from the segment that uses the rule.

Example. Milestone Threshold Rule is `MILESTONE_REACHED = Y when {derived_metric} >= :milestone_value`. A route "MDRT FYP Route" runs it with `derived_metric = DERIVED_FYP` and `milestone_value = 398400`.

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
