# Database guide

How the Contest Configurator stores its data in PostgreSQL, for developers working on the app or reading its data. Last checked against the database on 4 Nov 2026.

**Where things are defined**

| What | Where |
|---|---|
| Tables, columns, keys | `apps/api/migrations/*.sql` (run in name order when the API starts) |
| The shape of `contest.config` | `packages/contest/src/index.ts` (`ContestConfig` and the types above it) |
| The shape of a rule definition (`rule.draft`, `rule_version.definition`) | [rule-definition.md](rule-definition.md) |
| The checks the app makes on top of the database | `apps/api/src/routes/*.ts` and `apps/api/src/library.ts` |
| Why things are the way they are | [decisions.md](decisions.md) (D-xxx numbers below) |

**Which database**

- **Normally:** the Neon project `rapid-dream-98511756`, branch `production`, running PostgreSQL 18 (D-052). `.env` holds two connection strings. `DATABASE_URL` is the pooled one, used for the app's queries. `DATABASE_URL_UNPOOLED` is the direct one, used for migrations (D-054).
- **Offline:** local PostgreSQL 16 from Homebrew on port 5433 (`npm run db:up`, D-050). To use it, point `DATABASE_URL` at it and leave `DATABASE_URL_UNPOOLED` unset.
- `npm run db:reset` wipes whichever database `.env` points at and loads the example data.

---

## 1. The big picture

There are four areas:

1. **Catalogue:** the Databricks tables and columns that rules can read.
2. **Rule library:** rules, each with a working draft and numbered published versions that never change.
3. **Contests:** one row per contest. Each pins the exact rule versions it uses.
4. **Support tables:** dropdown values, uploaded files and the migration log.

```mermaid
erDiagram
    catalogue_table ||--o{ catalogue_field : "table_id"
    rule ||--o{ rule_version : "rule_id"
    rule_version }o..o{ rule_version : "depends_on (jsonb)"
    rule_version }o..o{ catalogue_field : "definition names columns"
    rule_version }o..o{ catalogue_table : "definition names fact tables"
    contest ||--o{ contest_rule : "contest_id"
    rule ||--o{ contest_rule : "rule_id"
    rule_version ||--o{ contest_rule : "rule_version_id"
    contest }o..o{ lov : "config stores codes"
    contest }o..o{ contest_file : "config stores file ids"

    catalogue_table {
        uuid id PK
        text code UK "A-Z, 0-9, _"
        text label
        text physical_name "Databricks table name"
        text grain
        text role "AGENT or FACT"
        text description
        int sort_order
        timestamptz created_at
        timestamptz updated_at
    }
    catalogue_field {
        uuid id PK
        uuid table_id FK "cascade delete"
        text name "unique per table"
        text label
        text data_type "STRING NUMBER DATE ENUM"
        jsonb allowed_values "ENUM only"
        text description
        int sort_order
        timestamptz created_at
        timestamptz updated_at
    }
    rule {
        uuid id PK
        serial rule_no UK "shown as #1, #2"
        text name UK "case-insensitive"
        text output_column UK
        text kind "FLAG AGGREGATE CALC"
        text purpose "ELIGIBILITY DERIVATION MILESTONE REWARD GENERAL"
        text description
        jsonb draft "null when up to date"
        timestamptz draft_updated_at
        int latest_version "null until first publish"
        timestamptz archived_at
        timestamptz created_at
        timestamptz updated_at
    }
    rule_version {
        uuid id PK
        uuid rule_id FK "cascade delete"
        int version "unique per rule"
        text name
        text output_column
        text kind
        text purpose
        text description
        text output_type
        jsonb output_values
        jsonb definition "source of truth"
        jsonb depends_on "versions it reads"
        text readable_text
        text compiled_sql
        text compiled_pyspark
        text definition_hash
        text note
        timestamptz published_at
    }
    contest {
        uuid id PK
        text bulletin_number UK "case-insensitive, when not blank"
        text name
        date start_date
        date end_date
        date visible_until
        boolean submission_different
        date submission_start_date
        date submission_end_date
        text status "DRAFT PENDING_APPROVAL APPROVED"
        jsonb config "wizard steps 2 to 6"
        timestamptz submitted_at
        timestamptz approved_at
        text rejection_comment
        timestamptz created_at
        timestamptz updated_at
    }
    contest_rule {
        uuid contest_id PK, FK "cascade delete"
        text usage PK "segment:id, metric:id ..."
        uuid rule_id FK
        uuid rule_version_id FK
    }
    lov {
        uuid id PK
        text list_code "unique with code"
        text code
        text label
        int sort_order
        boolean active
        jsonb attrs
        timestamptz created_at
        timestamptz updated_at
    }
    contest_file {
        uuid id PK
        text kind "LOGO BROCHURE PARTICIPANTS"
        text name
        text mime
        int size
        bytea data
        jsonb agent_ids "PARTICIPANTS only"
        timestamptz created_at
    }
    schema_migrations {
        text name PK
        timestamptz applied_at
    }
```

