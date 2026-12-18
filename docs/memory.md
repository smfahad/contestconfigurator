# Project memory

What we know so far, kept current. Last updated 18 Dec 2026 (a schema for contests for both).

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
  - **Rule Library** has purposes, drafts, publish, versions, archive and delete. Every rule is complete, with no placeholders (D-066). The builder supports submission and as-on dates.
  - **Admin pages:** Catalogue and Lists of values.
  - **Pipeline export:** a PySpark script and a JSON document per contest (D-058).
  - **One reward per contest**, after the Reward Definition blocks, with no "+ New Reward". Its Reward rule gives each agent's reward, for example their highest milestone (D-065).
- **Contests from user stories:** the client's Jira stories are in `docs/contests-user-stories` (six contests: 2027 MDRT Series, Presidents' Club, PRUMDA, Prudential Wealth Planner, 2026 Top Achievers, 2026 RAAP). The 2027 MDRT Series (ARVIJ-221) is `MDRT_2027` with `MDRT27_` rules plus reused FYP, FYC and income rules (D-072); 765 stays as the spreadsheet example. PWP 2027 (ARVIJ-225) has 17 `PWP_` rules in use (D-063, D-065), in production since 27 Nov 2026. PRUMDA 2027 (ARVIJ-223) has 17 `PRUMDA_` rules, in production since 28 Nov 2026, reading unit and group figures from the metric store (D-067). 2026 Top Achievers (ARVIJ-2424) has 64 `TA26_` rules using the Ranking and Team total rule types (D-068, D-069): one Reward Definition per award category, and a Reward rule listing the categories won. Its Top 5 MDRT Builder (added 4 Dec 2026) reads the 2027 MDRT Series' Rule 18 directly, so it doesn't wait for the MDRT run (D-075). 2026 RAAP (ARVIJ-2425) has 44 `RAAP26_` rules, ranked within four regions (D-070). 2027 Presidents' Club (ARVIJ-222) has 59 `PC27_` rules, keeping PAMB (insurance) and PBTB (takaful) figures apart (D-071). **All six stories are now built** (765 stands for the 2027 MDRT Series). 765 MDRT 2026 stands for the 2027 MDRT Series (ARVIJ-221), by the user's choice. Each is a module in `apps/api/src/scripts/contests/` on the shared `loader.ts`, loaded by `npm run db:load-contest -- pwp|prumda|top-achievers|raap|presidents-club`. **The user wants every rule complete and readable:** its SQL must run as it is and give the answer (no `{derived_metric}` / `:milestone_value` templates), with one complete rule per tier as the stories write them, and no clutter (D-065). Ranking contests use the Ranking and Team total rule types (D-068).
- The example data comes from `docs/reference/Contest Column.xlsx`: 18 MDRT/COT/TOT rules, a five-table catalogue and an "MDRT 2026" contest. **These rules are only examples of what someone built in the form, not fixed business logic** (the user's words). Don't hard-code them anywhere except the seed.
- **Demo hosting:** `deploy/` runs the app on Render (free) with a Neon PostgreSQL database, now behind a shared password (`DEMO_PASSWORD`, D-051; it was public under D-053). Claude doesn't use the password. Setup steps are in `deploy/README.md`. The user's Plesk (Windows, MariaDB and MS SQL only) was ruled out for now.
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

- **Other markets (D-085):** the same code will also run for PLUK (one business) and PLAI (two), each with its own deployment and database. A settings file in `markets/` lists each market's businesses, and nothing in the code names one. The business is a variable in every route, `/api/contests/:business/:id`, as the id is (D-088, the user's choice), so the routes are the same everywhere. It comes after the module's name because production depends on addresses starting with `/contests`. Merged into `main` on 16 Dec 2026, replacing `/pamb/contests` (D-087) and `?business=` (D-086), which were each live for part of that day. PLAI's and PLUK's settings wait on open question 31.
- **PAMB and PBTB (D-076 to D-089):** three PostgreSQL schemas with the same tables and separate rule libraries: `pamb` (PAMB only), `pbtb` (PBTB only) and `pamb_pbtb` (contests for both, shown as Both). Nothing is shared, not even bulletin numbers (D-089, the user's choice). The app opens in PAMB, and a switch by the Contest Setup heading picks PAMB, PBTB or Both. Live on `main` since 16 Dec 2026 (D-084); the third schema since 18 Dec 2026 (D-089). The `v1` branch is from before the split, so it can't use the live database. Production is a separate, modular codebase, and its developers have a brief (D-077). Open question 30 has what is left to settle.
- Answers from the data team and the client on the assumed columns (open question 20), rank population (21), dates (18), and the readings in question 28 (VNA AND/OR, Top Achievers Rule 15, the MDRT reward's Minimum TPC check). The Health categories (RAAP) wait for sign-off. Top 5 MDRT Builder is built (D-075), and its readings wait for the business (question 29).
- Ask the data team about the join key (open question 16) and the metric store columns for TPC and IPR (open question 20).
- Open questions 17 and 18 (PWP rookies and dates) are for the contest team.
- The developer's parallel codebase still needs D-061 (see `docs/handover/port-percent-of-prompt.md` on `v1`) and now D-062's reward shape.
