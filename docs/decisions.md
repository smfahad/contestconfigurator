# Decisions

Numbered and never rewritten. If a decision changes, add a new one and mark the old one **Superseded by D-xxx**.

---

### D-001 · Structured rule builder, not free text
*28 Oct 2026 · user request*
Users build rules by picking fields, operators and functions. They never type SQL. Free text was too error-prone. The builder makes invalid rules impossible to build: groups replace brackets, operators depend on the field's type, and formula slots only accept the type they need.

### D-002 · The rule definition JSON is the source of truth
*28 Oct 2026 · Claude, accepted*
Each rule is stored as a JSON tree (see `docs/rule-definition.md`). Spark SQL, PySpark and plain-English text are generated from it and saved alongside for people to read and audit. The pipeline can run the stored PySpark or compile the JSON itself.

### D-003 · Three rule types: flag, aggregated metric, calculated value
*28 Oct 2026 · Claude, from the spreadsheet patterns*
These cover every pattern in Contest Column.xlsx:

- Y/N conditions
- SUM over fact tables with a date filter
- formulas, including MIN(a, b)
- CASE returning numbers or text
- rules reading other rules' outputs

### D-004 · Contest dates are parameters, not values in rules
*28 Oct 2026 · Claude, accepted*
"Is within the contest period" compiles to `BETWEEN :contest_start_date AND :contest_end_date`. Relative dates use the contest start or end as the anchor. One rule works for every contest.

### D-005 · Stages come from dependencies
*28 Oct 2026 · Claude, accepted*
A rule that reads only source tables is stage 1. A rule that reads stage-n outputs is stage n+1. Circular references are blocked: a rule's field picker leaves out the rule itself and everything built from it.

### D-006 · Stack: TypeScript, React + Node (Fastify), PostgreSQL in Docker (Docker part superseded by D-050)
*29 Oct 2026 · user chose (recommended option)*
The compiler from the prototype became a shared package (`@cc/rule-engine`). The API uses it to compile on publish, and the UI uses it for live previews, so both always agree. PostgreSQL runs in Docker with a named volume so data persists.

### D-007 · Catalogue is seeded in Postgres and editable in the app
*29 Oct 2026 · user chose (recommended option)*
Tables and columns live in `catalogue_table` and `catalogue_field`, with a Catalogue page to manage them. They may be synced from Databricks Unity Catalog later. Changing or deleting a column or table that a rule uses is blocked.

### D-008 · Contests pin a published rule version
*29 Oct 2026 · user chose (recommended option)*
Rules have a draft and immutable published versions. A contest stores `rule_version_id`, so editing a rule never changes a contest. The contest is moved to a newer version on purpose ("v2 available · Use it").