**How to read it:**
- **Solid lines** are foreign keys that Postgres enforces.
- **Dashed lines** are links stored inside a JSON column or by name. Postgres can't check these, so the app does (see section 5).
- `||--o{` means one to many.

The same diagram, coloured by area and with the inside of `contest.config` drawn out, is in draw.io format. The PNG has the diagram embedded, so open it in draw.io (desktop, or app.diagrams.net) to edit it.

![Contest Configurator data model](diagrams/data-model.drawio.png)

---

## 2. Tables

All IDs are `uuid` made by `gen_random_uuid()`. `created_at` and `updated_at` are set by the app (there are no triggers), so update `updated_at` in your own `UPDATE`s.

### catalogue_table

The Databricks tables the rule builder offers (D-007). Managed on the Catalogue page.

| Column | Type | Notes |
|---|---|---|
| `code` | text, unique | What rules call the table, for example `PRODUCTION_FACT`. Capital letters, numbers and `_`, starting with a letter. |
| `label` | text | Shown in the builder ("Production"). |
| `physical_name` | text | The real Databricks table name. |
| `grain` | text | Plain-English note on what one row is. |
| `role` | text | `AGENT`: one row per agent, joined into the agent's columns. `FACT`: many rows per agent, read by aggregate rules. |
| `description`, `sort_order` | | Display only. |

**Checks:** `code` and `role` can't change, and the table can't be deleted, once any rule reads it.

### catalogue_field

The columns of each catalogue table.

| Column | Type | Notes |
|---|---|---|
| `table_id` | uuid → `catalogue_table` | Deleting the table deletes its columns. |
| `name` | text | Unique within the table, and same pattern as `code`. Rules refer to a column by this name. |
| `data_type` | text | `STRING`, `NUMBER`, `DATE` or `ENUM`. It decides which operators the builder offers. |
| `allowed_values` | jsonb | `ENUM` only: `[{"value": "Y", "label": "Yes"}]`. |

**Checks:** `name` and `data_type` can't change, and the column can't be deleted, once any rule uses it. A rule's output column can't take the same name as a catalogue column.

### rule

One row per rule in the library. It holds the current name and settings, plus any unpublished draft (D-008).

| Column | Type | Notes |
|---|---|---|
| `rule_no` | serial, unique | The friendly number shown as #1, #2 and so on. |
| `name` | text | Unique, ignoring case. |
| `output_column` | text, unique | The column this rule produces, for example `DERIVED_FYP`. It is fixed after the first publish (D-011). |
| `kind` | text | `FLAG` (Yes / No), `AGGREGATE` (SUM, COUNT and so on per agent) or `CALC` (a formula). It follows the draft, or the latest version when there's no draft. |
| `purpose` | text | Which contest dropdown lists the rule (D-032, D-048). |
| `draft` | jsonb, nullable | The definition being edited. `null` means the rule matches its latest version. |
| `latest_version` | int, nullable | `null` until the first publish. Join on this to get the current version. |
| `archived_at` | timestamptz, nullable | Archived rules can't be picked or published, but contests keep what they pinned (D-013). |

