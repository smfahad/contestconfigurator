# Activity log

One entry per session, newest first.

---

## 29 Oct 2026 (later): screen analysis, Overview and Agent Eligibility

**Asked:** analyse the PRUForce Contest Setup screens one screen at a time, asking questions. **Don't build anything yet.** Most dropdowns are lists of values. The "+ Add Rule" options in dropdowns are where the rule builder links in.

**Done:**
- Analysed the contest list and the Overview and Agent Eligibility steps, and asked the user questions one at a time.
- Wrote the agreed behaviour to `docs/screens.md` and decisions D-016 to D-027.
- Key outcomes:
  - Bulletin Number is the key.
  - Status goes through approval, then follows the dates. One user does everything for now.
  - The submission period and As On Date become new date parameters for rules.
  - Segments are named variables used by later steps, and an agent can be in several.
  - Membership is level AND rule AND CSV.
  - Lists of values live in a table with an admin page.

**Metrics Derivation (same session):**
- Derivation rules are template aggregates with a "Base metric" slot.
- Base metrics are parent + attribute list values, kept independent of the rule.
- A metric is calculated only for its selected segments.
- The same derived name is allowed across cards whose segments don't overlap.
- Rules get a purpose (Eligibility, Derivation, Milestone, Reward).
- Recorded as D-028 to D-032.

**Rewards Qualification (same session):**
- Milestones hold routes and rewards.
- Milestone rules are templates (derived metric and value placeholders).
- Common qualifications are gates.
- Several metrics on a route are summed.
- The reward rule is an extra Yes / No condition.
- A contest can have several Reward Definition blocks.
- Reward options are stored as codes, with draft help text for review.
- Recorded as D-033 to D-040.

**Milestones Display and Content (same session):**
- The preview is read-only, with a "Preview as" segment selector.
- Route labels are generated.
- Create checks every step and submits for approval.
- Files are stored in Postgres.
- Recorded as D-041 to D-044.
- The analysis of all six steps is complete.

**Next:** wait for the user to say proceed, then build to `docs/screens.md`. The draft reward option meanings still need the user's review.

---

## 29 Oct 2026: full app, repo and project memory

**Asked:**
- Ask questions one at a time.
- Make the prototype a full working app where rules can be created, edited and saved, with PostgreSQL in Docker so data persists.
- Set up the GitHub repo in a repo-style layout, move the prototype in, and commit and push as work goes.
- Create Claude's tracking files.
- Add pages to create, edit and delete contests, plus a rule library where rules can be managed, either directly or from the contest screen in a popup.
- Get ready for the contest configurator screens.

**Questions asked (one at a time) and answers:**
- Stack: TypeScript, React + Node.
- Catalogue: seeded in Postgres and editable.
- Versioning: contests pin a published version.
- GitHub: use the SSH key.
- Rule 2: the sheet rules are examples only, not fixed logic.
- Seed: load the examples.

**Done:**
- Made the project folder a clone of `smfahad/contestconfigurator`. Moved `Contest Column.xlsx` to `docs/reference/` and the prototype to `prototype/rule-builder.html`.
- `packages/rule-engine`: ported the prototype's model, validation, plain-English text, Spark SQL and PySpark compilers to TypeScript, with 8 tests. The 18 spreadsheet rules are now seed samples.
- `apps/api`: Fastify API, SQL migration `001_init.sql`, and endpoints for:
  - the catalogue
  - rules (draft, publish, discard, archive, delete, usage)
  - contests (CRUD and pinned rules)
  - the contest pipeline (stages, PySpark and warnings)

  It also has the seed and reset scripts.
- `apps/web`: React app with these pages:
  - Contests: list and form, with a Rules section and a Pipeline view.
  - Rule library: list with filters.
  - Rule editor: the builder ported from the prototype, with Plain English, Stored JSON, Spark SQL, PySpark and Versions tabs.
  - Catalogue: tables, columns and values, plus a function reference.

  `RuleField` is the reusable form field: choose from the library, create in a popup, edit in a popup, or move to the latest version.
- `docker-compose.yml` runs PostgreSQL 16 on port 5433, with the named volume `contest-configurator-pgdata`.
- Wrote `CLAUDE.md` and `docs/` (memory, decisions, open questions, architecture, rule definition, this log).

**Checked in the browser:**
- Edited a rule, saved a draft and published v2.
- The contest kept v1 and offered v2. Moving it to v2 showed the expected version warnings in the pipeline.
- Created a rule in the popup from a contest and added it with "Publish and use". It landed in stage 4.
- Created a rule from the library page; the page moved to the rule's own URL, and deleting it worked.
- The library picker search works, and rules already on the contest are disabled.
- The Catalogue page works.
- API guards: deleting a used rule, renaming a published output, publishing an incomplete rule, a duplicate output, deleting a used column, archiving.
- Data survived a database restart. Found and fixed an API crash when the database restarts (no pool error handler).
- Reset the database to the clean seed afterwards.

**Next:** the user will share the contest configurator high-level screens.

---

## 28 Oct 2026: design and prototype

- Designed a structured rule builder in place of free-text expressions. Explained how it compiles to Databricks and how rules are stored.
- Built a clickable single-file prototype. Added CASE / If-then formulas.
- Analysed `Contest Column.xlsx` (18 rules) and rebuilt the prototype around it. The rules fall into four patterns: flags, SUM aggregates, formulas, and rules reading other rules. Removed the sample-data test panel.
- Published as a private artifact: https://claude.ai/artifact/S3ugLSK76FwKhG3fKkQ3Wm