### D-009 · The spreadsheet rules are examples only
*29 Oct 2026 · user*
The user said the rules in Contest Column.xlsx are "not fixed rules, it is just the name put during the filling of form, so dont hardcode it". They are seed data that can be edited or deleted. The open questions about them (rule 2's logic, PART_A/PART_B, date column names and so on) are for whoever builds those rules, not for the app. Supersedes the spreadsheet assumptions listed on 28 Oct 2026.

### D-010 · Load the spreadsheet rules as editable examples
*29 Oct 2026 · user chose (recommended option)*
`npm run db:seed` loads the catalogue, the 18 rules (published as v1) and an "MDRT 2026" contest. `npm run db:reset` wipes and reloads.

### D-011 · Output column is fixed once a rule is published
*29 Oct 2026 · Claude*
Other rules and contests refer to a rule's output by name, so renaming it after publishing would break them. Before the first publish it can change freely. The prototype's "rename updates other rules" isn't needed, because rules can only read published outputs.

### D-012 · Rules can only read published rules' outputs
*29 Oct 2026 · Claude*
On publish, `depends_on` records the exact version of each rule read. A draft can't depend on another unpublished draft. This keeps every published version reproducible.

### D-013 · Delete only what nothing uses; otherwise archive
*29 Oct 2026 · Claude*
A rule used by a contest, or read by any published version of another rule, can't be deleted. It can be archived instead. Archived rules can't be picked or published, but contests keep the version they pinned.

### D-014 · A contest's pipeline includes the rules its rules read
*29 Oct 2026 · Claude*
The pipeline is the contest's pinned versions plus everything they depend on, in stage order. If a rule is pinned at one version but another rule was published against a different version of it, the pinned version runs and the page shows a warning.

### D-015 · Repo layout and Git
*29 Oct 2026 · user*
GitHub `smfahad/contestconfigurator`, cloned into the project folder itself and pushed over SSH. It's an npm workspaces monorepo (`packages/`, `apps/`, `docs/`, `prototype/`). Claude's project files are `CLAUDE.md` and `docs/memory.md`, `decisions.md`, `activity-log.md` and `open-questions.md`.

### D-016 · Visible Until is the display end date
*29 Oct 2026 · user*
Visible Until sets how long agents can see the contest in PRUForce. It must be on or after the contest end date.

### D-017 · The submission period is a separate date window for rules
*29 Oct 2026 · user*
If the submission period differs from the contest period, it must fall inside the contest period. Rules can use it: "is within the submission period", plus the "submission start" and "submission end" anchors (`:submission_start_date` and `:submission_end_date`). When the submission period isn't different, these equal the contest dates. This extends D-004.

### D-018 · Contest status: approval, then dates
*29 Oct 2026 · user*
Draft → Pending Approval → Approve, or Reject back to Draft. Once approved, Scheduled, Ongoing and Ended come from today's date compared with the contest dates, and approved contests are locked. **For now the same user can do every step, including approving their own contest.** There are no roles until sign-in is added. This replaces the current app's manual status dropdown.

### D-019 · Wizard saving: save any time, check on Next
*29 Oct 2026 · user*
Save & Exit saves a partial Draft. Next checks the current step, saves and moves on. Submit for approval checks every step. Completed steps can be revisited.

### D-020 · Bulletin Number is the contest's unique key
*29 Oct 2026 · user*
It must be unique across all contests and may contain letters, numbers, `-` and `_`. It replaces the `code` field, and the pipeline uses it to find a contest.

### D-021 · Match the PRUForce screens
*29 Oct 2026 · user*
The app uses the left icon nav, PRUForce header, red primary buttons, step wizard and DD/MM/YYYY dates. The Rule Library and Catalogue are reached from buttons. This replaces the current top-nav layout.

### D-022 · Eligible segments are named, contest-level variables
*29 Oct 2026 · user*
A contest has one or more segments, and each name is unique within the contest. Later steps (metrics and rewards) pick segments by name to filter. An agent can belong to several segments. Membership: level is one of the chosen levels, AND the agent rule is Y (if set), AND the agent is in the uploaded CSV (if any).

### D-023 · As On Date is the segment's snapshot date
*29 Oct 2026 · user*
The agent's level and the agent rule are checked as at this date. The rule builder gets an "as on date" anchor (`:as_on_date`). A rule used by several segments is evaluated once per segment, with each segment's date.

### D-024 · The agent rule picker lists all rules but only allows Y/N rules
*29 Oct 2026 · user*
The picker lists all existing published rules, but only Yes / No flag rules can be selected. **+ Add Rule** opens the rule builder in a popup.

### D-025 · Participant list CSV
*29 Oct 2026 · user*
The CSV has a header row (`AGENT_ID` or `AGENT_CODE`) and one ID per row, up to 10 MB. Uploads are validated (blanks and duplicates dropped, bad IDs reported with line numbers). The parsed list and the original file are stored in Postgres.

### D-026 · Lists of values live in a table with an admin page
*29 Oct 2026 · user*
One `lov` table holds the list, code, label, order and active flag. Values are seeded and managed in an admin page. Contests store codes, not labels.

### D-027 · Agent Level "All" means every level, including future ones
*29 Oct 2026 · user*
It is stored as `ALL`. Picking a specific level clears it.

### D-028 · Base metrics are parent + attribute list values
*29 Oct 2026 · user*
Base metrics are a list of values stored as a parent/child pair. The parent is a fact or metric table and the attribute is a field. The dropdown shows the label (FYP) and the contest saves `PARENT.ATTRIBUTE`, so more base metrics can be added later as rows. There are five today: FYP, FYC, TPC with repricing, TPC without repricing, Total Income. **The base metric and the derivation rule are independent:** they aren't linked or checked against each other.

### D-029 · Derivation rules are template aggregates with a "Base metric" slot (superseded by D-066)
*29 Oct 2026 · user*
A derivation rule is an aggregated metric rule whose value can use **Base metric** instead of a fixed column. Its conditions use the columns of a chosen reference fact table. The contest's metric card supplies the actual base metric, so one rule (for example Production Rule) works for any base metric. This extends the rule engine: a new `base_metric` expression node, and the compiled code gets the base metric's column as a parameter.

### D-030 · A metric is calculated only for its selected segments
*29 Oct 2026 · user*
At least one segment is required. Agents outside the selected segments get no value for that derived metric.

### D-031 · One derived metric name can come from several cards
*29 Oct 2026 · user*
This lets a derived metric be calculated differently per segment. It's only allowed when the cards' segments differ, and an agent in both segments takes the first card's value.

### D-032 · Rules have a purpose
*29 Oct 2026 · user*
Each rule has a purpose: Eligibility, Derivation, Milestone or Reward. Each contest dropdown lists only rules of its purpose: Agent Rule shows Eligibility, Derivation Rule shows Derivation, and Milestone and Reward Rule show theirs. **+ Add Rule** presets the purpose, and the Rule Library can filter by it. Eligibility rules are still Yes / No only, so D-024 now applies within Eligibility rules.

### D-033 · Reward Definition is milestones, then routes and rewards
*29 Oct 2026 · user*
A milestone (MDRT, COT, TOT) has a Priority and a name. Alternate routes are other ways to reach the same milestone, and each route has its own segments, derived metrics, value and rule. Rewards belong to a milestone.

### D-034 · Milestone rules are templates; common qualifications are gates (templates superseded by D-065 and D-066)
*29 Oct 2026 · user*
A milestone rule uses **Derived metric** and **Milestone value** placeholders, which each route fills in. One rule can then serve every tier. A common qualification is a Yes / No gate: every one that covers an agent's segment must be Y before that agent can reach any milestone.

### D-035 · Several derived metrics on a route are summed (superseded by D-066)
*29 Oct 2026 · user*
If a route picks several derived metrics, their total is checked against the milestone value. Separate ways to qualify use alternate routes instead.

### D-036 · Each milestone has its own rewards (superseded by D-062)
*29 Oct 2026 · user*
Reaching a milestone by any route earns that milestone's reward cards.

### D-037 · Reward Rule is an extra Yes / No condition (superseded by D-062)
*29 Oct 2026 · user*
After the milestone is reached, an agent gets the reward only if the reward rule (purpose Reward) is Y.

### D-038 · A contest can have several Reward Definition blocks
*29 Oct 2026 · user*
Each block has its own milestones and rewards. Total Rewards (Consolidated) decides how the blocks combine for an agent.

### D-039 · Route segments are multi-select
*29 Oct 2026 · user*
A route applies only to agents in its selected segments. This lets one milestone have different values per segment.

### D-040 · Reward options are stored as codes with help text; the pipeline applies them
*29 Oct 2026 · user*
Reward Resolution, Cap Instance, Recurrence and Total Rewards are list values. The app stores the codes, checks basics (cap value is a whole number of at least 1) and shows one-line help. Claude drafted the help text from the option names (`docs/screens.md`) for the user to review. The data team owns the exact behaviour.

### D-041 · Preview Milestones Display is a read-only preview, viewed per segment
*29 Oct 2026 · user*
It's built automatically from the earlier steps and has no settings. A "Preview as" segment dropdown shows what an agent in that segment sees. Values are placeholders.

### D-042 · Route labels are generated
*29 Oct 2026 · user*
The label is the milestone name, then the derived metric names without "Derived", then "Route" (for example "MDRT FYP Route"). The segment is added in brackets when needed to tell routes apart. Routes have no name field.

### D-043 · Create checks every step and submits for approval
*29 Oct 2026 · user*
On the Content step, Create checks every step. If something is missing, it jumps to the first step with errors. Otherwise it moves the contest to Pending Approval.

### D-044 · Uploaded files are stored in Postgres for now
*29 Oct 2026 · user*
The logo, brochure and participant CSVs go in a `contest_file` table. Access goes through a storage interface so object storage can replace it later.

### D-045 · Wizard data lives in contest.config, validated by a shared package
*29 Oct 2026 · Claude, during the build*
Overview fields are `contest` columns. Segments, metrics, gates, reward definitions and content are stored in `contest.config` (jsonb), with the shape defined in `packages/contest`. That package also holds step validation, route labels and tab logic, and both the API (on submit) and the wizard (on Next) use it. `contest_rule` is keyed by usage (for example `segment:<id>`), so the rule library knows every place a rule version is pinned.

### D-046 · The pipeline reads one export document per contest
*29 Oct 2026 · Claude, during the build*
`GET /api/contests/:id/export` returns the configuration plus every pinned rule version and the versions they read (definition, compiled code, stage). It also includes the base metric parent and attribute, derived column names, route labels and participant agent IDs. This is the proposed hand-off to the data team; open question 2 is still open.

### D-047 · How the contest fills in template rules (placeholders superseded by D-066)
*29 Oct 2026 · Claude, during the build*
Template slots are special fields named `$BASE_METRIC`, `$DERIVED_METRIC` and `$MILESTONE_VALUE`. They're only offered to rules of the matching purpose.

| Placeholder | Spark SQL | PySpark |
|---|---|---|
| Base metric | `{base_metric}` (a column the pipeline substitutes) | `F.col(base_metric)` |
| Derived metric | `{derived_metric}` (a column the pipeline substitutes) | `derived_metric` |
| Milestone value | `:milestone_value` (a bound value) | `F.lit(milestone_value)` |

The new date options compile to `:submission_start_date`, `:submission_end_date` and `:as_on_date`.

### D-048 · A fifth rule purpose: General
*29 Oct 2026 · Claude, during the build*
**General** is for building-block rules that other rules read (for example FINAL_MILESTONE). These aren't offered in any contest dropdown. Eligibility, Milestone and Reward rules must be Yes / No, and Derivation rules must give a number. The rule engine checks this on publish.

### D-049 · The screens are light only
*29 Oct 2026 · Claude, following D-021*
The dark theme from the prototype was removed so the app matches the PRUForce screens.

### D-050 · PostgreSQL runs locally from Homebrew, not Docker
*30 Oct 2026 · user*
The user's company removed Docker from their Mac. PostgreSQL 16 is now a Homebrew service (`postgresql@16`) on port 5433, with the same user, password and database as before, so `.env` didn't change. `npm run db:up` runs `scripts/db.sh`, which installs Postgres if needed, creates the data folder and sets the port, starts the service, and creates the user and database. `docker-compose.yml` was removed. Data now lives in `/opt/homebrew/var/postgresql@16`. Supersedes the Docker part of D-006.

### D-051 · The demo runs on Render with a Neon database, through a wrapper in deploy/
*30 Oct 2026 · user chose (recommended option)*
People need a hosted demo to try. The user's Plesk Windows shared hosting has only MariaDB and MS SQL, and a second copy of the database code would drift from the real one. So the demo runs on Render's free web service with Neon's free PostgreSQL. `deploy/server.mjs` wraps the app without changing it: it seeds an empty database, starts the API as is, serves the built web app on Render's port and can ask for a shared password (`DEMO_PASSWORD`), because there is no sign-in yet. The free service sleeps after 15 minutes idle. This is for the demo only; real hosting is still open question 6.

### D-052 · The app's database is the Neon project; local Homebrew is the offline fallback
*30 Oct 2026 · user*
The user set the app up on Neon with `neon init` (project `rapid-dream-98511756`, branch `production`, region ap-southeast-1, PostgreSQL 18). `neon.ts` declares only Postgres. `.env` points `DATABASE_URL` at Neon's **direct** connection, so the migrations that run on start work. The Neon skill says pooled connections break session-level work, and the API is one long-running server with a small pool. The app keeps `node-postgres` (`pg`), which is the driver the Neon skills recommend for long-running Node servers. No app code changed. The local Homebrew database (D-050) stays as a commented-out line in `.env` for offline work. The Render demo (D-051) uses the same Neon database.

### D-053 · The demo is public for now
*30 Oct 2026 · user*
The user wants the Render demo open to anyone with the link, so `DEMO_PASSWORD` isn't set. The password check in `deploy/server.mjs` stays, but it only applies when that variable is set, so the demo can be made private again without a code change. Anyone with the link can change or delete data. If that happens, `npm run db:reset` against Neon reloads the examples. This changes D-051's setup steps, not the wrapper.

### D-054 · App queries use Neon's pooled connection; migrations use the direct one
*30 Oct 2026 · Claude, following the Neon Postgres skill*
`neon deploy` and `neon env pull` write `DATABASE_URL` as the pooled connection (PgBouncer) and `DATABASE_URL_UNPOOLED` as the direct one. The API's pool now uses the pooled one. `migrate()` opens its own client on `DATABASE_URL_UNPOOLED`, falling back to `DATABASE_URL`, because schema changes over PgBouncer can fail. Locally against Homebrew only `DATABASE_URL` is set, so nothing changes there. This replaces the "direct connection in DATABASE_URL" part of D-052.


### D-055 · The rule builder is drag and drop: a Rule elements panel and a drop-first canvas
*5 Nov 2026 · user request*
A panel of every usable element (columns, connectors, aggregations, operators, values, functions, If / then) sits beside the rule. Items are dragged onto the rule: a column onto a group (new condition), condition (replaces the field) or empty slot; an operator onto a condition of the matching column type; a connector onto a group heading (changes it) or inside a group (adds a nested group); values, functions and If / then onto empty slots or single values. Functions and If / then are never overwritten by a drop, so nothing built is lost. The rule definition JSON and compilers are unchanged. The canvas has no dropdowns for columns, operators, connectors, aggregations or empty slots: these are chips and "Drag … here" drop spots, and numbers, text and dates are typed inline, and the small pick-lists (compare with, units, before / after, contest dates, decimal places) are rows of chips you click. Values of list (enum) columns are dropdowns (changed back on 6 Nov 2026 at the user's request). This means the builder needs a mouse; there is no click-to-add yet. Extends D-001.

### D-056 · main carries the developer's builder; the earlier main is kept as v1
*6 Nov 2026 · user*
The Render demo already deploys from `main`, so the developer's drag-and-drop builder (D-055 above) moved to `main` and the team tries it there without a new Render service. What was on `main` before (commit `1d4f32c`) is kept on the `v1` branch.

### D-057 · A rule's SQL, PySpark and JSON run on their own, with the rules it reads built in
*18 Nov 2026 · user request*
A rule that read other rules' outputs used to read them from `contest_agent_table`, so running it meant finding and running each of those rules first. The Spark SQL, PySpark and Stored JSON tabs, and each published version's SQL, now show the rule with everything it reads built in, by default. "This rule only" still shows what is stored, which is unchanged.

- **Spark SQL:** one query. An `agents` step lists the catalogue's columns from the agent-level tables (not `*`, so extra columns the real tables share can't clash). Then there's one `WITH` step per rule read, directly or not, in stage order (D-005), then the rule itself. A rule that reads no other rules also gets the `agents` step, because `contest_agent_table` only exists inside the pipeline. An aggregate reads its fact table, so it stays as it is.
- **PySpark:** one notebook script. It sets the dates in `params`, declares any template slot it uses, builds `df` from the agent-level tables, adds each rule read in run order, then the rule's own column, and keeps `result`. An aggregate that reads no rules keeps its fact table totals as `result`, the same rows as its SQL. If the rules read include one rule at two versions (D-014 allows it), the script stops with a `ValueError` naming them, because both versions would write the same `df` column and give wrong results without any error. The SQL handles this case, since each version is its own step.
- **JSON:** the stored JSON plus `reads_rules`: each rule read, with its version, stage and definition.

Each rule read comes from the stored output of the exact version pinned in `depends_on` (D-012), so it matches what was published. `combinedSql`, `combinedPy` and `combinedJson` in the rule engine build these on request from `POST /api/rule-versions/closure`. Nothing new is stored. Contest dates stay `:parameters` in SQL, and the template slots `{base_metric}` and `{derived_metric}` still have to be filled before a template rule runs. All 25 example rules' SQL parses as Databricks SQL, every column resolves except the two template slots, and every script is valid Python. None has been run on Databricks yet. Not handled yet: an aggregate whose output column, in lower case, is a Python keyword or one of the script's own names (`start`, `end`, `df`, `params`, `result`) would clash. That was already true of `compiled_pyspark`. In the JSON, `reads_rules` gives each rule's code (RUL-003), but its nested `depends_on` still uses rule UUIDs. Extends D-002.

### D-058 · The Pipeline export also gives the contest as one PySpark script
*18 Nov 2026 · user chose "Contest results" (recommended option)*
The user asked for the Pipeline export as PySpark with every nested rule included. (The export was JSON, not XML.) `GET /api/contests/:id/export.py` now returns one script for a Databricks notebook. The popup shows it first, with the JSON (D-046, unchanged) as a second tab and a Download .py link. `contestPy` in `packages/contest/src/pipeline.ts` builds it from the export document. Per agent it works out:

1. **Segments:** level, agent rule as at the segment's As On Date, and participant list (D-022, D-023, D-027). Lists over 5,000 IDs are read from a file path set at the top.
2. **Derived metrics:** each card's derivation rule with its base metric's attribute, only for agents in the card's segments, with the first card winning where segments overlap (D-028 to D-031).
3. **Common qualifications:** every one covering the agent's segments must be Y, and an empty answer counts as N (D-034).
4. **Milestones:** a route applies to its segments. Its derived metrics are added with empty values as 0 (D-035, D-039), checked by the milestone rule, and need QUALIFIED. The highest milestone assumes priority 1 is the top tier (D-033, open question 12).
5. **Rewards:** milestone reached AND reward rule Y (D-036, D-037). Resolution, caps, recurrence and total rewards are listed in `REWARD_SETTINGS` for the pipeline to apply, not applied (D-040).

One rule can be used several times with different settings, so each rule version the contest uses becomes a Python function. Its body is the stored `compiled_pyspark` of the rule and every rule it reads, unchanged and in stage order. The per-use settings (`as_on_date`, `base_metric`, `derived_metric`, `milestone_value`) are its arguments, and it returns `AGENT_CODE` and `VALUE`. If a function would read one rule at two versions, it raises an error (as in D-057). Gaps in the setup, such as a route with no value or a missing level column, are listed at the top under "To check before running". A rule that uses the As On Date gets an empty date outside a segment's agent rule. Known limit: an aggregate whose lower-case output column is one of the script's own names (`start`, `end`, `sub_start`, `sub_end`, `df`, `as_on`, `base`, `base_metric`, `derived_metric`, `milestone_value`) breaks its function, because Python treats any name assigned in a function as local to all of it. Rule names and other free text only go into comments or escaped strings. Tested by running a test contest on test data with sqlframe on DuckDB, which matched hand-worked results for 5 agents and 15 columns; nothing has been run on Databricks. Supersedes the `pipelinePy` view described in architecture.md.

### D-059 · The catalogue has an AGENT_LEVEL column on the agent facts table
*18 Nov 2026 · user chose "Add it to the catalogue"*
Segments filter on Agent Level (D-022), but no agent table had a level column, so the pipeline script had nothing to filter on. `AGENT_LEVEL` (ENUM, the Agent level list's codes) is now on AGENT_FACT in the example catalogue. Migration `003_agent_level_column.sql` adds it to existing databases where AGENT_FACT exists and has no such column. The script's `AGENT_LEVEL_COLUMN` setting names it, so the data team can point it at the real column. Rules can use it too.

### D-060 · Publishing a rule gives every rule that reads it a new version, and stores the combined code
*18 Nov 2026 · user chose "Auto-republish" and "Move draft contests" (both recommended)*
The user expected that changing Rule 2 would update Rule 1, which reads it. Under D-012 it didn't: Rule 1 kept reading Rule 2's old version until someone republished Rule 1. Now publishing a rule also does the following, all in one transaction:

1. **Rules that read it are republished.** Every rule whose latest version reads an older version of another rule gets a new version reading the latest. This goes all the way down the chain, in stage order, so a rule that reads several updated rules gets one new version, not several. The new version's note says why ("Updated automatically: reads MDRT_FYP v2"). It is made from the rule's latest published definition, so an unpublished draft stays a draft.
2. **Some rules are skipped and reported:** archived rules (D-013), and rules that no longer work with the new versions (for example after an output type change).
3. **Draft contests move** to the latest versions of the rules they use, for the rule published and every rule updated with it. Contests pending approval or approved keep their pins (D-008, D-018), so their results never change without someone acting.
4. **Combined code is stored.** Each version stores `combined_sql` and `combined_pyspark` (migration 004): the rule with everything it reads built in, as shown in the rule editor (D-057). These are rebuilt from the stored compiled code of the pinned versions, and they list the catalogue's agent-level columns, so they are refreshed after any catalogue change. `npm run db:refresh` (a dry run unless `--apply`) brings an existing database up to date.

Published versions still never change. The "unchanged" check now also compares `depends_on`. The publish message lists what was updated, moved and skipped. Tested on a PGlite copy of the example data (a chain, a diamond, a draft, an archived reader, an approved contest, and the unchanged case). Extends D-012; changes D-008 for draft contests.

### D-061 · Rules can say "% of", and compare two formulas in a condition
*19 Nov 2026 · user*
The user's DERIVED_MDRT_FYP formula reads "IF 100% of ytd_fyp_combined + 10% of fyp_ytd_group_insurance + 6% of ytd_fyp_sp ≥ 50% of 398,400 AND 6% of unit trust ≥ 0 THEN … + 6% of unit trust ELSE …". The user wants it stored exactly as written: values mapped to columns, and no number they didn't write. That rules out ×0.1, ×0.06 and 199,200. The engine couldn't express it, so it gains:

1. **A `PERCENT_OF` function:** "10% of FYP Group Insurance". It compiles to `value * percent / 100`, and plain English shows "10% of …".
2. **A `compare` condition node:** a formula on each side, compared as numbers with ≥, >, ≤, <, = or ≠. It works anywhere a condition can go: flags, aggregate filters and If / then. Columns used inside it count as reads, so the rules it reads are pinned (D-012) and built into the combined code (D-057). It is checked like a formula: no empty slots, both sides numbers, and no If / then inside.
3. **The builder:** a "Formula ≥ formula" item next to the connectors drops one into a group.

A calculated rule can't read fact-table columns, so DERIVED_MDRT_FYP reads four General aggregates that just add up each column per agent over the contest period. All the weights and the threshold sit in the one formula. The earlier helpers (RUL-30, RUL-31), which had the weights inside them, were archived. The health check now reports the running commit (`RENDER_GIT_COMMIT`), so a deploy can be confirmed without the demo password.


### D-062 · Rewards are one list for the contest, earned by their reward rule (superseded by D-065)
*27 Nov 2026 · user*
The user's updated Rewards Qualification screen has Reward Definition blocks for milestones and routes only, with a Reward section and "+ New Reward" after them. Rewards aren't specific to a milestone or a Reward Definition block: they are one list for the whole contest (`config.rewards`). Asked whether rewards should belong to each block or to the contest, the user chose the contest.

An agent earns a reward when its reward rule (purpose Reward, Yes / No) is Y. There's no longer a "milestone reached" condition in front of it, so the rule says who qualifies, for example "the highest milestone is TOT". Supersedes D-036 and D-037.

Older contests are moved when they're read: `normaliseConfig` lifts every milestone's rewards into the list, in order, keeping their ids, so the `reward:<id>` rows in `contest_rule` still match. Checked read-only on all 22 production contests: every reward moved, and none was lost or duplicated. A contest is saved in the new shape the next time it's saved. **This changes what existing contests mean:** a reward that used to need its milestone reached now only needs its rule. In MDRT 2026 the three status rewards all use "Highest MDRT Milestone", so an agent whose highest milestone is MDRT now earns all three until they're edited.

The PySpark export lists rewards once (`REWARD1`, `REWARD2`…) and works out `REWARDn_EARNED` from each reward rule. A reward with no rule is never earned and is listed under "To check before running".

### D-063 · Contests from the user stories are loaded by script, starting with PWP 2027 (PWP's rules trimmed by D-064)
*27 Nov 2026 · user asked; Claude chose the story and the reading of its gaps*
The user added six Jira stories to `docs/contests-user-stories` (ARVIJ-221, 222, 223, 225, 2424 and 2425), one contest each, and asked for one to be built end to end with its rules, named so it's clear which contest they belong to. Claude chose **Prudential Wealth Planner (PWP) 2027 (ARVIJ-225)**: it is signed off (20 Nov 2026), isn't another MDRT, and adds a new kind of metric (IPR) and a four-tier ladder.

- **Loader:** `apps/api/src/scripts/contests/pwp-2027.ts` holds the catalogue additions, the 21 rules and the contest. `npm run db:load-contest -- pwp` is a dry run, and `-- --apply` saves it. Anything already there (by table code, column name, output column or bulletin number) is kept, so it can run again. The seed runs it too, so `npm run db:reset` includes PWP. Rules are published through the same `publishRule` the app uses, so `depends_on` and the combined code are stored.
- **Naming:** every rule name and output column starts `PWP_`, using the story's names where it gives them (PWP_ELIGIBLE_TPC_RULE, PWP_IPR_QUALIFICATION_RULE…).
- **Engine limits:** TPC and the two IPRs are split into General aggregates (part A, part B, collected, due), because an aggregate totals one row expression and a calculated rule can't read fact tables. The calculated rules then combine them as the story writes them: part A + LEAST(part B, part A × 0.25), and collected ÷ due × 100 (empty when nothing is due, like NULLIF).
- **IPR rule:** written as the signed-off logic: (rookie or appointed 1 Jan to 30 Sep 2025, and current-year IPR ≥ 90 or first-year IPR ≥ 85) or first-year IPR ≥ 85. It's a Milestone rule so it can be the contest's common qualification as well as part of each tier rule.
- **Tiers and rewards:** four Milestone rules with the story's thresholds (125,000 / 250,000 / 375,000 / 500,000), a General rule for the highest level (Rule 11), and a Reward rule per level, since rewards are earned by their rule (D-062). Priority 1 is Premier, the top tier (D-033, open question 12).
- **Catalogue added:** a PERSISTENCY_FACT table; STATUS and BUSINESSUNITNAME on AGENT_FACT; BUSINESS_TYPE on PRODUCTION_FACT; new values on PRODUCT_NAME, PRODUCT_TYPE and PREMIUM_TYPE; and an "IPR (Persistency)" base metric. The existing AGENT_DIM and AGENT_PERSISTENCY tables have similar columns but join on AGENT_ID (open question 16), so they weren't used.
- **Gaps in the story, read as follows** (open questions 17 and 18): rookies aren't excluded from eligibility, although Rule 1 starts "WHEN ROOKIE_AGENT_FLAG = 'N'", because the IPR rule and the sign-off comments let rookies qualify. AGENT_TIER is the catalogue's AGENT_LEVEL, and PRODUCTION_DATE is BUSINESS_DATE. The contest runs 1 Jan to 31 Dec 2026, visible until 31 Mar 2027.
- **Checked:** DuckDB on the stored combined SQL gave the expected result for the seven IPR scenarios signed off in the story's comments, a 2025-appointed agent, the 25% cap on part B, each tier and three ineligible agents (13 agents).

### D-064 · A reward can pick the milestone that earns it, and PWP uses the screens instead of extra rules (superseded by D-065)
*27 Nov 2026 · user approved Claude's recommendation (with the advisor)*
The user found the first PWP load too cluttered (21 rules) and asked for the best way across all six user stories. None of the stories gives a reward per tier reached: MDRT Series, PRUMDA and PWP give the agent's **highest** tier, and Presidents' Club, Top Achievers and RAAP give rewards to ranked candidates. Under D-062 a reward could only be earned through a reward rule, so PWP needed a highest-level rule and a rule per reward, and its tier rules repeated the eligibility and IPR checks.

- **Reward → Milestone:** each reward card has an optional **Milestone** dropdown listing the contest's milestones (from every Reward Definition). Stored as `reward.milestone_id`. With a milestone, the reward is earned when the agent reaches it; with **Highest Tier Wins**, only when it is the agent's highest milestone in its Reward Definition. The pipeline script applies this one resolution, because it is fully defined by the milestones; the other options are still only listed (D-040).
- **Reward Rule** is now optional when a milestone is picked, as an extra Yes / No condition. A reward needs a milestone, a rule or both.
- **Older contests:** rewards lifted off their milestones by D-062 keep that milestone as `milestone_id`, so contests saved before D-062 (765 MDRT 2026, MDRT_01) behave as they did under D-036 and D-037 again.
- **PWP now has 12 rules, down from 21.** The four tiers are routes on the shared Milestone Threshold Rule (Derived PWP TPC ≥ the route's value), because the segment already requires eligibility and the common qualification already requires the IPR. The four rewards pick their tiers with Highest Tier Wins. The tier, highest-level and per-reward rules were archived. The IPR rule (v2) reads "first-year IPR ≥ 85, or, for rookies and 2025-appointed agents, current-year IPR ≥ 90", which gives the same results as the story without repeating a check.
- **Still to go:** the six helper totals (TPC parts and IPR collected / due) remain until TPC and IPR are read from the metric store, as the client says they will be; the data team has to confirm the metric store's columns and grain first. Rankings and team roll-ups (Presidents' Club, Top Achievers, RAAP) need new rule types.
- The loader republishes a rule only when its SQL or text changed, archives retired rules first (so automatic republishing doesn't touch them), and updates the contest only while it is a Draft and only when it differs.

### D-065 · One reward per contest, and every rule complete
*27 Nov 2026 · user*
The user corrected two things. **A contest has one reward**, after all the Reward Definitions, with no "+ New Reward" (their screenshot): "multiple reward definitions with priority but only one reward". D-062 had read "one list for the contest" as a list. And **every rule must be complete**: its SQL should run as it is and give each agent's answer, with no placeholders like `{derived_metric}` or `:milestone_value` for a contest to fill in.

The stories agree: the reward is one rule that gives each agent's eligible reward (`MDRT_HIGHEST_MILESTONE_RULE` → FINAL_MILESTONE, `PRUMDA_FINAL_RECOGNITION_RULE`, `PWP_HIGHEST_RECOGNITION_RULE` → "Current Eligible Reward"), and the milestone rules are complete (`MDRT_FYP_RULE`: DERIVED_FYP ≥ 398,400).

- `config.reward` is one object; `config.rewards` and the Milestone dropdown (D-064) are gone. Older contests keep their first reward, with its id.
- **Reward rules can give text or Yes / No.** The text is the agent's reward, for example "PREMIER WEALTH PLANNER" or "NOT QUALIFIED". The PySpark script writes it as `ELIGIBLE_REWARD`, for agents in a segment.
- Contests use complete rules: each route has its own tier rule, and the route's Milestone Value is the target shown to agents.
- **PWP:** the story's Rules 7 to 10 (tier rules) and Rule 11 (highest level, now the Reward rule) are back, reading the latest versions. The four per-tier reward rules stay archived. 17 rules in use.
- **765 MDRT 2026:** its nine routes use TOT_FYP_RULE … MDRT_INCOME_RULE, its Derived FYP card uses DERIVED_FYP_RULE, and its reward is MDRT_HIGHEST_MILESTONE_RULE (now a Reward rule, v2). **MDRT_01** gets the same reward rule; its own metric cards still use the Production Rule template (open question 22).
- Contest dates stay as parameters (`:contest_start_date`, D-004), so a rule's SQL still needs the dates set when it runs (open question 23).

Supersedes D-062 and D-064, and the template part of D-034. The template features (D-029 base metric, D-047) still exist in the rule builder (removed by D-066).

### D-066 · No templates: the builder has no placeholders, and every rule is complete
*28 Nov 2026 · user ("Yes, remove them")*
Following D-065, the user agreed to remove templates altogether. A rule's SQL now always runs as it is and gives each agent's answer.

- **Rule builder:** the Base metric, Derived metric and Milestone value placeholders (`$BASE_METRIC`, `$DERIVED_METRIC`, `$MILESTONE_VALUE`) are gone for every purpose. A rule that uses one isn't valid. The compiler and the combined script no longer know them. Published versions never change, so the two old template versions keep the code stored with them.
- **Contests:** a metric card's Derivation Rule works out the metric itself, and a route's Milestone Rule has its threshold built in. The card's **Base Metric** and the route's **Derived Metric Name** and **Milestone Value** stay in the form, as `docs/screens.md` has them, but they only describe the metric and the target shown to agents. They don't change any calculation (open question 24). Several derived metrics on one route are no longer added up by the contest; a rule that needs a total adds it up itself.
- **Pipeline script:** each rule function takes only the As On Date. Cards and routes call their rule as it is. A contest that still pins a template version gets a "to check" note saying it can't run.
- **Production, 28 Nov 2026:** MDRT_01's four metric cards moved from Production Rule v1 to the complete rules MDRT 2026 (765) uses: DERIVED_FYP, DERIVED_FYC, DERIVED_TPC_WITH_REPRICING and DERIVED_TPC_WITHOUT_REPRICING. Its routes already read these (MDRT_FYP_RULE and MDRT_FYC_RULE). Production Rule (RUL-019) and Milestone Threshold Rule (RUL-020) are archived. The seed no longer creates them, nor the unused Highest MDRT Milestone reward rule.

Supersedes D-029, D-035, the placeholder part of D-047 and what was left of D-034's templates. Answers open question 22.

### D-067 · PRUMDA 2027 loaded; MDRT 2026 (765) stands for the 2027 MDRT Series (the 765 part superseded by D-072)
*28 Nov 2026 · user asked for the remaining stories as contests; chose "Use 765 as it is" for ARVIJ-221*
The user asked for the other five user stories to be built as contests.

- **2027 MDRT Series (ARVIJ-221):** its 18 rules are the ones 765 MDRT 2026 already uses. The only real difference is the rookie window (the story's rookies were appointed 1 Oct to 31 Dec 2026; 765's rules use 1 Oct 2025). The user chose to keep 765 as it is, with no new contest or rules.
- **2027 PRUMDA Series (ARVIJ-223), loaded as `PRUMDA_2027` (Draft):** 17 `PRUMDA_` rules, the story's Rules 1 to 17. Leaders qualify on their direct unit (UM1 to GM, IPR ≥ 85) or their group (AM, SAM, GM, IPR ≥ 80), and the Reward rule gives the higher of the two levels: HONORARY, MASTER, PRESTIGE or EXECUTIVE MDA, or NOT QUALIFIED. The contest has two segments, four metric cards, and four milestones with a direct unit route and a group route each.
- **Unit and group figures come from the metric store.** The story marks them "Metric Store Value to be used directly", and the engine can't add up a unit or a group. So four agent-level columns were added to METRIC_STORE: DIRECT_UNIT_TPC, GROUP_TPC, DIRECT_UNIT_IPR and GROUP_IPR (first-year IPR, as the sign-off says). Rules 3 to 6 read them as they are. Their real names and grain need the data team (open question 20).
- **Shared loader:** `apps/api/src/scripts/contests/loader.ts` holds what PWP's module did (catalogue additions, publish only what changed, archive retired rules, add or update the Draft contest). Each contest is a `StoryContest` definition in its own module. `npm run db:load-contest -- prumda` loads PRUMDA; the seed loads both and then rebuilds the combined code, because PRUMDA's new columns change how earlier rules read the agent tables.
- **Checked:** on a copy of production the PWP loader kept all 17 rules, PRUMDA passed the submit checks, its script ran on 15 test leaders (thresholds hit exactly and just missed, an empty IPR, a UM with large group figures, leaders on both tracks, three ineligible), all right, and the Reward rule's stored SQL run on its own gave the same 15 answers.
- **Not built yet:** Presidents' Club (ARVIJ-222), Top Achievers (ARVIJ-2424) and RAAP (ARVIJ-2425) rank candidates and count recruits, which the engine can't do (open question 21).

### D-068 · Two more rule types: Ranking and Team total
*28 Nov 2026 · user chose "Add ranking, then build"; Claude designed it with the advisor*
Presidents' Club (ARVIJ-222), Top Achievers (ARVIJ-2424) and RAAP (ARVIJ-2425) give 10 to 13 award categories each to ranked candidates, and add up unit and group figures or count each recruiter's new agents. 34 of their rules rank and 12 add up a team, which the engine couldn't express (open question 21).

- **Ranking (`RANK`):** each agent's place among the ranked agents: a metric and up to two tie-breaks, each highest or lowest first, optionally within each value of a column such as region. Only agents matching the optional "only rank" filter are ranked; others get no place and don't take one. Ties share a place, so a top 3 can have more than three winners (the stories handle leftover ties offline). Empty values come last, in SQL and PySpark alike. The output is a number. See `docs/rule-definition.md`.
- **Team total (`ROLLUP`):** sum, count, average, lowest or highest of a value over the agents whose leader column (unit leader, AM upline, recruiter) names this agent, with an optional filter. A leader with no team gets no value, not 0.
- **Both read the agent table,** so they can use other rules' outputs, and their partition or grouping column is pinned in `depends_on` like any other field read. Older rule types publish exactly the keys they always did, so no existing hash or stored code changes. PySpark scripts import `Window` only when they contain a ranking.
- **No change to the contest form.** Each award category is its own Reward Definition (D-038): a milestone for the category whose route uses a complete winner rule (place ≤ N among the candidates), with the category's ranking on a metric card so the agent sees their place. The contest keeps its one Reward rule (D-065).
- **Schema:** migration `005_rank_rollup_kinds.sql` widens the `rule.kind` check.
- **Checked:** engine tests for both types, and generated Spark SQL (DuckDB) and PySpark (sqlframe) for a two-region ranking with a candidate filter, a tie on the metric broken by the tie-break, a full tie, a non-candidate with the top value and an empty metric, plus a sum and a count by unit leader. Both engines gave the expected places and totals. The builder was checked in the browser: text columns can't be ranked, and a rule published locally.

### D-069 · Ranking contests list the categories won; Top Achievers 2026 loaded
*28 Nov 2026 · user chose "List of categories won"*
In Top Achievers, RAAP and Presidents' Club one agent can win several award categories. The contest's one Reward rule (D-065) now **lists every category won**, for example "TOP 10 AGENT, TOP 5 ROOKIE AGENT", or gives "NOT A WINNER".

- **Two functions** for it: **Text if Yes** (`IF_YES`: the text when a flag is Y, otherwise nothing) and **Join non-empty** (`JOIN_LIST`: joins two texts with ", ", leaving out empty ones; nest it to list more). Spark SQL `CASE WHEN f = 'Y' THEN t END` and `concat_ws(', ', nullif(a, ''), nullif(b, ''))`.
- **2026 Top Achievers (ARVIJ-2424), loaded as `TA_2026` (Draft):** 60 `TA26_` rules: 7 eligibility, 10 metrics (5 of them team totals by unit leader or AM upline), 4 qualifications, 2 recruiter totals, 12 candidate rules, 12 rankings, 12 winner rules and the Reward rule. Five segments; one Reward Definition per category (12), each a milestone whose route uses the winner rule with the top N as its value; the 12 rankings are metric cards so agents see their place. Reward resolution Add All Rewards, cap 1 per award, total rewards Aggregate.
- **Data assumptions** (open question 20): new agent-level columns UNIT_LEADER_ID, AM_UPLINE_ID, UPLINE_ID (recruiter), DATE_OF_BIRTH, PREVIOUS_AGENT_TIER, POSITION_EFFECTIVE_DATE, REJOIN_AGENT, TOP_5_Y1Y2_WINNER_2025_FLAG and VALIDATED_NEW_AGENT on AGENT_FACT, and FIRST_YEAR_IPR, CURRENT_YEAR_IPR and CASE_COUNT_1800 on METRIC_STORE (PAMB figures). Unit and group IPR are PRUMDA's metric store columns.
- **Checked:** two generated agencies (148 and 160 agents, with exact ties, empty values, rookie and emerging leaders, and multi-category winners) ran through the contest script in sqlframe, against an independent Python reading of the story: every agent's reward text, every category's winner and every rank matched (7,700 checks).
- **Read from the story:** "Rank 1 shall be the Winner" for the single-winner categories; Rule 38's undefined tie-break is the qualified recruits' TPC added up; emerging entrepreneurs are 35 or under at the contest end (age at last birthday); an empty TPC part B counts as 0, because "Smaller of" skips empty values and would otherwise give 125% of part A. **Left out:** Top 5 MDRT Builder (Rules 16, 34 and 39), not signed off and reading another contest's results.

### D-070 · RAAP 2026 loaded, ranked within regions
*28 Nov 2026 · Claude, following D-068 and D-069*
**2026 RAAP (ARVIJ-2425), loaded as `RAAP_2026` (Draft):** 44 `RAAP26_` rules for the seven signed-off categories: Group and Direct Unit Top 3 Agency Manager, Top 3 Unit Manager, Group and Direct Unit Top 3 Recruiter, Top 3 Rookie Agent and Top 10 Wealth Planner. Every category is ranked within each of four regions (Rule 35 maps REGION_CODE, a new AGENT_FACT column; codes it doesn't list are ranked together as "Not mapped"). Same pattern as Top Achievers: five segments, one Reward Definition per category, ranks on metric cards and a Reward rule listing the categories won.

- **Read from the story:** only candidates are ranked, as in the other two ranking stories, although RAAP's wording ranks everyone in the region first (open question 21). GROUP_ELIGIBLE_FLAG is the agency manager flag. Rules 21b and 22 test the group and direct unit IPR. Top 3 Rookie Agent and Top 10 Wealth Planner use the personal IPR qualification only, as the story's note and the 25 Nov 2026 comment say. Personal TPC follows the story's alternate rule (part A alone when part A or B is 0 or less, or B is empty).
- **Left out:** the three Health categories and their rules, not signed off.
- **Checked:** a generated agency of 160 agents across the regions, with negative and empty part B, ran through the contest script against an independent reading of the story: 2,400 checks, none wrong.

### D-071 · Presidents' Club 2027 loaded; PAMB and PBTB figures kept apart
*28 Nov 2026 · Claude, following D-068 and D-069*
**2027 Presidents' Club (ARVIJ-222), loaded as `PC_2027` (Draft):** 59 `PC27_` rules for its 11 categories: Group and Direct Unit Top 2 Agency Manager and Top 2 Unit Manager, each in Insurance and Takaful; Top Recruiter Agency Manager and Unit Manager, each in Insurance and Takaful (one winner each); and Top 8 Agent. Three segments, one Reward Definition per category, ranks on metric cards and a Reward rule listing the categories won.

- **Insurance reads PAMB figures, takaful PBTB, and Top 8 Agent overall figures,** as the sign-off comments say. New metric store columns: takaful TPC parts A and B, PBTB current-year IPR, overall first-year and current-year IPR, PBTB and overall case counts, and PAMB and PBTB direct unit and group IPR. Persistency and case counts come from the metric store as they are, so rules read those columns directly instead of through one-line copy rules, which keeps the rule count down.
- **Top Achievers and RAAP now read the PAMB unit and group IPR columns** (their stories say PAMB IPR), instead of PRUMDA's combined DIRECT_UNIT_IPR and GROUP_IPR. Their two IPR rules were republished, and the rules reading them moved to the new versions automatically (D-060).
- **Shared catalogue columns** live in `apps/api/src/scripts/contests/catalogue.ts`, and each ranking contest lists the ones it reads, so each loads on its own.
- **Read from the story:** Rule 33 groups by AM upline (it says unit leader); Rule 24 counts takaful VNAs; Rule 26 (takaful VNA TPC, undefined) mirrors Rule 25; a VNA belongs to their business unit's entity and must be ACTIVE now ("status as at 31 Jan 2027" isn't available); the direct unit IPR flag Rules 40 to 43 read is direct unit IPR ≥ 85%; personal IPR qualification uses overall IPR; rejoining (Rule 6) is last contracted with PAMB or PRUBSN and reappointed within 18 whole months, with two new AGENT_FACT columns, PREVIOUS_COMPANY and PREVIOUS_TERMINATION_DATE.
- **Checked:** three generated agencies (164 to 183 agents, with both entities, rejoiners, recruiters tied on count, and multi-category winners) ran through the contest script against an independent reading of the story: about 11,750 checks, none wrong. Top Achievers and RAAP were re-run after the IPR change: no differences.

### D-072 · The 2027 MDRT Series is its own contest; its reward needs Minimum TPC
*28 Nov 2026 · user approved fixing the story review's gaps (open question 27)*
The story review found that 765 (MDRT 2026) doesn't match ARVIJ-221: its FYP adds up all production ever and always counts unit trust, its rookie window is a year early, an empty TPC part B gives 125% of part A, and its reward ignores Minimum TPC. 765 stays as the spreadsheet's example contest, unchanged (it is Pending Approval), and the story is loaded as `MDRT_2027` (Draft), "2027 MDRT Series".
- **New rules (MDRT27_):** rookie and non-rookie (the 2026 window), TPC with and without repricing (metric store parts, an empty part B counted as 0), Minimum TPC, the TOT, COT and MDRT FYP milestones, and the Reward rule.
- **Reused as they are:** FYP is RUL-029 MDRT_FYP (DERIVED_MDRT_FYP), which the user built in the app on 19 Nov 2026 from the story's metric store formula with "% of" (unit trust counts only when part A is at least 50% of 398,400), with its four YTD totals over AGENT_PRODUCTION_CONTEST (RUL-032 to RUL-035). FYC, income and their six milestone rules are 765's, which match the story. RUL-034's text picked up the catalogue's corrected label ("TYD" to "YTD"), so it and RUL-029 have a new version each.
- **Reward:** the story's Rule 18 doesn't mention Minimum TPC, but the contest's common qualification is Minimum TPC, so the Reward rule gives NOT QUALIFIED unless Minimum TPC is Y; otherwise TOT, COT or MDRT as written. Without it, an agent who fails the gate would show a milestone they haven't reached. This is Claude's reading, for the business to confirm (open question 28).
- **Still open:** AGENT_PRODUCTION_CONTEST is keyed by AGENT_ID while the engine groups by AGENT_CODE (open question 16), and summing YTD columns over the contest period is only right at one row per agent per period (open question 20). Contest dates are assumed (open question 18). Answers open questions 25 and 26 for this contest; 765 keeps its rules.
- **Checked:** two generated sets of 150 agents (thresholds hit and just missed, part A at exactly 199,200, rows outside the period, rookies at 240,000, an agent who reaches TOT but fails Minimum TPC, agents appointed after both windows) ran through the contest script against an independent reading of the story: 900 checks each, none wrong.

### D-073 · Story contests check Active status, PAMB new agents, and load on their own
*28 Nov 2026 · user approved fixing the story review's gaps (open question 27)*
- **Active:** every eligibility rule in Top Achievers, RAAP and Presidents' Club now also needs STATUS = ACTIVE, as the story comments agreed (pending the data team's check of the field). Team totals still count every agent in the unit or group.
- **PAMB new agents:** the qualified VNA rules in RAAP (Rule 16, asked for in a 25 Nov comment) and Top Achievers (Rule 21, PAMB figures per the 25 Nov comments) need BUSINESSUNITNAME = PAMB.
- **Presidents' Club:** Rule 4 (direct unit leaders, UM1 to GM, active) is built and is the agent rule of a new "Direct Unit Leader" segment, which the direct unit TPC and VNA cards now use. The second Rule 13 (PAMB first-year IPR, the metric store's FIRST_YEAR_IPR) and Rule 14 (PBTB first-year IPR, a new METRIC_STORE column) are built and shown on cards, since no category reads them.
- **Top Achievers Rule 15 is unchanged.** Its expression counts VNA_QUALIFIED_FLAG (Rule 21, with the TPC and IPR minimums) grouped by UPLINE_ID, which is what the contest does. A 25 Nov comment says Rule 15 needs no TPC rule, so the business should confirm which is meant, and the data team what UPLINE_ID holds (open question 28).
- **Loading:** STATUS and BUSINESSUNITNAME, and the IPR base metric, are in the shared `catalogue.ts`, so Presidents' Club and PRUMDA no longer depend on PWP being loaded first.
- **Checked:** the Top Achievers, RAAP and Presidents' Club agencies gained an inactive top agent, an inactive rookie, an inactive busy recruiter and PBTB new agents who meet the TPC and IPR. Six generated agencies (two Top Achievers, one RAAP, three Presidents' Club), about 25,000 checks, none wrong. The same checks on the scripts production gave before this change found 77 (Top Achievers) and 25 (RAAP) wrong, and Presidents' Club had no direct unit segment.