### rule_version

One row per publish. **Rows are never updated** (D-008). `name`, `output_column`, `kind`, `purpose` and `description` are copies taken at publish time, so a version stays readable even if the rule is renamed later.

| Column | Type | Notes |
|---|---|---|
| `rule_id`, `version` | unique together | Versions count 1, 2, 3 for each rule. |
| `definition` | jsonb | **The source of truth** (D-002). The format is in [rule-definition.md](rule-definition.md). |
| `depends_on` | jsonb | The exact versions of other rules this one reads: `[{"rule_id", "version", "output_column"}]` (D-012). |
| `output_type`, `output_values` | text, jsonb | What the rule produces, for example `ENUM` with `[{"value": "Y"}, {"value": "N"}]`. |
| `readable_text`, `compiled_sql`, `compiled_pyspark` | text | Generated from `definition` by `@cc/rule-engine`, and stored so people and the pipeline can read them. Never edit these by hand. |
| `definition_hash` | text | Used to skip publishing when nothing has changed. |
| `note` | text | The publisher's change note. |

**Stage** (run order, D-005) isn't stored. It's worked out from `depends_on` whenever it's needed: a rule that reads only source tables is stage 1, and a rule that reads stage-n outputs is stage n + 1.

### contest

One row per contest. The **Overview** step is stored in columns, and steps 2 to 6 are stored in `config` (section 3, D-045).

| Column | Type | Notes |
|---|---|---|
| `bulletin_number` | text | The contest's business key, which the pipeline uses to find it (D-020). It is unique ignoring case, but only once filled in: drafts may leave it blank. |
| `name`, `start_date`, `end_date`, `visible_until` | | `visible_until` must be on or after `end_date` (D-016). |
| `submission_different`, `submission_start_date`, `submission_end_date` | | A separate date window for rules, which must sit inside the contest period (D-017). When `submission_different` isn't true, the export uses the contest dates instead. |
| `status` | text | `DRAFT`, `PENDING_APPROVAL` or `APPROVED` (section 4). |
| `config` | jsonb | Segments, metrics, gates, reward definitions, total rewards and content. |
| `submitted_at`, `approved_at`, `rejection_comment` | | The approval trail. |

**Not stored:** Scheduled, Ongoing and Ended. They come from today's date (in `APP_TIMEZONE`) compared with `start_date` and `end_date` (`tabFor()` in `packages/contest`).

**Checks** (in the app, because drafts can be half-filled): dates, required fields and every rule reference are checked when the contest is submitted, not when it's saved (D-019).

### contest_rule

A copy of every rule pick inside `contest.config`, one row per place it's used. It lets the rule library answer "which contests use this rule, at which version?" with a join, and stops a rule in use from being deleted.

| Column | Type | Notes |
|---|---|---|
| `contest_id` | uuid → `contest` | Deleting the contest deletes its rows. |
| `usage` | text | Where in the config: `segment:<id>`, `metric:<id>`, `gate:<id>`, `route:<id>` or `reward:<id>`. The id is the 8-character id of that item inside `config`. |
| `rule_id` | uuid → `rule` | No cascade, so the database itself refuses to delete a rule a contest uses. |
| `rule_version_id` | uuid → `rule_version` | The pinned version. |

**Primary key:** (`contest_id`, `usage`). **Index:** `rule_id`.

**How it's kept in step:** every contest save deletes the contest's rows and re-inserts them from `ruleRefs(config)`, inside the same transaction. Never write to it directly.

### lov

