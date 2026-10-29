# Architecture

## Pieces

```
apps/web (React, Vite :5173) ──/api──▶ apps/api (Fastify :3001) ──▶ PostgreSQL 16 (Docker :5433)
        │                                      │
        └────────── packages/rule-engine ◀─────┘
                     types · validation · Spark SQL / PySpark compilers · plain-English text
```

- **rule-engine** is pure TypeScript with no I/O. The web app uses it to preview while a rule is edited. The API uses it to validate and compile on publish. Both always give the same answer.
- **API** owns the database. It applies migrations on start (`apps/api/migrations/*.sql`, tracked in `schema_migrations`).
- **Web** has four areas: Contests, Rule library, Rule editor (as a page or a popup), and Catalogue.

## Data model

| Table | Holds |
|---|---|
| `catalogue_table` | Source tables. `role` is `AGENT` (one row per agent, joined into the agent table) or `FACT` (many rows per agent, read by aggregates). `physical_name` is the Databricks table. |
| `catalogue_field` | Columns: `name`, `label`, `data_type` (STRING / NUMBER / DATE / ENUM), and `allowed_values` for ENUM. |
| `rule` | A library rule: `rule_no` (RUL-001), name, `output_column` (unique), kind, description, `draft` (unpublished definition), `latest_version`, `archived_at`. |
| `rule_version` | One row per publish, never changed. It holds `definition` (the source of truth), `depends_on` (the exact versions read), `output_type`, `output_values`, `readable_text`, `compiled_sql`, `compiled_pyspark` and `definition_hash`. |
| `contest` | Code, name, period, status (DRAFT / ACTIVE / CLOSED), and `config` jsonb for the form fields still to come. |
| `contest_rule` | The rules a contest uses: `rule_id` plus the pinned `rule_version_id`. `usage` names the form field that picked it (`GENERAL` for now). |

## Rule lifecycle

1. **Create.** The rule gets a `draft`. The output column can still change.
2. **Save draft** as often as needed. Drafts may be incomplete.
3. **Publish.** The rule engine validates the draft against the catalogue and the latest published rules. If it's complete, the API stores `rule_version` N+1 with the compiled outputs and pinned `depends_on`, then clears the draft. From then on the output column is fixed. Publishing an unchanged draft just drops the draft.
4. **Discard changes.** The draft is dropped and the rule goes back to its latest version.
5. **Archive.** Nothing new can pick it, but pinned versions keep running. **Delete** only works when nothing uses the rule.

## Contest pipeline

`GET /api/contests/:id/pipeline` works like this:

- It collects the contest's pinned versions plus everything they depend on.
- It works out stages and returns the steps, one PySpark job and any warnings, for example a version mismatch or an archived rule.
- The job:
  1. starts from the `AGENT` tables joined on `AGENT_CODE`;
  2. runs each rule's stored `compiled_pyspark` in stage order;
  3. selects `AGENT_CODE` plus every output.

Contest dates go in as `contest_start_date` and `contest_end_date`.

## API

| Method | Path | Does |
|---|---|---|
| GET | `/api/health` | Database check |
| GET | `/api/engine-context` | Catalogue plus the latest published rules: what the builder needs |
| GET | `/api/catalogue` | Tables with fields |
| POST / PUT / DELETE | `/api/catalogue/tables[/:id]` | Manage tables. Code and role are locked while a rule uses the table. |
| POST | `/api/catalogue/tables/:id/fields` | Add a column |
| PUT / DELETE | `/api/catalogue/fields/:id` | Edit or delete a column. Name and type are locked while a rule uses it. |
| GET | `/api/rules` | Library list with stage, status and usage counts |
| GET | `/api/rules/:id` | Rule, versions and usage |
| POST | `/api/rules` | Create, with a draft |
| PUT | `/api/rules/:id` | Save the draft and header |
| DELETE | `/api/rules/:id/draft` | Discard unpublished changes |
| POST | `/api/rules/:id/publish` | Validate, compile and store the next version. `422` with `issues` if incomplete. |
| POST | `/api/rules/:id/archive` | `{ "archived": true \| false }` |
| DELETE | `/api/rules/:id` | Delete when unused, otherwise `409` |
| GET / POST | `/api/contests` | List or create |
| GET / PUT / DELETE | `/api/contests/:id` | Read, save (including `rules`) or delete |
| GET | `/api/contests/:id/pipeline` | Stages, PySpark and warnings |

Errors come back as `{ "error": "message" }`, plus `issues` for an incomplete publish.

## Front end notes

- `RuleEditor` edits the definition in place and re-renders on each change, as in the prototype. Each render rebuilds a `Scope`, the fields this rule may use:
  - an aggregate gets its fact table's columns;
  - other rules get the agent-table columns plus other published rules' outputs, except their own output and anything built from it.
- `RuleField` (in `components/`) is the form-field control for "this field is a rule". It can choose from the library, create or edit a rule in a popup, and move to the newest version. Contest form fields that need a rule should use it.
