# Database model

How the Contest Configurator stores its data in PostgreSQL: the tables, their attributes, how they relate, what they hold, and example data. The examples come from the example data loaded by `npm run db:seed` (checked 5 Nov 2026).

The tables are defined in `apps/api/migrations/*.sql`. The structure inside `contest.config` is defined in `packages/contest/src/index.ts`, and the rule definition format is in [rule-definition.md](rule-definition.md).

Each business in a market's settings has its own schema with the same nine tables (D-076, D-085). Malaysia's are `pamb` and `pbtb`. A third schema, `shared`, holds `contest_register`: one row per contest with a bulletin number (`contest_id`, `business`, `bulletin_number`), so a number is used once across all of them. Triggers on each `contest` table keep it up to date.

There are nine tables in four areas:

| Area | Tables | What it holds |
|---|---|---|
| Catalogue | `catalogue_table`, `catalogue_field` | The Databricks tables and columns that rules can read |
| Rule library | `rule`, `rule_version` | Rules, each with a working draft and numbered published versions that never change |
| Contests | `contest`, `contest_rule` | One row per contest, plus the exact rule versions it uses |
| Support | `lov`, `contest_file`, `schema_migrations` | Dropdown values, uploaded files, and which migrations have run |

---

## Entity relationship diagram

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
- **Dashed lines** are links stored inside a JSON column or by name. The app checks these, not the database.
- `||--o{` means one to many, and `}o..o{` means many to many.

The same diagram, coloured by area and with the inside of `contest.config` drawn out, is below. The PNG has the diagram embedded, so you can open and edit it in draw.io (the desktop app, or app.diagrams.net).

![Contest Configurator data model](diagrams/data-model.drawio.png)

## Relationships

| From | To | How many | Linked by | Meaning |
|---|---|---|---|---|
| `catalogue_table` | `catalogue_field` | one to many | foreign key `table_id` | A table has many columns. Deleting the table deletes its columns. |
| `rule` | `rule_version` | one to many | foreign key `rule_id` | Each publish adds a version. `rule.latest_version` names the current one. |
| `rule_version` | `rule_version` | many to many | `depends_on` (JSON) | A version can read the outputs of other rules, pinned to exact versions. |
| `rule_version` | `catalogue_table`, `catalogue_field` | many to many | `definition` (JSON), by name | A rule's definition names the fact table it reads (`"source"`) and the columns it uses (`"field"`). |
| `contest` | `contest_rule` | one to many | foreign key `contest_id` | Every rule a contest uses. Deleting the contest deletes these rows. |
| `rule` | `contest_rule` | one to many | foreign key `rule_id` | Which contests use a rule. A rule in use can't be deleted. |
| `rule_version` | `contest_rule` | one to many | foreign key `rule_version_id` | The exact version each contest pins. |
| `contest` | `lov` | many to many | codes inside `config` | The contest stores list value codes, for example `PRODUCTION_FACT.FYP`. |
| `contest` | `contest_file` | many to many | file ids inside `config` | The logo, brochure and participant CSVs a contest uses. |

---

## Tables

All IDs are UUIDs. `created_at` and `updated_at` record when a row was added and last changed.

### catalogue_table

**What it holds:** one row for each Databricks table that rules can read. Managed on the Catalogue page.

| Attribute | Type | Required | Description |
|---|---|---|---|
| `id` | uuid | yes | Primary key. |
| `code` | text | yes | The name rules use for the table. Unique, and made of capital letters, numbers and `_`, starting with a letter. |
| `label` | text | yes | The name shown in the rule builder. |
| `physical_name` | text | yes | The real table name in Databricks. |
| `grain` | text | yes | What one row is, in plain English. |
| `role` | text | yes | `AGENT`: one row per agent, so its columns read as the agent's own. `FACT`: many rows per agent, read by aggregate rules (SUM, COUNT and so on). |
| `description` | text | yes | Free text. Can be blank. |
| `sort_order` | int | yes | Display order. |