Lists of values for the wizard's dropdowns (D-026). Managed on the Lists of values page. Contests store the `code`, never the label.

| Column | Type | Notes |
|---|---|---|
| `list_code`, `code` | unique together | `list_code` names the list. `code` is what contests store. |
| `label` | text | What people see. |
| `active` | boolean | Inactive values stay valid in old contests but aren't offered for new ones. |
| `attrs` | jsonb | Extras per list (below). |

| `list_code` | Values in the example data | `attrs` |
|---|---|---|
| `AGENT_LEVEL` | 6 (UM1, UM2, AM, SAM, Agent, GM) | none. `ALL` isn't a row: it's stored on the segment directly (D-027). |
| `BASE_METRIC` | 5 (FYP, FYC, two TPCs, Total Income) | `{"parent": "PRODUCTION_FACT", "attribute": "FYP"}`. The code is `PARENT.ATTRIBUTE` (D-028). |
| `REWARD_TYPE` | 1 | none |
| `REWARD_RESOLUTION`, `REWARD_CAP_INSTANCE`, `RECURRENCE`, `TOTAL_REWARDS` | 6, 6, 6, 3 | `{"help": "..."}`, the one-line help shown in the wizard (D-040). |

**Checks:** a value that any contest uses can't be deleted, only made inactive.

### contest_file

Uploaded files (D-044, D-025). Files are uploaded before the contest is saved, so there's no `contest_id`. `contest.config` refers to them by `id`.

| Column | Type | Notes |
|---|---|---|
| `kind` | text | `LOGO` (JPG or PNG, up to 5 MB), `BROCHURE` (PDF, JPG or PNG, up to 10 MB) or `PARTICIPANTS` (CSV, up to 10 MB). |
| `name`, `mime`, `size` | | The original file name, type and size in bytes. |
| `data` | bytea | The file itself. Reads go through `GET /api/files/:id`, so it can move to object storage later. |
| `agent_ids` | jsonb | `PARTICIPANTS` only: the parsed agent IDs, with blanks and duplicates removed, for example `["A100", "A101"]`. |

### schema_migrations

Which files in `apps/api/migrations` have run (`name`, `applied_at`). The API applies the missing ones in name order when it starts.

---

## 3. Inside contest.config

`config` is one JSON document per contest. It's always read and saved whole. Its TypeScript types are in `packages/contest/src/index.ts`, and `normaliseConfig()` fills in any missing parts when a contest is loaded or saved.

```mermaid
erDiagram
    config ||--o{ segment : segments
    config ||--o{ metric : metrics
    config ||--o{ gate : gates
    config ||--o{ reward_definition : reward_definitions
    config ||--|| content : content
    reward_definition ||--o{ milestone : milestones
    milestone ||--o{ route : routes
    milestone ||--o{ reward : rewards
    metric }o..o{ segment : "segment_ids"
    gate }o..o{ segment : "segment_ids"
    route }o..o{ segment : "segment_ids"
    route }o..o{ metric : "derived_names (by name)"

    config {
        string total_rewards "TOTAL_REWARDS code"
    }
    segment {
        string id "8 characters"
        string name "unique in the contest"
        array levels "AGENT_LEVEL codes, or ALL"
        date as_on_date
        RuleRef agent_rule "ELIGIBILITY"
        FileRef participants "PARTICIPANTS file"
    }
    metric {
        string id
        string base_metric "BASE_METRIC code"
        string derived_name
        RuleRef rule "DERIVATION"
        array segment_ids
    }
    gate {
        string id
        string criteria_name
        RuleRef rule "MILESTONE"
        array segment_ids
    }
    milestone {
        string id
        int priority
        string name "MDRT, COT, TOT"
    }
    route {
        string id
        array segment_ids
        array derived_names
        number value "milestone value"
        RuleRef rule "MILESTONE"
    }
    reward {
        string id
        string type "REWARD_TYPE code"
        string object_value
        string resolution "REWARD_RESOLUTION code"
        int cap_value
        string cap_instance "REWARD_CAP_INSTANCE code"
        string recurrence "RECURRENCE code"
        RuleRef rule "REWARD"
    }
    content {
        FileRef logo
        FileRef brochure
        string notes
    }
```

