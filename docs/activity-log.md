# Activity log

One entry per session, newest first.

---

## 5 Nov 2026: drag-and-drop rule builder (committed to `v1` on 18 Nov 2026)

**Asked:** build the rule builder like the screen shared at the start, and explain why it wasn't drag and drop. Then offer both modes, cover conditions and formulas, and keep it local until the user says to commit.

**Done:**
- Explained that the first reply (28 Oct 2026) deliberately replaced the free chip canvas with a structured builder (D-001), because chips let people build rules that can't run. Admitted it should have been checked explicitly.
- `packages/rule-engine/src/tokens.ts`: chips ↔ rule definition, with a parser that reports problems in plain English on the chip at fault (brackets, operators that don't suit the column type, value types, function parts, CASE structure). Empty slots become empty parts, so drafts still save. Six new tests, including every example rule round-tripping with identical SQL and PySpark.
- Web (`apps/web/src/rule-editor/`):
  - `Palette.tsx` (Rule Elements, as in the screen, plus maths, functions and If / then);
  - `dnd.ts` (drag and drop);
  - `blocks.ts` (what a drop does in Blocks);
  - `Chips.tsx` (the free canvas, with moving and removing chips and inputs inside the value chips);
  - `Builder.tsx` (drop targets on groups, conditions and formula slots);
  - `RuleEditor.tsx` (the screen's layout: Rule Name, Rule Type, Contest Mapping, Input Sources and Rule Description, then the palette and the Create Rule Here canvas with a Blocks / Chips switch).
  Decision D-055.
- Fixed during testing: a fast first dragover arriving before React re-rendered; the palette greying out things that fit elsewhere; chips regenerating with new ids each render; and a click with nothing selected now fills the first empty slot.
- Checked in the browser:
  - real mouse drags and clicks in both modes;
  - errors and blocked saving for an unclosed bracket and a stray column;
  - AND / OR precedence and brackets;
  - Blocks ↔ Chips round trips;
  - an If / then and LEAST ( a , b × 0.25 ) built from chips;
  - the Production aggregate loading as chips with no problems;
  - the editor popup from the contest wizard;
  - a chip-built rule saved, published (correct Spark SQL), then deleted.

**Next:** the user reviews it. Commit and push only when they say so.

---

## 5 Nov 2026: database model as a Word file

**Asked:** a .docx of the data model.

**Done:** added `docs/data-model.docx`, built from `docs/data-model.md`. It's A4, 14 pages, with the ERDs as images, the coloured draw.io overview on a landscape page, and every attribute table and example. It passes the Word format checks and was checked page by page through Word's PDF export. It's a snapshot: if `data-model.md` changes, the .docx needs rebuilding.

**Next:** unchanged. Set up Render (`deploy/README.md`).

---

## 5 Nov 2026: database guide narrowed to the model

**Asked:** no queries in the database guide. Just the model, attributes, relationships, what each table holds and example data.

**Done:** rewrote `docs/data-model.md`. It now has the ERD, a relationships table, and for every table what it holds, its attributes (type, required, description), its relationships and example data from the seed. `contest.config` gets the same treatment. Removed the queries, lifecycles, app-enforced rules, how-to-change and known-gaps sections. Both Mermaid diagrams render.

**Next:** unchanged. Set up Render (`deploy/README.md`).

---

## 4 Nov 2026: database guide for developers

**Asked:** a document on the database model, with an ERD, that developers can use as a guide to the structure.

**Done:** rewrote `docs/data-model.md` as a database guide:
- a Mermaid ERD of all nine tables (GitHub draws it), with foreign keys and JSON links told apart, plus the existing draw.io diagram;
- a reference for every table: columns, keys, what each column means and what the app checks;
- the structure inside `contest.config`, with a diagram and a cut-down MDRT 2026 example;
- rule and contest lifecycles as state diagrams;
- a table of the rules the app enforces rather than the database;
- useful queries, how to make changes, and known gaps.

Checked: every SQL query runs against Neon, all four diagrams render in Mermaid 11, and the claims match the code. That check found that gates use Milestone rules, not Eligibility.

**Next:** unchanged. Set up Render (`deploy/README.md`).

---

## 30 Oct 2026: Pipeline export popup fixed

**Asked:** clicking Pipeline export seemed to do nothing.

**Done:** the popup did open, but about 6,000 px off screen to the right. The backdrop centres popups with CSS grid, and the grid column grew to the width of the longest JSON line (the compiled code). Set `grid-template-columns: minmax(0, 1fr)` on `.modal-backdrop` in `apps/web/src/styles.css`. Checked in the browser: the export popup is centred, long lines scroll inside the code box, Escape closes it, it fills the screen at phone width, and the Delete confirmation still looks right.

**Next:** unchanged. Set up Render (`deploy/README.md`).

---

## 30 Oct 2026: neon deploy

**Asked:** the user signed in to the Neon CLI, so retry `neon deploy`.

**Done:**
- `neon deploy` ran: branch `production` already matched `neon.ts`. It pulled `DATABASE_URL` (now pooled), `DATABASE_URL_UNPOOLED` (direct) and `NEON_BRANCH` into `.env`.
- `migrate()` in `apps/api/src/db.ts` now uses `DATABASE_URL_UNPOOLED` when set, and the app's queries use the pooled `DATABASE_URL` (D-054). Added `DATABASE_URL_UNPOOLED` to `.env.example` and to the Render steps.
- Checked: the type-check passes. All migrations and the seed ran on an empty local database. On Neon, migrations connect to the direct host. The app (health, export, create, upload and delete) works over the pooler host. The Render wrapper runs, with no password.

**Next:** set up Render (`deploy/README.md`).

---

## 30 Oct 2026: demo made public

**Asked:** why is there a demo user and password, and can it be removed? The demo should be public for now.

**Done:** the password was only ever on when `DEMO_PASSWORD` is set, so no code changed. `deploy/README.md` no longer asks for it in the Render setup, and explains how to turn it back on. Decision D-053.

**Next:** unchanged. Run `neon login`, then set up Render.

---

## 30 Oct 2026: app set up on Neon

**Asked:** install the Neon agent skills, then set the app up on Neon (`neon init`, `neon deploy`), wire Postgres in using the skills' advice, and prove it works end to end.

**Done:**
- Installed the Neon CLI (8.14.0) and the Neon agent skills (`.claude/skills/neon*`, `skills-lock.json`).
- `neon init` added `neon.ts` (Postgres only), `@neon/config` and `@neon/env`, and `.neon` to `.gitignore`.
- `neon deploy` couldn't run: the browser sign-in timed out after 60 seconds. The user supplied the connection string instead, which went into `.env` with `sslmode=verify-full`. The local database line is kept as a comment. Decision D-052.
- Loaded the schema and example data into Neon with `npm run db:seed`.
- Checked: `npm run build` and the type-check pass. Against Neon: health, rules, export, contest create, update and delete, and a CSV upload. The rows were confirmed in Neon itself. The Render wrapper also runs against Neon. The test upload was removed afterwards.

**Next:** the user runs `neon login`, then `neon deploy` and `neon env pull` to finish the CLI link. Then create the Render service (`deploy/README.md`).

---

## 30 Oct 2026: free demo hosting

**Asked:** can the app go on Plesk Windows shared hosting (it has MariaDB and MS SQL, no PostgreSQL)? If a rewrite is needed, keep it in a separate folder so the real stack isn't touched. Or suggest a cheap or free host for a demo.

**Done:**
- Explained the Plesk problems: no PostgreSQL, Node under IIS (iisnode), and no sign-in yet. The user chose Render + Neon instead (D-051), so no database rewrite.
- New `deploy/` folder. `deploy/server.mjs` loads the example data on an empty database, starts the API unchanged, serves the built web app, passes `/api` through and can ask for a shared demo password. `deploy/README.md` has the Neon and Render setup steps. Nothing in `apps/` or `packages/` changed.
- Tested locally: the password check, pages, deep links, assets, the API, a CSV upload, and a first start on an empty database (it seeded 21 rules and MDRT 2026).

**Next:** the user creates the Neon and Render accounts and follows `deploy/README.md`.

---

## 30 Oct 2026: data model diagram

**Asked:** draw the data model and ER diagram of how the app stores data in Postgres.

**Done:** added `docs/data-model.md` with an ER diagram (`docs/diagrams/data-model.drawio.png`, editable in draw.io). It shows all eight tables, coloured by area, plus the structure inside `contest.config`. Linked from the architecture doc and CLAUDE.md.

**Next:** unchanged.

---

## 30 Oct 2026: PostgreSQL moved off Docker

**Asked:** Docker was removed by the user's company. Install PostgreSQL directly and set up the database.

**Done:**
- Installed `postgresql@16` with Homebrew. Homebrew didn't create the data folder, so `initdb` was run by hand. The port is set to 5433, and it runs as a Homebrew service that starts at login.
- Created the `contest` user and `contest_configurator` database, so `.env` is unchanged.
- New `scripts/db.sh` behind `npm run db:up` / `db:down`, safe to re-run. Removed `docker-compose.yml`. Decision D-050.
- Ran `npm run db:reset`. The data in the old Docker volume (including the user's "dd" draft) couldn't be recovered, because Docker is gone.
- Checked: health, the contest list, rules, export, creating and deleting a contest, and a CSV upload.

**Next:** unchanged. Waiting on the priority-order answer and the other open questions.

---

## 29 Oct 2026 (late): wizard dropdowns no longer cut off

**Asked:** the Derivation Rule and Agent Level dropdowns were cut off by the card around them, hiding some values.

**Done:**
- Wizard cards no longer clip what's inside them (`overflow: hidden` removed; the card head rounds its own corners).
- `MultiSelect` and `RuleSelect` place their list under the button, or above it when the fixed footer leaves too little room. The list's height is capped to the space available, and it scrolls inside.
- Checked in the browser: Derivation Rule opens above the button near the footer and below it higher up; Agent Level shows all seven values.

**Next:** unchanged. Waiting on the priority-order answer and the other open questions.

---

## 29 Oct 2026 (evening): contest wizard built

**Asked:** "Proceed": build the contest configurator to `docs/screens.md`.

**Done:**
- **Rule engine:**
  - rule purposes (D-032, D-048) and new date options (submission period, as on date);
  - template placeholders: Base metric, Derived metric and Milestone value (D-047);
  - purpose checks on output type;
  - 13 tests.
- **New `packages/contest`:** the contest shape, step validation, route labels, status tabs and participant CSV parsing, with 5 tests (D-045).
- **API:**
  - migration `002_contest_wizard.sql`: rule purpose, `lov`, contest columns, usage-keyed `contest_rule`, `contest_file`;
  - endpoints for lists of values, file upload and download, and the contest wizard (save, submit, approve, reject, delete, export).
- **Seed:**
  - the 7 lists of values;
  - 21 rules: the 18 from the spreadsheet plus Production Rule, Milestone Threshold Rule and Highest MDRT Milestone;
  - MDRT 2026 (bulletin 765) filled in through every step.
- **Web:**
  - PRUForce shell and the Contest Setup list with tabs;
  - the six-step wizard, with the `RuleSelect` dropdown and "+ Add Rule" popup, `MultiSelect` (with All and Select All), `FileDrop` and collapsible cards;
  - Lists of values admin page;
  - purpose on the rule editor and library.
- Removed the old contest page and `RuleField`.

**Checked in the browser:**
- Every step renders like the screenshots.
- The Agent Rule dropdown shows the rule list and + Add Rule. Choosing a specific level clears All, and All clears specific levels.
- CSV upload: a bad ID is rejected with its line number, and a good file loads with the duplicate removed.
- "+ Add Rule" from a metric built a derivation rule with the Base metric placeholder, published it and selected it. **Fixed** a bug where a new aggregate opened without a fact table.
- The preview matches the screenshot (routes, "Not Qualified / MDRT / COT / TOT").
- Status flow: Create submits for approval, Reject goes back to Draft with a banner, then resubmit, then Approve, and the contest shows as Ongoing. **Fixed** the tab opened after Approve.
- Next on an empty contest shows field errors. A duplicate bulletin number is blocked. Save & Exit keeps a partial draft.
- Ran the full test suite, type-check and production build. Reset the database to the clean seed afterwards.

**Next:** user review of the app. Open questions 10 to 14: reward option meanings, the reward type list, priority order, time zone, file clean-up.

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
