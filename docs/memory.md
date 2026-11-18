# Project memory

What we know so far, kept current. Last updated 29 Oct 2026 (contest wizard built).

## The product

- **Contest Configurator**: users create, edit and delete contests. Each contest's configuration is later read by a **Databricks data pipeline** that produces the contest's output, for example which agents qualify and at what milestone.
- Contests are highly dynamic. The client app is **PRUForce** (Prudential). The user shared the **Contest Setup screens** on 29 Oct 2026. It's a six-step wizard: Overview, Agent Eligibility, Metrics Derivation, Rewards Qualification, Milestones Display, Content. The agreed spec is built up screen by screen in `docs/screens.md`. The data model and hierarchy are still to come.
- The **rule builder** is one piece. It is used as a **form field**: some dropdowns in the contest form will open or link to the rule builder, generate a rule and store a reference to it.
- A **rule library** lets users create, edit and delete rules ahead of time. They can also do this from the contest screen in a popup.
- The aim is a builder that is **easy to use but flexible**. Free text was rejected as too error-prone. Users pick fields, operators and functions (including CASE / If-then), and the result compiles to logic Databricks can run. Rules are stored so the data team can read and run them.

## What exists (29 Oct 2026)

- A working full-stack app in the PRUForce look: React + Fastify + PostgreSQL. The database is the Neon project `rapid-dream-98511756` (branch `production`, D-052). Local PostgreSQL 16 from Homebrew is the offline fallback (Docker was removed from the user's machine on 30 Oct 2026; D-050).
  - **Contest Setup** has status tabs (Draft, Pending Approval, Scheduled, Ongoing, Ended).
  - **The six-step wizard** builds contests to `docs/screens.md`, with submit, approve and reject.
  - **Rule Library** has purposes, drafts, publish, versions, archive and delete. The builder supports template placeholders and submission and as-on dates.
  - **Rule builder** follows the user's Create Rule screen: a Rule Elements palette and a Create Rule Here canvas, with two drag-and-drop modes (Blocks and Chips, D-055). It was committed on 18 Nov 2026 to the `v1` branch. `main` (which Render deploys) has the developer's separate drag-and-drop builder instead (D-056), so the two still need reconciling, including their two D-055 entries.
  - **Admin pages:** Catalogue and Lists of values.
  - **Pipeline export:** one JSON document per contest.
- The example data comes from `docs/reference/Contest Column.xlsx`: 18 MDRT/COT/TOT rules, a five-table catalogue and an "MDRT 2026" contest. **These rules are only examples of what someone built in the form, not fixed business logic** (the user's words). Don't hard-code them anywhere except the seed.
- **Demo hosting:** `deploy/` runs the app on Render (free) with a Neon PostgreSQL database, public for now (D-053); a shared password can be turned on with `DEMO_PASSWORD` (D-051). Setup steps are in `deploy/README.md`. The user's Plesk (Windows, MariaDB and MS SQL only) was ruled out for now.
- `prototype/rule-builder.html` is the earlier clickable prototype, published as a private claude.ai artifact (https://claude.ai/artifact/S3ugLSK76FwKhG3fKkQ3Wm).

## Rule model in one paragraph

There are three rule types:

- **Yes / No flag**: Y when the conditions are true, otherwise N.
- **Aggregated metric**: SUM / COUNT / AVG / MIN / MAX per agent over a fact table, with an optional row filter.
- **Calculated value**: a formula with maths, functions and If / then.

Conditions sit in nested ALL / ANY / NONE groups instead of brackets. The operators offered depend on the field's type, and each formula slot only offers choices of the type it needs. "Is within the contest period" uses the contest's own dates (`:contest_start_date` / `:contest_end_date`), so one rule works for any contest. Rules can read other rules' outputs, and stages (run order) come from those dependencies.

## How the user works

- Wants questions asked **one at a time**.
- NZ English and NZ formats.
- Wants Claude to commit and push as work progresses, and to keep these docs current.
- Their company removed Docker from their Mac, so don't use Docker for this project.
- Works at Custom D. For Custom D or Caitlyn processes, search Notion first.

## Coming next

- All six wizard steps are analysed (29 Oct 2026). Waiting for the user to say proceed. The draft reward option meanings still need their review. Ask questions one at a time for each screen.
- When the user says proceed, build the wizard to `docs/screens.md`. Fields marked "+ Add Rule" in the screens use `RuleField` / the rule builder popup.