**How the links inside config work:**
- **Item ids** are 8-character random strings made by `newId()` in the browser, for example `kzrhjdt8`. They're unique within the contest, not globally.
- **A RuleRef** is `{"rule_id", "rule_version_id"}`, which pins one published version. Each one is mirrored in `contest_rule`.
- **A FileRef** is `{"id", "name", "count"}`. `id` is a `contest_file.id`, and `count` is the number of agent IDs (participants only).
- **`segment_ids`** point at `segments[].id` in the same contest.
- **`derived_names`** on a route point at metrics **by `derived_name`**, not by id. That's because several metric cards can share one derived name for different segments (D-031).
- **The derived column name** comes from the derived name: `derivedColumn("Derived FYP")` gives `DERIVED_FYP`.

**Example**, cut down from the MDRT 2026 contest in the example data (one item of each list):

```json
{
  "segments": [{
    "id": "kzrhjdt8", "name": "Non-Rookie Agent", "levels": ["ALL"], "as_on_date": "2026-12-31",
    "agent_rule": { "rule_id": "858fd876-…", "rule_version_id": "9e56e566-…" },
    "participants": null
  }],
  "metrics": [{
    "id": "r0opom3r", "base_metric": "PRODUCTION_FACT.FYP", "derived_name": "Derived FYP",
    "rule": { "rule_id": "20a23a43-…", "rule_version_id": "134842bb-…" },
    "segment_ids": ["7af2w12g", "kzrhjdt8"]
  }],
  "gates": [{
    "id": "cd6wyurg", "criteria_name": "Minimum TPC", "segment_ids": ["7af2w12g", "kzrhjdt8"],
    "rule": { "rule_id": "02c79336-…", "rule_version_id": "98679a6d-…" }
  }],
  "reward_definitions": [{
    "id": "c9aytz24",
    "milestones": [{
      "id": "ane3h1b4", "priority": 1, "name": "TOT",
      "routes": [{
        "id": "qf0pnvp6", "segment_ids": ["7af2w12g", "kzrhjdt8"], "derived_names": ["Derived FYP"], "value": 2390400,
        "rule": { "rule_id": "48645edf-…", "rule_version_id": "90bf65e8-…" }
      }],
      "rewards": [{
        "id": "y281oo4o", "type": "DIGITAL_RECOGNITION", "object_value": "TOT Status Level",
        "resolution": "HIGHEST_TIER_WINS", "cap_value": 1, "cap_instance": "PER_PARTICIPANT", "recurrence": "ONCE",
        "rule": { "rule_id": "cf963f44-…", "rule_version_id": "9992776e-…" }
      }]
    }]
  }],
  "total_rewards": "HIGHEST",
  "content": { "logo": null, "brochure": null, "notes": "Example contest built from Contest Column.xlsx." }
}
```

**Why one JSON column:** the later steps nest four levels deep (reward definition → milestone → route or reward → lists of segments and metrics). They change as the screens are refined, and they're always read and written as a whole. Keeping them in `config` means a screen change needs no migration. `packages/contest` validates the document, and `contest_rule` keeps the rule links queryable (D-045).

---

## 4. Lifecycles

### Rules

```mermaid
stateDiagram-v2
    [*] --> Draft: create (rule row, draft set, latest_version null)
    Draft --> Published: publish (adds rule_version 1, draft cleared)
    Published --> Editing: save changes (draft set again)
    Editing --> Published: publish (adds the next rule_version)
    Editing --> Published: discard draft
    Published --> Archived: archive (archived_at set)
    Archived --> Published: unarchive
    Draft --> [*]: delete
    Published --> [*]: delete, only if nothing uses it
```