### D-074 · The contest script's result lists every rule's answer (AC5)
*28 Nov 2026 · user approved fixing the story review's gaps (open question 27)*
Each story's AC5 lists output columns, such as IPRs, case counts and candidate flags, that aren't on a card, gate, route or the reward. The contest script now ends with a details step: every rule the contest uses or reads, run once in order, plus the agent-table columns those rules read and the participant's name (AGENT_NAME), joined onto the result. A name already in the result (for example a card called the same as its rule) appears once. A rule that uses the As On Date gets the first segment's. When two versions of one rule are read, the details show the latest and the script says so; the per-rule functions still use the exact versions. No contest field was added.

Compared with each story's AC5 list by meaning (the contests prefix their rule names, and a route's REACHED column is the story's "MDRT Qualification"), every item is in the result except those left out on purpose: RAAP's Health columns and its Rules 23, 24 and 33's wealth planner flag (the 25 Nov comment uses the personal IPR qualification instead), Top Achievers' Top 5 MDRT Builder, and Presidents' Club's PAMB and PBTB Top 8 candidate flags (a sign-off comment made Top 8 one overall category). Every contest's script was also run end to end on small tables shaped like the catalogue.

### D-075 · Top 5 MDRT Builder reads the MDRT Series' rule, not its stored results
*4 Dec 2026 · user approved building it*
The team asked how Top Achievers' Top 5 MDRT Builder (ARVIJ-2424 Rules 16, 34 and 39) can use the MDRT result when both contests run at the same time. The story left it out of sign-off for that reason. It needs no code change: a rule can read any published rule's output (D-012), and the contest script builds in every rule it reads (D-014). So Top Achievers reads the 2027 MDRT Series' Rule 18 (`MDRT27_FINAL_MILESTONE`) directly and works the MDRT status out itself, from the same rules and data. It never waits for the MDRT run, and there's no run order.

