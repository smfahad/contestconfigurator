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

### D-006 · Stack: TypeScript, React + Node (Fastify), PostgreSQL in Docker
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