- **Publishing** checks and compiles the draft with `@cc/rule-engine`, then inserts a `rule_version` and sets `rule.latest_version` (`publishRule()` in `apps/api/src/library.ts`). If the definition, name, description and purpose match the latest version, no version is added.
- **A draft may only read published rules**, and publishing records their exact versions in `depends_on` (D-012).
- **Deleting a rule** is blocked if any contest pins it (`contest_rule`) or any published version of another rule reads it (`depends_on`). Archive it instead (D-013). When a delete is allowed, its versions go with it (`ON DELETE CASCADE`).

### Contests

```mermaid
stateDiagram-v2
    [*] --> DRAFT: create
    DRAFT --> DRAFT: save (any time, partial is fine)
    DRAFT --> PENDING_APPROVAL: submit (every step checked, submitted_at set)
    PENDING_APPROVAL --> APPROVED: approve (approved_at set)
    PENDING_APPROVAL --> DRAFT: reject (rejection_comment set)
    APPROVED --> APPROVED: locked. Scheduled, Ongoing or Ended come from the dates
    DRAFT --> [*]: delete
    PENDING_APPROVAL --> [*]: delete
```

- **Only drafts can be changed.** Approved contests can't be changed or deleted (D-018). Whether they can be reopened is open question 4.
- **One person can do every step for now**, including approving their own contest, because there's no sign-in yet (open question 3).

---

## 5. Rules the app enforces (not the database)

Postgres enforces the primary keys, foreign keys, unique indexes and `CHECK`s shown above. Everything below is checked in the API instead, so **go through the API**, or copy these checks, if you ever write to the database another way.

| Rule | Where it's checked |
|---|---|
| Published versions never change | No route updates `rule_version`. |
| `output_column` is fixed after the first publish, and never clashes with another rule or a catalogue column | `PUT /api/rules/:id`, `checkHeader()` in `routes/rules.ts` |
| Rule definitions are valid, and their purpose matches their output (Eligibility, Milestone and Reward give Yes / No; Derivation gives a number) | `publishRule()` via `@cc/rule-engine` (D-048) |
| Catalogue columns and tables that rules use can't be renamed, retyped or deleted | `routes/catalogue.ts`, by searching rule definitions and drafts for `"field": "NAME"` and `"source": "CODE"` |
| A rule in use can't be deleted | `DELETE /api/rules/:id` (and the `contest_rule.rule_id` foreign key) |
| `contest_rule` matches `config` | Rewritten on every contest save in `save()`, `routes/contests.ts` |
| A pinned rule version must exist and belong to the rule | `save()`, `routes/contests.ts` |
| Bulletin numbers are unique (with a friendlier message than the index gives) | `save()`, `routes/contests.ts` |
| Every step is complete, dates are in order, segment names are unique, lov codes exist, and rules have the right purpose | `validateAll()` in `packages/contest`, on submit (and in the wizard on Next) |
| Only drafts can be edited. Only pending contests can be approved or rejected. Approved contests can't be deleted | `routes/contests.ts` |
| A lov value in use can't be deleted | `DELETE /api/lovs/:id`, by searching `contest.config` for `"CODE"` |
| Uploads are the right type and size, and participant CSVs parse | `POST /api/files` and `parseParticipants()` |

---

## 6. Useful queries

**The current version of every rule that isn't archived:**

```sql
SELECT r.rule_no, r.name, r.purpose, v.version, v.output_column, v.published_at
FROM rule r
JOIN rule_version v ON v.rule_id = r.id AND v.version = r.latest_version
WHERE r.archived_at IS NULL
ORDER BY r.rule_no;
```

**Rules with unpublished changes:**

```sql
SELECT rule_no, name, latest_version, draft_updated_at FROM rule WHERE draft IS NOT NULL;
```

**Where a rule is used, and at which version:**

