# Architecture

A fuller guide for developers, with diagrams, is in [architecture.docx](architecture.docx). Its seven diagrams are draw.io files in [diagrams/architecture/](diagrams/architecture/): edit the `.drawio` file, then export it again to `.drawio.png` (with the diagram embedded) so the Word document can use it.

## Pieces

```
apps/web (React, Vite :5173) ──/api──▶ apps/api (Fastify :3001) ──▶ PostgreSQL 16 (Homebrew :5433)
        │                                      │
        ├────────── packages/rule-engine ◀─────┤   rule format · validation · Spark SQL / PySpark · text
        └────────── packages/contest ◀─────────┘   contest config shape · step validation · route labels · CSV parsing
```

- **rule-engine** is pure TypeScript with no I/O. The web app uses it to preview while a rule is edited. The API uses it to validate and compile on publish. Both always give the same answer.
- **API** owns the database. It applies migrations on start (`apps/api/migrations/*.sql`, tracked in `schema_migrations`).
- **contest** defines `contest.config` and checks each wizard step. The wizard runs the checks on Next, and the API runs them again on submit.
- **Web:**
  - Contest Setup (list and the six-step wizard);
  - Rule Library and the rule editor (as a page or a popup);
  - Catalogue and Lists of values.
  It uses the PRUForce shell.

## Data model

The ER diagram and notes are in [data-model.md](data-model.md).

The same code runs in every market, each with its own deployment and database (D-085). `MARKET` names a settings file in `markets/`, which lists the market's businesses. `apps/api/src/market.ts` reads it, and the web app gets it from `GET /api/market` (without the schemas). With one business, the switch and the "Who is this contest for?" question don't appear. See `docs/diagrams/architecture/11-one-codebase-many-markets.drawio`.

Each business has its own PostgreSQL schema with every table below (D-076, D-078). Malaysia's are `pamb` and `pbtb`. One more schema, `shared`, holds only `contest_register`, which keeps bulletin numbers unique across the businesses. `apps/api/src/db.ts` opens one connection pool per business that only looks in its own schema, so queries name no schema.

| Table | Holds |
|---|---|
| `catalogue_table` | Source tables. `role` is `AGENT` (one row per agent, joined into the agent table) or `FACT` (many rows per agent, read by aggregates). `physical_name` is the Databricks table. |
| `catalogue_field` | Columns: `name`, `label`, `data_type` (STRING / NUMBER / DATE / ENUM), and `allowed_values` for ENUM. |
| `rule` | A library rule: `rule_no` (RUL-001), name, `output_column` (unique), kind, description, `draft` (unpublished definition), `latest_version`, `archived_at`. |
| `rule_version` | One row per publish, never changed. It holds `definition` (the source of truth), `depends_on` (the exact versions read), `output_type`, `output_values`, `readable_text`, `compiled_sql`, `compiled_pyspark` and `definition_hash`. |
| `contest` | Overview columns: bulletin_number (unique), name, dates, visible_until, and the submission period. Also status (DRAFT, PENDING_APPROVAL or APPROVED; list tabs are worked out from the dates) and approval timestamps and comment. The other steps live in `config` (jsonb; shape in `packages/contest`). |
| `contest_rule` | Every pinned rule version, keyed by `usage`, for example `segment:<id>`, `metric:<id>`, `gate:<id>`, `route:<id>` or `reward:<id>`. Kept in step with `config` on save. |
| `lov` | Lists of values: `list_code`, `code` (stored by contests), `label`, `sort_order`, `active`, and `attrs` (BASE_METRIC parent and attribute; reward option help). |
| `contest_file` | Uploaded logo, brochure and participant CSVs (bytes, plus parsed `agent_ids`). |

## Rule lifecycle

1. **Create.** The rule gets a `draft`. The output column can still change.
2. **Save draft** as often as needed. Drafts may be incomplete.
3. **Publish.** The rule engine validates the draft against the catalogue and the latest published rules. If it's complete, the API stores `rule_version` N+1 with the compiled outputs and pinned `depends_on`, then clears the draft. From then on the output column is fixed. Publishing an unchanged draft just drops the draft. Every rule that reads it then gets a new version reading the new one, all the way down the chain. Draft contests move to the new versions, and each version stores its combined SQL and PySpark (D-060).
4. **Discard changes.** The draft is dropped and the rule goes back to its latest version.
5. **Archive.** Nothing new can pick it, but pinned versions keep running. **Delete** only works when nothing uses the rule.