- **Rule 16** (`TA26_REGISTERED_MDRT_MEMBER_COUNT`) is a Team total: agents whose final milestone is MDRT, COT or TOT, counted for each `UNIT_LEADER_ID`.
- **Rule 34** (candidate): agency leader eligible, at least 5 members, and the leader's own `MDRT27_MINIMUM_TPC` is Y. That last part is comment 8's "minimum production", which the reply ties to the MDRT contest.
- **Rule 39** (ranking) orders by the count with no tie-break, because the story gives none. Ties share a place. A winner rule takes places 1 to 5, and the Reward rule lists the new category.
- The contest gets a Top 5 MDRT Builder Reward Definition and two metric cards (the count and the rank). It was loaded to production on 4 Dec 2026 while still a Draft. Only Top Achievers changed: four new rules and v11 of `TA26_CATEGORIES_WON_RULE`.

What this ties together: the MDRT Series rules are now pinned by Top Achievers. They can be archived but not deleted (D-013), and a new MDRT version has to be moved across on purpose (D-008). The MDRT rules add up the contest period, which inside Top Achievers means its own dates. The two contests must keep the same period, today 1 Jan to 31 Dec 2026 (open question 18). If the periods ever differ, the choices are the data team writing the MDRT results to a catalogued table and running MDRT first (no app code), or letting a rule run with another contest's dates (a code change). The seed now loads the MDRT Series before Top Achievers. Open question 29 has the readings to confirm.