```sql
SELECT c.bulletin_number, c.name, cr.usage, v.version
FROM contest_rule cr
JOIN contest c ON c.id = cr.contest_id
JOIN rule_version v ON v.id = cr.rule_version_id
JOIN rule r ON r.id = cr.rule_id
WHERE r.output_column = 'MILESTONE_REACHED';
```

**Published versions that read a rule** (the `@>` operator checks whether one JSON array contains another):

```sql
SELECT r.name, v.version
FROM rule_version v JOIN rule r ON r.id = v.rule_id
WHERE v.depends_on @> jsonb_build_array(jsonb_build_object('rule_id', (SELECT id FROM rule WHERE output_column = 'NON_ROOKIE')));
```

**A contest's segments, with participant counts:**

```sql
SELECT s->>'name' AS segment, s->'levels' AS levels, s->>'as_on_date' AS as_on_date,
       jsonb_array_length(f.agent_ids) AS participants
FROM contest c
CROSS JOIN jsonb_array_elements(c.config->'segments') s
LEFT JOIN contest_file f ON f.id = (s->'participants'->>'id')::uuid
WHERE c.bulletin_number = '765';
```

**Every route of a contest, with its milestone and value:**

```sql
SELECT m->>'name' AS milestone, (m->>'priority')::int AS priority, r->'derived_names' AS metrics, (r->>'value')::numeric AS value
FROM contest c
CROSS JOIN jsonb_array_elements(c.config->'reward_definitions') d
CROSS JOIN jsonb_array_elements(d->'milestones') m
CROSS JOIN jsonb_array_elements(m->'routes') r
WHERE c.bulletin_number = '765'
ORDER BY priority;
```

**Uploads no contest refers to** (see open question 14):

```sql
SELECT f.id, f.kind, f.name, f.created_at
FROM contest_file f
WHERE NOT EXISTS (SELECT 1 FROM contest c WHERE c.config::text LIKE '%' || f.id || '%');
```

For the pipeline, don't query these tables directly. Use `GET /api/contests/:id/export`, which brings together the config, every pinned rule version and the versions they read, the stages, the base metric parents and the participant IDs in one document (D-046).

---

## 7. Making changes

- **A new table or column:** add the next numbered file to `apps/api/migrations/` (for example `003_xxx.sql`). Never edit a migration that has already run, because `schema_migrations` won't re-run it. Test it on a Neon branch first, and remember migrations run over `DATABASE_URL_UNPOOLED`.
- **A new wizard field:** usually no migration. Add it to the types and `emptyX()` helpers in `packages/contest`, default it in `normaliseConfig()` so older contests still load, and add its checks to `validateAll()`. If it pins a rule, add it to `ruleRefs()` with a new `usage` prefix.
- **A new dropdown list:** add rows to `lov` with a new `list_code` (in the seed, or on the Lists of values page). Then reference the `list_code` in `packages/contest` validation.
- **A new kind of upload:** add it to the `kind` check (in a migration) and to `KINDS` in `routes/files.ts`.
- **Example data:** `apps/api/src/scripts/seed.ts`. `npm run db:seed` loads it only into an empty database, and `npm run db:reset` wipes the database first.

## 8. Known gaps

- **Links inside JSON aren't checked by Postgres:** file ids, segment ids, derived names and lov codes in `config`, and columns in rule definitions. The app checks them (section 5).
- **Some in-use checks search JSON text:** the catalogue and lov delete checks use `LIKE` over JSON. That's fine at this size, but it would need an index or a lookup table if the data grows a lot.
- **Uploads are never cleaned up:** abandoned uploads stay in `contest_file` (open question 14).
- **There's no history of edits** to drafts or contests, only to published rule versions. The approval trail is just `submitted_at`, `approved_at` and the last `rejection_comment`.
- **There are no users yet**, so nothing records who created, published or approved what (open question 3).