**Relationships:** has many `catalogue_field` rows. Rule definitions refer to it by `code`.

**Example data:**

| code | label | physical_name | grain | role |
|---|---|---|---|---|
| `AGENT_FACT` | Agent facts | `gold.contest.agent_fact` | One row per agent | AGENT |
| `PRODUCTION_FACT` | Production | `gold.contest.production_fact` | One row per policy event | FACT |

### catalogue_field

**What it holds:** one row for each column of a catalogue table. The column's type decides which operators the rule builder offers for it.

| Attribute | Type | Required | Description |
|---|---|---|---|
| `id` | uuid | yes | Primary key. |
| `table_id` | uuid | yes | The table it belongs to (foreign key to `catalogue_table`). |
| `name` | text | yes | The column name rules use. Unique within the table. |
| `label` | text | yes | The name shown in the rule builder. |
| `data_type` | text | yes | `STRING`, `NUMBER`, `DATE` or `ENUM` (a fixed list of values). |
| `allowed_values` | jsonb | yes | For `ENUM` columns, the allowed values as `[{"value", "label"}]`. Empty for other types. |
| `description` | text | yes | Free text. Can be blank. |
| `sort_order` | int | yes | Display order. |

**Relationships:** belongs to one `catalogue_table`. Rule definitions refer to it by `name`.

**Example data** (columns of `PRODUCTION_FACT`):

| name | label | data_type | allowed_values |
|---|---|---|---|
| `AGENT_CODE` | Agent code | STRING | `[]` |
| `BUSINESS_DATE` | Business date | DATE | `[]` |
| `EVENTTYPEID` | Event type | ENUM | `[{"value": "NEW_BUSINESS", "label": "NEW_BUSINESS"}, {"value": "TOP_UP", …}, {"value": "REVERSAL", …}]` |

### rule

**What it holds:** one row per rule in the Rule Library. It holds the rule's current name and settings, plus any changes not yet published.

| Attribute | Type | Required | Description |
|---|---|---|---|
| `id` | uuid | yes | Primary key. |
| `rule_no` | serial | yes | A running number shown as #1, #2 and so on. Unique. |
| `name` | text | yes | Unique, ignoring case. |
| `output_column` | text | yes | The column this rule produces, for example `NON_ROOKIE`. It's unique, and it can't change after the first publish. |
| `kind` | text | yes | `FLAG` (Yes / No), `AGGREGATE` (a SUM, COUNT, AVG, MIN or MAX per agent) or `CALC` (a formula). |
| `purpose` | text | yes | Which contest dropdowns list the rule: `ELIGIBILITY`, `DERIVATION`, `MILESTONE`, `REWARD` or `GENERAL` (building blocks that other rules read). |
| `description` | text | yes | Free text. Can be blank. |
| `draft` | jsonb | no | The rule definition being edited. Empty when the rule matches its latest version. |
| `draft_updated_at` | timestamptz | no | When the draft was last saved. |
| `latest_version` | int | no | The current published version number. Empty until the first publish. |
| `archived_at` | timestamptz | no | Set when the rule is archived. Archived rules can't be picked for new contests. |

**Relationships:** has many `rule_version` rows, and is used by many `contest_rule` rows.

**Example data:**

```json
{
  "id": "858fd876-829e-4eae-b2e6-3c95d01bb2b7",
  "rule_no": 2,
  "name": "NON_ROOKIE_RULE",
  "output_column": "NON_ROOKIE",
  "kind": "FLAG",
  "purpose": "ELIGIBILITY",
  "description": "Example only: agents appointed before the rookie window.",
  "draft": null,
  "draft_updated_at": null,
  "latest_version": 1,
  "archived_at": null
}
```

### rule_version

**What it holds:** one row per published version of a rule. **Versions never change once published.** The name, output column, kind, purpose and description are copied in at publish time, so each version stays complete on its own.