### D-076 · PAMB and PBTB each get their own PostgreSQL schema, with separate rule libraries (where contests for both live superseded by D-089)
*16 Dec 2026 · user. Agreed as a design, not built yet*
PAMB Malaysia has two businesses, PAMB and PBTB. A contest can be common to both, PAMB only or PBTB only. The configurator's own PostgreSQL database will have two schemas, `pamb` and `pbtb`, with the same tables in each:

- **`pamb`** holds PAMB-only and common contests. **`pbtb`** holds PBTB-only contests.
- **The libraries are separate** (the user chose this over one shared library, which Claude had recommended). Each schema has its own rules, rule versions, catalogue and lists of values, as well as its contests and files. A PBTB contest can't use a PAMB rule, and publishing a rule in one business never touches the other.
- These are schemas in the app's database, not in Databricks.

Claude's proposal for building it, waiting for the user's go-ahead:

- A PAMB / PBTB switch in the header chooses the schema for every screen. In PAMB, the Overview step asks whether the contest is Common or PAMB only (a new field, not in `docs/screens.md`).
- The API keeps one connection pool per schema and picks one for each request. No query names a schema today, so the SQL stays as it is. Setting `search_path` on a session isn't safe over Neon's pooled connection (D-054), so each schema gets its own database role with its own default `search_path`, which also lets the database enforce the separation.
- Migrations run once per schema. The first one moves today's tables from `public` to `pamb`.
- Bulletin numbers stay unique across both (D-020). The API checks the other schema when saving, because PostgreSQL can't enforce it across two schemas.
- The export names the business, and the script keeps only that business's agents. Common contests keep both.