## Contest pipeline export

`GET /api/contests/:id/export` (D-046) returns one JSON document. It holds the contest and its effective submission period, then segments (with agent IDs), metrics (with base metric parent and attribute, and derived column), gates, reward definitions (routes with labels and derived columns) and the contest's reward. It also includes total rewards and content, plus `rules`: every pinned rule version and those it reads, with definition, compiled code and stage. Every rule is complete (D-066); only an agent rule takes a value per use, the segment's As On Date.

`GET /api/contests/:id/export.py` (D-058) returns the same contest as one PySpark script for a Databricks notebook, built by `contestPy` (`packages/contest/src/pipeline.ts`) from the export document and the catalogue. It works out segment membership, derived metrics, common qualifications, milestones and rewards per agent. Each rule version the contest uses is a Python function, with everything it reads built in and its per-use settings as arguments. The Pipeline export popup shows the script first, the JSON second, and a Download .py link. The older `pipelinePy` helper in the rule engine is no longer used by the app.

## API

Every path below except `/api/health` and `/api/market` has the business as a variable after its first word: `/api/contests/pamb`, `/api/rules/pbtb/<id>` and so on (D-088). The table leaves that part out. `business.ts` checks it before any route runs and sets `request.business` and that business's database. A missing or unknown business is a 404, never a default.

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
| POST | `/api/rule-versions/closure` | `{ "deps": [{ "rule_id", "version" }] }` → those versions and every version they read (definition, SQL, PySpark), for a rule that runs on its own (D-057) |
| POST | `/api/rules` | Create, with a draft |
| PUT | `/api/rules/:id` | Save the draft and header |
| DELETE | `/api/rules/:id/draft` | Discard unpublished changes |
| POST | `/api/rules/:id/publish` | Validate, compile and store the next version. `422` with `issues` if incomplete. |
| POST | `/api/rules/:id/archive` | `{ "archived": true \| false }` |
| DELETE | `/api/rules/:id` | Delete when unused, otherwise `409` |
| GET / POST | `/api/contests` | List (with `tab`) or create a draft |
| GET / PUT | `/api/contests/:id` | Read (with pinned rule details), or save a draft |
| DELETE | `/api/contests/:id` | Delete, unless approved |
| POST | `/api/contests/:id/submit` | Check every step, then Pending Approval. `422` with `issues: [{step, path, msg}]` if there are problems. |
| POST | `/api/contests/:id/approve` and `/reject` | Approve, or reject back to Draft (`{ "comment" }` is required) |
| GET | `/api/contests/:id/export` | The pipeline document |
| GET | `/api/contests/:id/export.py` | The contest as one PySpark script (D-058) |
| GET / POST | `/api/lovs` | All lists, or add a value (BASE_METRIC codes come from parent.attribute) |
| PUT / DELETE | `/api/lovs/:id` | Change the label, order, active flag or help; delete only if unused |
| POST | `/api/files` | Upload `{kind, name, type, data(base64)}`. Participant CSVs are parsed and checked. |
| GET | `/api/files/:id` | Download |

Errors come back as `{ "error": "message" }`, plus `issues` for an incomplete publish.

## Front end notes

- `RuleEditor` edits the definition in place and re-renders on each change, as in the prototype. Each render rebuilds a `Scope`, the fields this rule may use:
  - an aggregate gets its fact table's columns;
  - other rules get the agent-table columns plus other published rules' outputs, except their own output and anything built from it.
- `RuleSelect` (`wizard/parts.tsx`) is the dropdown for "this field is a rule". It lists published rules of one purpose. "+ Add Rule" and "Edit rule" open the rule editor in a popup, "vN available · Use it" moves to the newest version, and the field stores a pinned version.
- The wizard edits its document in place, like the rule editor. Field errors are keyed by path (for example `segments.<id>.name`) and appear once a step has been checked.