| Attribute | Type | Required | Description |
|---|---|---|---|
| `id` | uuid | yes | Primary key. Contests pin this id. |
| `rule_id` | uuid | yes | The rule it belongs to (foreign key to `rule`). |
| `version` | int | yes | 1, 2, 3 and so on. Unique per rule. |
| `name`, `output_column`, `kind`, `purpose`, `description` | text | yes | Copies of the rule's settings at publish time. |
| `output_type` | text | no | What the rule gives: `FLAG`, `NUMBER`, `STRING` and so on. |
| `output_values` | jsonb | yes | The possible values for Yes / No and list outputs, for example `["Y", "N"]`. |
| `definition` | jsonb | yes | **The rule itself**, as a JSON tree of conditions and expressions. This is the source of truth. See [rule-definition.md](rule-definition.md). |
| `depends_on` | jsonb | yes | The exact versions of other rules this one reads, as `[{"rule_id", "version", "output_column"}]`. Empty if it reads only catalogue tables. |
| `readable_text` | text | yes | The rule in plain English, generated from `definition`. |
| `compiled_sql` | text | yes | Spark SQL generated from `definition`. |
| `compiled_pyspark` | text | yes | PySpark generated from `definition`. |
| `definition_hash` | text | yes | A fingerprint of `definition`, used to skip publishing when nothing has changed. |
| `note` | text | yes | The publisher's change note. |
| `published_at` | timestamptz | yes | When it was published. |

**Relationships:** belongs to one `rule`. It reads other versions through `depends_on`, refers to catalogue tables and columns by name in `definition`, and is pinned by `contest_rule` rows.

**Example data:**

```json
{
  "id": "9e56e566-3f09-4d4e-a7cd-32b5770dd3a3",
  "rule_id": "858fd876-829e-4eae-b2e6-3c95d01bb2b7",
  "version": 1,
  "name": "NON_ROOKIE_RULE",
  "output_column": "NON_ROOKIE",
  "kind": "FLAG",
  "purpose": "ELIGIBILITY",
  "output_type": "FLAG",
  "output_values": ["Y", "N"],
  "definition": {
    "schema_version": 1,
    "kind": "FLAG",
    "condition": {
      "id": "m6t2gt2h", "type": "group", "mode": "ALL",
      "children": [
        { "id": "uikd69kt", "type": "condition", "field": "APPOINTMENT_DATE", "operator": "LT",
          "value": { "type": "literal", "value": "2025-10-01" } }
      ]
    },
    "source": null, "aggregate": null, "expression": null
  },
  "depends_on": [],
  "readable_text": "NON_ROOKIE = Y when appointment date is before 1 Oct 2025; otherwise N.",
  "compiled_sql": "SELECT AGENT_CODE, CASE WHEN APPOINTMENT_DATE < DATE'2025-10-01' THEN 'Y' ELSE 'N' END AS NON_ROOKIE FROM contest_agent_table;",
  "compiled_pyspark": "df = df.withColumn(\"NON_ROOKIE\", F.when(F.col(\"APPOINTMENT_DATE\") < F.to_date(F.lit(\"2025-10-01\")), F.lit(\"Y\")).otherwise(F.lit(\"N\")))",
  "definition_hash": "fnv1a:ee461f2c",
  "note": "Example data",
  "published_at": "2026-10-30T08:22:40Z"
}
```

A rule that reads other rules has a `depends_on` like this:

```json
[
  { "rule_id": "9cc67189-b841-4f05-946b-505682b81357", "version": 1, "output_column": "ROOKIE_AGENT" },
  { "rule_id": "858fd876-829e-4eae-b2e6-3c95d01bb2b7", "version": 1, "output_column": "NON_ROOKIE" }
]
```

### contest