### D-077 · The PAMB and PBTB change goes to production as a design brief, not into this proof of concept (the shared bulletin register superseded by D-089)
*16 Dec 2026 · user; the design direction is Claude's proposal*
This repo is the proof of concept. Production is a separate codebase, split into modules, that Claude hasn't seen. The user asked for a design direction for the developers instead of a build here. It's `docs/handover/PAMB and PBTB design direction.docx`, with the diagram in `docs/diagrams/architecture/08-pamb-pbtb-schemas.drawio`.

- **The business is a tenant:** one codebase, worked out once per request, passed through the modules, and turned into a schema in one database layer.
- **This changes D-076's bulletin number proposal.** A small table in a shared schema, with a unique index, replaces the API checking the other schema, because two saves at once could both pass that check.
- The brief gives six steps, the checks before go-live, the open questions with an assumption for each where one is safe, and a prompt for step 1.

### D-078 · PAMB and PBTB built in the proof of concept, on the `pamb-pbtb` branch (the scope question and register superseded by D-089)
*16 Dec 2026 · user asked for it, to try locally. Changes the "not built here" part of D-077*
`main` was backed up as `backup/main-2026-12-16`, and the work is on `pamb-pbtb`. `main` and the live database are unchanged. It follows D-076 and the brief in D-077:

- **First screen (superseded by D-079):** choose PAMB or PBTB. The choice is the first part of the address (`/pamb/contests`, `/pbtb/rules`), and a switch in the header changes it. Switching loads the other business from the start, and warns first when there are unsaved changes.
- **API:** every module is registered once per business under `/api/pamb` and `/api/pbtb`, and is handed that business's database. There is no default business. `db.ts` is the only file that turns a business into a schema.
- **Who is this contest for?** is a new required question on the Overview step in PAMB: Common or PAMB only. In PBTB it's always PBTB only. It's saved as `contest.scope`.
- **Bulletin numbers** are kept unique by `shared.contest_register`. Triggers on each schema's contest table keep it up to date, so the seed and scripts are covered too.
- **Export:** the JSON and the script name the business and scope. The script keeps only the contest's own agents (`BUSINESSUNITNAME`) for PAMB-only and PBTB contests, once, before anything else. So team totals and ranks only count those agents, which is the assumption in open question 30.
- **PBTB starts** with a copy of PAMB's catalogue and lists, and no rules or contests.
- **An existing database** has to be split on purpose with `npm run db:split` (a dry run, then `-- --apply`). Until then the app refuses to start on it, so this branch can't change the live database by accident.

**Different from the brief:** the businesses don't have their own database logins yet. The schema is a connection option, which keeps the app's requests apart but doesn't stop someone with the login from reading both. It needs Neon's direct connection (D-054), not the pooled one.

**Before this goes to `main`:** Render deploys `main`, so the live database must be backed up and split in the same step.

### D-079 · The app opens in PAMB, and the switch sits by the Contest Setup heading
*16 Dec 2026 · user. Replaces the "First screen" part of D-078*
After trying the branch, the user asked for no choose-a-business page, and for the PAMB / PBTB switch to be by the Contest Setup heading instead of the PRUForce logo.

- **Opens in PAMB.** An address without a business, including links from before the split, opens the same page in PAMB.
- **The switch is only on the Contest Setup list.** Other pages show the business in the breadcrumb, for example "Contest Setup (PBTB) > Rule Library". The Rule Library, rule, Catalogue and Lists of values pages also show it as a tag by the heading, because the user found the breadcrumb too easy to miss. There is no form on the list page, so switching can't lose unsaved changes and the warning was removed.
- **Unchanged:** the business is still the first part of the address and of every API path. The API still has no default business.

The developers' brief (D-077) still describes choosing on the landing page.

### D-080 · "Common" is shown as "PAMB and PBTB", and every contest says who it's for (superseded by D-089)
*16 Dec 2026 · user asked for it to be clear; Claude chose the wording. Changes the labels in D-078, not how contests are stored*
Contests for both businesses are made under PAMB (D-076), so the PAMB switch could make them look like PAMB-only contests. The user wants people to know when a contest is for both.

- **Wording:** the choices are "PAMB and PBTB" and "PAMB only". The word "Common" is gone from the question, the list and the exported script's notes. The saved code is still `COMMON`.
- **On every step** of a contest, a tag by its name says who it's for.
- **On the Contest Setup list,** a line under the heading says which contests are there. Under PBTB it says the ones for both are under PAMB.

PBTB's list still doesn't show the contests for both. The user confirmed this in D-081.

### D-081 · Contests for both are only listed under PAMB
*16 Dec 2026 · user. Superseded by D-082*
Claude suggested also showing them in PBTB's list as view only. The user chose to keep just the note under PBTB's heading. So each list only reads its own schema, and nothing in PBTB reads PAMB's data.

### D-082 · The switch is PAMB, PBTB or Both, and each lists only its own contests (Both as a view superseded by D-089)
*16 Dec 2026 · user asked for a switch instead of a column. Supersedes D-081 and the list parts of D-079 and D-080*
The user wanted to know who a contest is for without opening it, and without another column in the list.

- **Three options** by the Contest Setup heading: PAMB, PBTB and Both. A contest is under exactly one of them, so the **For** column was removed.
- **Both is a view, not a third business.** Those contests are still in the `pamb` schema with PAMB's rules (D-076). The address is `/pamb/contests?for=both`, and the web page filters PAMB's list.
- **New Contest under Both** starts as "PAMB and PBTB". Under PAMB the question is still left for the user, because the app opens in PAMB without them choosing it.
- **Contests with no answer yet** are under PAMB with a "Choose who it's for" tag.
- **Leaving a contest** goes back to the list it's in, and a search that finds nothing under PAMB or Both says if a match is under the other.
- PAMB's Rule Library says contests for both use its rules too. The note under PBTB's heading is gone, because the switch now shows where those contests are.