**What it holds:** one row per contest. The Overview step of the wizard is stored in columns. Steps 2 to 6 (Agent Eligibility, Metrics Derivation, Rewards Qualification, Milestones Display and Content) are stored together in `config` (see [Inside contest.config](#inside-contestconfig)).

| Attribute | Type | Required | Description |
|---|---|---|---|
| `id` | uuid | yes | Primary key. |
| `scope` | text | no | Whose agents it's for: `COMMON` (every business) or a business's code, such as `PAMB`. Needed before it's submitted. The API checks it against the market's settings. Only the business that keeps common contests has a choice, so it's always `PBTB` in the `pbtb` schema. |
| `bulletin_number` | text | no | The contest's business key, which the pipeline uses to find it. Unique, ignoring case, once filled in. Drafts may leave it blank. |
| `name` | text | yes | The contest name. Can be blank in a draft. |
| `start_date`, `end_date` | date | no | The contest period. |
| `visible_until` | date | no | How long agents can see the contest in PRUForce. On or after `end_date`. |
| `submission_different` | boolean | no | Whether the submission period differs from the contest period. |
| `submission_start_date`, `submission_end_date` | date | no | The submission period, inside the contest period. Only used when `submission_different` is true. |
| `status` | text | yes | `DRAFT` (being built), `PENDING_APPROVAL` (submitted) or `APPROVED` (locked). Scheduled, Ongoing and Ended aren't stored: they come from today's date compared with the contest dates. |
| `config` | jsonb | yes | Wizard steps 2 to 6: segments, metrics, gates, reward definitions, the reward, total rewards and content. |
| `submitted_at` | timestamptz | no | When it was submitted for approval. |
| `approved_at` | timestamptz | no | When it was approved. |
| `rejection_comment` | text | yes | Why it was last rejected. Blank otherwise. |

**Relationships:** has many `contest_rule` rows. `config` refers to `lov` codes and `contest_file` ids.

**Example data** (`config` is shown in the next section):

```json
{
  "id": "1499e2b7-ac6c-45fe-bfd2-791a148d788a",
  "bulletin_number": "765",
  "name": "MDRT 2026",
  "start_date": "2026-01-01",
  "end_date": "2026-12-31",
  "visible_until": "2027-03-31",
  "submission_different": false,
  "submission_start_date": null,
  "submission_end_date": null,
  "status": "DRAFT",
  "config": { "…": "see Inside contest.config" },
  "submitted_at": null,
  "approved_at": null,
  "rejection_comment": ""
}
```

### contest_rule

**What it holds:** one row for every place a contest uses a rule, with the version it pins. It copies the rule picks inside `contest.config`, so it's always rewritten when the contest is saved. It lets the Rule Library see which contests use a rule, and at which version.

| Attribute | Type | Required | Description |
|---|---|---|---|
| `contest_id` | uuid | yes | The contest (foreign key to `contest`). Part of the primary key. |
| `usage` | text | yes | Where in the contest the rule is used: `segment:<id>`, `metric:<id>`, `gate:<id>`, `route:<id>` or `reward:<id>`. The id is that item's id inside `config`. Part of the primary key. |
| `rule_id` | uuid | yes | The rule (foreign key to `rule`). |
| `rule_version_id` | uuid | yes | The pinned version (foreign key to `rule_version`). |

**Relationships:** belongs to one `contest`, one `rule` and one `rule_version`.

**Example data** (some of MDRT 2026's rows):

| contest_id | usage | rule_id | rule_version_id |
|---|---|---|---|
| `1499e2b7-…` | `segment:kzrhjdt8` | `858fd876-…` (NON_ROOKIE_RULE) | `9e56e566-…` (v1) |
| `1499e2b7-…` | `metric:r0opom3r` | `20a23a43-…` | `134842bb-…` |
| `1499e2b7-…` | `gate:cd6wyurg` | `02c79336-…` | `98679a6d-…` |
| `1499e2b7-…` | `route:qf0pnvp6` | `48645edf-…` (Milestone Threshold Rule) | `90bf65e8-…` |

### lov

**What it holds:** the values for the wizard's dropdowns ("lists of values"), managed on the Lists of values page. Contests store the `code`, never the label, so labels can be changed safely.

| Attribute | Type | Required | Description |
|---|---|---|---|
| `id` | uuid | yes | Primary key. |
| `list_code` | text | yes | Which list the value belongs to. |
| `code` | text | yes | What contests store. Unique within its list. |
| `label` | text | yes | What people see. |
| `sort_order` | int | yes | Display order within the list. |
| `active` | boolean | yes | Inactive values stay valid in old contests but aren't offered for new ones. |
| `attrs` | jsonb | yes | Extra details for some lists (below). Empty for the rest. |

**The lists:**

| list_code | Used for | Values | attrs |
|---|---|---|---|
| `AGENT_LEVEL` | Segment agent levels | UM1, UM2, AM, SAM, GM, Agent | none. "All levels" isn't a row: it's stored as `ALL` on the segment. |
| `BASE_METRIC` | Metric base metric | FYP, FYC, TPC (With Repricing), TPC (Without Repricing), Total Income | `parent` (a catalogue table) and `attribute` (a column). The code is `PARENT.ATTRIBUTE`. |
| `REWARD_TYPE` | Reward type | Digital Recognition | none |
| `REWARD_RESOLUTION` | Reward resolution | 6 values | `help`: one line shown in the wizard |
| `REWARD_CAP_INSTANCE` | Reward cap instance | 6 values | `help` |
| `RECURRENCE` | Reward recurrence | 6 values | `help` |
| `TOTAL_REWARDS` | Total rewards across reward definitions | 3 values | `help` |

**Relationships:** contests refer to values by `code` inside `config`.

**Example data:**

| list_code | code | label | sort_order | active | attrs |
|---|---|---|---|---|---|
| `AGENT_LEVEL` | `UM1` | UM1 | 1 | true | `{}` |
| `BASE_METRIC` | `PRODUCTION_FACT.FYP` | FYP | 1 | true | `{"parent": "PRODUCTION_FACT", "attribute": "FYP"}` |
| `BASE_METRIC` | `INCOME_FACT.QUALIFYING_INCOME` | Total Income | 5 | true | `{"parent": "INCOME_FACT", "attribute": "QUALIFYING_INCOME"}` |
| `REWARD_RESOLUTION` | `HIGHEST_TIER_WINS` | Highest Tier Wins | 3 | true | `{"help": "Only the rewards of the top-priority milestone reached are given."}` |

### contest_file

**What it holds:** uploaded files: contest logos, brochures and participant lists. Files are uploaded before the contest is saved, so a file isn't tied to a contest here. Instead, the contest's `config` stores the file's `id`.

| Attribute | Type | Required | Description |
|---|---|---|---|
| `id` | uuid | yes | Primary key. Stored in `contest.config`. |
| `kind` | text | yes | `LOGO` (JPG or PNG, up to 5 MB), `BROCHURE` (PDF, JPG or PNG, up to 10 MB) or `PARTICIPANTS` (a CSV of agent IDs, up to 10 MB). |
| `name` | text | yes | The original file name. |
| `mime` | text | yes | The file type, for example `text/csv`. |
| `size` | int | yes | Size in bytes. |
| `data` | bytea | yes | The file itself. |
| `agent_ids` | jsonb | no | For `PARTICIPANTS` only: the agent IDs read from the CSV, with blanks and duplicates removed. |

**Relationships:** contests refer to files by `id` inside `config` (segment participants, and the content logo and brochure).

**Example data** (a participant list; the example contest has none):

```json
{
  "id": "3a8fe549-3dd5-49cf-8d28-3cca1fb7718d",
  "kind": "PARTICIPANTS",
  "name": "rookie-agents.csv",
  "mime": "text/csv",
  "size": 24,
  "data": "<the CSV file's bytes>",
  "agent_ids": ["A100", "A101", "A102"]
}
```

### schema_migrations

**What it holds:** one row for each migration file in `apps/api/migrations` that has been run. The API runs any missing ones, in name order, when it starts.

| Attribute | Type | Required | Description |
|---|---|---|---|
| `name` | text | yes | The file name. Primary key. |
| `applied_at` | timestamptz | yes | When it ran. |

**Example data:**

| name | applied_at |
|---|---|
| `001_init.sql` | 2026-10-30 08:22 UTC |
| `002_contest_wizard.sql` | 2026-10-30 08:22 UTC |

---

## Inside contest.config

`config` is one JSON document per contest. It holds wizard steps 2 to 6, and it's always read and saved as a whole.

```mermaid
erDiagram
    config ||--o{ segment : segments
    config ||--o{ metric : metrics
    config ||--o{ gate : gates
    config ||--o{ reward_definition : reward_definitions
    config ||--|| content : content
    config ||--|| reward : reward
    reward_definition ||--o{ milestone : milestones
    milestone ||--o{ route : routes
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
    reward_definition {
        string id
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

### Building blocks

| Name | Shape | What it holds |
|---|---|---|
| Item `id` | string | An 8-character id, for example `kzrhjdt8`, unique within the contest. `contest_rule.usage` uses it. |
| `RuleRef` | `{"rule_id", "rule_version_id"}` | A pinned published rule version. Every one is also a row in `contest_rule`. |
| `FileRef` | `{"id", "name", "count"}` | An uploaded file. `id` is a `contest_file.id`, and `count` is the number of agent IDs (participant lists only). |

### Objects and attributes

| Object | Attribute | Type | Description |
|---|---|---|---|
| **config** | `segments` | segment[] | Agent Eligibility step. At least one. |
| | `metrics` | metric[] | Metrics Derivation step. |
| | `gates` | gate[] | Common qualifications on the Rewards Qualification step. |
| | `reward_definitions` | reward_definition[] | Rewards Qualification step: milestones and routes. |
| | `reward` | reward | The contest's one reward (D-065). |
| | `total_rewards` | string | How several reward definitions combine for an agent (`TOTAL_REWARDS` code). |
| | `content` | content | Content step. |
| **segment** | `id` | string | |
| | `name` | string | Unique within the contest. Later steps pick segments by it. |
| | `levels` | string[] | `AGENT_LEVEL` codes, or `["ALL"]` for every level, including levels added later. |
| | `as_on_date` | date | The date the agent's level and agent rule are checked on. |
| | `agent_rule` | RuleRef, optional | An Eligibility rule. The agent must have Y. |
| | `participants` | FileRef, optional | A participant list. The agent must be in it. |
| **metric** | `id` | string | |
| | `base_metric` | string | A `BASE_METRIC` code, for example `PRODUCTION_FACT.FYP`. It describes the metric; the derivation rule does the calculation (D-066). |
| | `derived_name` | string | The metric's name, for example "Derived FYP". Its column name is this in capitals with `_` (`DERIVED_FYP`). Several metrics can share a name if their segments differ. |
| | `rule` | RuleRef | A Derivation rule that works out the value. |
| | `segment_ids` | string[] | The segments the metric is worked out for. |
| **gate** | `id` | string | |
| | `criteria_name` | string | The qualification's name, for example "Minimum TPC". |
| | `rule` | RuleRef | A Milestone rule that must be Y before an agent can reach any milestone. |
| | `segment_ids` | string[] | The segments it applies to. |
| **reward_definition** | `id` | string | |
| | `milestones` | milestone[] | |
| **milestone** | `id` | string | |
| | `priority` | int | The milestone's order, for example 1, 2, 3. |
| | `name` | string | For example MDRT, COT or TOT. |
| | `routes` | route[] | The ways to reach the milestone. |
| **route** | `id` | string | |
| | `segment_ids` | string[] | The segments the route applies to. |
| | `derived_names` | string[] | The metrics checked, by `derived_name`. Several are added together. |
| | `value` | number | The milestone value shown to agents, for example 2,390,400. The milestone rule has the threshold built in (D-066). |
| | `rule` | RuleRef | A Milestone rule that compares the metrics with the value. |
| **reward** | `id` | string | |
| | `type` | string | A `REWARD_TYPE` code. |
| | `object_value` | string | What is given, for example "TOT Status Level". |
| | `resolution` | string | A `REWARD_RESOLUTION` code. |
| | `cap_value` | int | The reward cap, a whole number of at least 1. |
| | `cap_instance` | string | A `REWARD_CAP_INSTANCE` code: what the cap counts per. |
| | `recurrence` | string | A `RECURRENCE` code. |
| | `rule` | RuleRef | A Reward rule. The agent must also have Y. |
| **content** | `logo` | FileRef, optional | The contest logo. |
| | `brochure` | FileRef, optional | The contest brochure. |
| | `notes` | string | Free text. |

### Example data

From MDRT 2026, cut down to one item of each list:

```json
{
  "segments": [{
    "id": "kzrhjdt8",
    "name": "Non-Rookie Agent",
    "levels": ["ALL"],
    "as_on_date": "2026-12-31",
    "agent_rule": { "rule_id": "858fd876-829e-4eae-b2e6-3c95d01bb2b7", "rule_version_id": "9e56e566-3f09-4d4e-a7cd-32b5770dd3a3" },
    "participants": null
  }],
  "metrics": [{
    "id": "r0opom3r",
    "base_metric": "PRODUCTION_FACT.FYP",
    "derived_name": "Derived FYP",
    "rule": { "rule_id": "20a23a43-23e0-4e47-8925-c0a1ba9ea08e", "rule_version_id": "134842bb-a83b-467d-9319-fe4eb52ff94c" },
    "segment_ids": ["7af2w12g", "kzrhjdt8"]
  }],
  "gates": [{
    "id": "cd6wyurg",
    "criteria_name": "Minimum TPC",
    "rule": { "rule_id": "02c79336-65ad-4fbd-95a7-b276302e4829", "rule_version_id": "98679a6d-9db6-4842-8af2-ea118695eddc" },
    "segment_ids": ["7af2w12g", "kzrhjdt8"]
  }],
  "reward_definitions": [{
    "id": "c9aytz24",
    "milestones": [{
      "id": "ane3h1b4",
      "priority": 1,
      "name": "TOT",
      "routes": [{
        "id": "qf0pnvp6",
        "segment_ids": ["7af2w12g", "kzrhjdt8"],
        "derived_names": ["Derived FYP"],
        "value": 2390400,
        "rule": { "rule_id": "48645edf-8f34-4aee-8b40-7762d1c84ff5", "rule_version_id": "90bf65e8-d8eb-451f-a732-bae5cdc78078" }
      }]
    }]
  }],
  "reward": {
    "id": "y281oo4o",
    "type": "DIGITAL_RECOGNITION",
    "object_value": "MDRT Status Level",
    "resolution": "HIGHEST_TIER_WINS",
    "cap_value": 1,
    "cap_instance": "PER_PARTICIPANT",
    "recurrence": "ONCE",
    "rule": { "rule_id": "cf963f44-174b-4ea2-9fb6-d34b2239e4ca", "rule_version_id": "9992776e-c658-4ded-9d74-c6e834c6e3d6" }
  },
  "total_rewards": "HIGHEST",
  "content": { "logo": null, "brochure": null, "notes": "Example contest built from Contest Column.xlsx." }
}
```

A segment with a participant list has a FileRef like this: `"participants": { "id": "3a8fe549-3dd5-49cf-8d28-3cca1fb7718d", "name": "rookie-agents.csv", "count": 3 }`.