### D-083 · The developers' brief follows the tried design
*16 Dec 2026 · user asked for it. Updates the brief in D-077*
`docs/handover/PAMB and PBTB design direction.docx` and its diagram now match D-078 to D-082: no landing page, a PAMB / PBTB / Both switch beside the Contest Setup heading, and "PAMB and PBTB" instead of "Common". It also says the proof of concept has a working version to read, and that a paged list should be filtered in the API, not the browser. The six steps are the same.

It adds one question for the client: may someone with PBTB access only open contests for both, which are kept with PAMB's? Until it's answered, the brief assumes not.

### D-084 · PAMB and PBTB are live
*16 Dec 2026 · user asked for the merge and the split*
`pamb-pbtb` was merged into `main` (`c23c8a2`) and the live Neon database was split. The site was down or showing errors for about a minute.

- **Order:** back up, split, then push, so the old build only ran against the split database while Render built the new one. D-078's steps had the push first.
- **Backup:** a full dump at `/Users/fahadcg/Projects/ContestConfigurator-backups/live-before-split-2026-12-16.sql`. It was restored locally and every row matched live. A Neon branch wasn't possible because the project is at its limit of 10.
- **Two things found while rehearsing, both fixed in `db.ts`:** an old build that restarts puts example tables back in `public`, so a database counts as split once `pamb` has its tables; and if only Neon's pooled address is set, the direct one is worked out from it.
- **Going back:** restore the dump and deploy `backup/main-2026-12-16`. Anything saved since would be lost.
- **Left to do in the app:** all 8 live contests need an answer to "Who is this contest for?". 765 is waiting for approval, so it has to be rejected to Draft first.

### D-085 · The same code runs in every market; a settings file lists its businesses (the slug and addresses superseded by D-086)
*16 Dec 2026 · user chose separate deployments (recommended option); design by Claude with its advisor*
The app has to run in other markets too: PLUK has one business and PLAI has two. So PAMB and PBTB can't be written into the code. The addresses didn't need to change, because the business was already a value in them. What was fixed was the list behind them.

- **One deployment and one database per market,** from the same build. `MARKET` names a file in `markets/`, such as `malaysia.json`.
- **Each business has** a code, name, slug (its part of the address), schema, the agent column and value that pick out its agents, and whether it keeps contests for every business. The market also has the time zone, which replaces `APP_TIMEZONE`.
- **The slug and the schema are separate,** so an address never gives away a schema name.
- **The web app asks for the list** (`GET /api/market`) when it loads, so there is no build per market.
- **One business:** the address still has the slug (`/pluk/contests`), so there is one way of routing. The switch, the business labels and the "Who is this contest for?" question don't appear.
- **`scope` is `COMMON` or a business's code,** checked by the API against the settings. Migration 007 replaces the database check that listed PAMB and PBTB.
- **No default market.** The app won't start without `MARKET`, or on a database with a business its settings don't list. Only the demo wrapper (`deploy/server.mjs`) assumes Malaysia, so Render needs no change.
- **Not done:** number and date formats stay NZ English everywhere. A contest for only some of three or more businesses isn't possible.

This changes where the list in D-076 and D-078 lives, not how PAMB and PBTB work.

### D-086 · The business goes in the query string, not the path (superseded by D-087)
*16 Dec 2026 · user's idea, accepted with Claude's changes*
Every page and API address says which business it's for with `?business=`: `/contests?business=pbtb` and `/api/contests?business=pbtb`. Before, it was the first part of the path (`/pbtb/contests`). Both work in any market, but this way the routes are one fixed set, and production can keep the ones it has.

- **Pages:** an address with no business, or one the market doesn't have, goes to the home page in the market's home business. This includes the `/pamb/...` links used since D-079. `links.tsx` adds the business to every link, so it's never dropped.
- **API:** a missing, unknown or repeated business is refused (400). It never uses a default, because a PBTB contest could then be saved as PAMB's with no error.
- **The value is the business's code in lower case,** so the separate slug in D-085 is gone from the settings.
- **The user first suggested keeping the list in the Lists of values.** It stays in the settings file, because those lists are inside each business's schema, and adding a business means creating a schema. The app still loads the list from the API when it starts, as the user described.
- **It's called `business`, not `market`,** because each market has its own deployment.
- **Both** is still a view: `/contests?business=pamb&for=both`.

This replaces the addresses in D-076, D-079 and D-085.

### D-087 · The business is a variable in the route, like the contest id (its place in the address superseded by D-088)
*16 Dec 2026 · user*
The user asked for the business to be a variable in the path, as the contest id is, without the word "business" in the address, so the backend simply reads `request.business`. So the API has one set of routes, `/api/:business/contests/:id`. `/api/pamb/contests/<id>` sets `request.business` to PAMB, and `/api/pluk/contests/<id>` sets it to PLUK in that market. Page addresses match: `/pamb/contests/<id>`.

- **Not the same as before D-086:** the addresses look as they did under D-085, but then the API made a copy of every route for each business when it started. Now each route exists once, and the business is read from the request.
- **In front of `contests`, not after it,** because rules, the catalogue, lists and files need it too.
- **Unknown or missing business:** the API refuses it (404). A page goes to the home page in the home business, as in D-086.
- **Both** is still a view: `/pamb/contests?for=both`.
- **Codes a business can't have:** `API` and `ASSETS`, because the server uses them, as well as `COMMON`.
- **Links saved while D-086 was live** (`/contests/<id>?business=pamb`) go to the home page.

Supersedes D-086. The business's value is still its code in lower case, and the list stays in the settings file.

### D-088 · The business comes after the module's name: /contests/:business/:id
*16 Dec 2026 · user*
The user was concerned that `/pamb/contests` would be a problem where `/contests` is the main route. Claude asked whether anything in production depends on addresses starting with `/contests`, such as a gateway, menu or permission, and the user said yes. So the business moves after the module's name, and stays a variable:

- **API:** `/api/contests/:business/:id`, `/api/rules/:business/:id`, `/api/catalogue/:business`, `/api/lovs/:business`, `/api/files/:business/:id`. The same check sets `request.business`.
- **Pages:** `/contests/pamb`, `/contests/pamb/<id>`, `/rules/pamb/new`. Both is `/contests/pamb?for=both`.
- **Each route names the variable itself,** where D-087 added it once in front of all of them. In the web app `withBusiness` adds it, through `links.tsx` and `apiUrl`.
- **An address with an ID but no business,** such as `/contests/<id>`, is refused by the API, and the app goes to the home page. The same goes for the addresses in D-086 and D-087.
- `API` and `ASSETS` can be business codes again, because the business is never the first part of an address.

Supersedes the order in D-087. The rest of D-087 stays.

### D-089 · Contests for both businesses get their own schema, `pamb_pbtb`, and nothing is shared
*18 Dec 2026 · user. Supersedes where contests for both live (D-076), the scope question (D-078, D-080), Both as a view (D-082), the shared bulletin register (D-077, D-078) and `keeps_common` (D-085)*
The user asked why contests for both were kept in PAMB's schema. Claude had recommended keeping them there, because it needs only one rule library. The user preferred to keep everything apart and leave the tables as they were, and Claude agreed that was better.

- **Every business is its own schema with the same tables:** `pamb` for PAMB only, `pbtb` for PBTB only, and `pamb_pbtb` for both. The user suggested the name "PAMB-PBTB". Claude recommended an underscore, because a hyphen has to be quoted in every SQL statement. Its address is `/contests/pamb_pbtb`, and the switch shows it as **Both** (a new optional `label` setting).
- **No scope.** Who a contest is for is the schema it's in. Migration 008 removes `contest.scope`, and the "Who is this contest for?" question is gone. People pick the business with the switch before creating a contest, and it can't change afterwards.
- **Bulletin numbers are unique within a business only.** The user said PBTB may use the same number as PAMB for its own contest. The index from 002 does this in each schema, so the `shared` schema and its register are gone. Anything downstream has to find a contest by business and bulletin number (open question 32).
- **A market lists only the businesses it has.** Malaysia lists PAMB, PBTB and PAMB_PBTB. PLAI could list two or three, and PLUK one. The business for several businesses is the one with no `agents` setting: its contests cover every agent, as COMMON contests did. Only one business in a market can leave `agents` out.
- **Contests for both have their own rule library, catalogue and lists.** They can't use PAMB's rules, so a rule both need exists twice.
- **Moving the live data:** `npm run db:move-common` moved the contests marked COMMON (MDRT_01, PC_2027, PRUMDA_2027 and PWP_2027) to `pamb_pbtb`. It kept their ids and copied every rule they use or read, with all versions, as well as PAMB's catalogue and lists and the contests' files. The rules stay in PAMB too. Migration 008 won't run while a schema still has COMMON contests, so the mark can't be lost.
- **The export** no longer has `scope`, and `business` says which of the three it is.

The user also asked to update the live site, so they can show the developers how it should look. It went live on 18 Dec 2026 (`ff77812`):

- **Order:** back up, move the contests (`db:move-common`, which leaves the other schemas alone, so the old build kept working), then push. The new build ran 008 when it started. The site was unavailable for about 6 seconds.
- **Backups:** `/Users/fahadcg/Projects/ContestConfigurator-backups/live-before-pamb-pbtb-move-2026-12-18.sql` (going back: restore it and deploy `cbbd10a`) and `live-after-pamb-pbtb-move-2026-12-18.sql`. A copy of the "after" dump matched the rehearsal row for row, and every contest export matched.

