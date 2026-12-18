# Contest Configurator

Users build contest configurations here. A Databricks data pipeline later reads them and produces each contest's results. The **rule builder** is one part of it: a form field that lets people build rules (flags, aggregates, formulas, If / then) without typing free-text SQL. Contest form dropdowns that need a rule point at the rule library and store a reference to a published rule version.

Read these before starting work. They hold the context from earlier sessions:

@docs/memory.md
@docs/decisions.md
@docs/open-questions.md

The contest screens spec (built up screen by screen) is in `docs/screens.md`. The client's contest user stories (Jira exports) go in `docs/contests-user-stories`; contests built from them are loaded by `apps/api/src/scripts/contests/` (D-063). The session history is in `docs/activity-log.md`. The architecture is in `docs/architecture.md` (database guide and ER diagram in `docs/data-model.md`), and the rule JSON format for the data team is in `docs/rule-definition.md`.

## Keeping the record up to date

These files are the project's memory. Update them as part of the work, not afterwards:

- **docs/activity-log.md**: add an entry for every session (date, what was asked, what changed, what's next). Newest first.
- **docs/decisions.md**: add a numbered entry whenever a design or product decision is made or changed (who decided, why, what it affects). Don't rewrite old entries. Mark them superseded and link the new one.
- **docs/memory.md**: keep it current. It covers what the product is, who is involved, how the user likes to work, and what's coming next. Edit it in place.
- **docs/open-questions.md**: add questions as they come up, and move answered ones to the Answered section with the answer.

## How the user likes to work

- Ask clarifying questions **one at a time**, each with options and a recommendation, rather than a long list.
- Use NZ English and NZ formats: dates like 29 Oct 2026, and NZD.
- Commit and push as work lands (see Git below).
- The contest wizard follows `docs/screens.md`. Don't add contest fields that aren't in the screens or agreed with the user. The data model and hierarchy may still come.

## Stack and layout

npm workspaces monorepo, TypeScript throughout, Node 22.

```
packages/rule-engine/   Rule definition types, validation, Spark SQL and PySpark compilers, samples. No I/O.
packages/contest/       Contest config shape, wizard step validation, route labels, CSV parsing. No I/O.
apps/api/               Fastify API + PostgreSQL (pg). SQL migrations in apps/api/migrations, run on start.
apps/web/               React 18 + Vite + react-router. Proxies /api to the API.
prototype/              The original single-file prototype (reference only).
docs/                   Project memory, decisions, architecture, reference files.
markets/                One settings file per market: its businesses, schemas and time zone. See markets/README.md.
deploy/                 Free demo hosting (Render + Neon): a wrapper that serves the app as one service. See deploy/README.md.
scripts/db.sh           Local PostgreSQL 16 from Homebrew on port 5433 (npm run db:up / db:down).
```

## Commands

```bash
npm install
npm run db:up        # local PostgreSQL 16 from Homebrew (port 5433), only if .env points at it; it normally points at Neon
npm run db:reset     # wipe the database, migrate, and load the example data
npm run db:refresh   # update dependent rules, draft contests and stored combined code (dry run; add -- --apply)
npm run db:load-contest -- pwp   # add a contest built from a user story (mdrt-series, pwp, prumda, top-achievers, raap, presidents-club), with its catalogue and rules (dry run; add --apply)
npm run db:split     # move a database from before D-076 into one schema per business (dry run; -- --apply to save)
npm run dev          # API on :3001 and web on :5173
npm test             # rule engine tests
npm run typecheck
```

`.claude/launch.json` has an `app` config (`npm run dev`, port 5173) for the browser preview.

## Conventions

- **The rule engine is the only place rule logic lives, and `packages/contest` the only place contest validation lives.** The API and the web app use the same packages. Don't duplicate compile or validation logic anywhere else.
- **The rule definition JSON is the source of truth.** `compiled_sql`, `compiled_pyspark` and `readable_text` are generated from it and saved for people to read.
- **Published rule versions never change.** Edits go to the rule's draft, and publishing makes the next version. A published rule's output column is fixed. Publishing a rule gives every rule that reads it a new version automatically, and moves draft contests to it (D-060).
- A rule can only read the outputs of **published** rules. Its `depends_on` pins the exact versions it reads.
- To add a function to the formula picker, add a row to `FUNCS` in `packages/rule-engine/src/registry.ts` and a test.
- **The same code runs in every market, so never name a business in it (D-085).** `MARKET` picks a settings file in `markets/`, which lists the market's businesses (Malaysia's are PAMB, PBTB and PAMB_PBTB for contests for both). Anything that differs by market goes there. Only Malaysia's settings, example data and tests may say PAMB or PBTB.
- **Each business has its own schema (D-076).** It's a variable in every address, after the module's name: `/contests/:business/:id` and `/api/contests/:business/:id` (D-088). A new API route needs `/:business` there too. `apps/api/src/business.ts` checks it once and sets `req.business` and `req.db`, which the handlers use; the API never guesses. Only `apps/api/src/db.ts` turns a business into a schema. In the web app, take `Link` and `useNavigate` from `links.tsx`, never from `react-router-dom`, and API addresses from `apiUrl`. They put the business in, so write `/contests/new`, not `/contests/pamb/new`. Don't name a schema in a query or write "if PBTB" in a module.
- Schema changes go in a new numbered file in `apps/api/migrations/`. They run on every business's schema, so they can't name a business. Nothing is shared between businesses (D-089); `migrations/shared/` is only kept so migration 006 still runs on a new schema. Never edit an applied migration.
- Match the existing style: small modules, few comments that explain *why*, and user-facing text in plain NZ English.

## Git

- Remote: `git@github.com:smfahad/contestconfigurator.git`, branch `main`. Push over SSH: the SSH key is the `smfahad` account. The `gh` CLI on this machine is signed in to a different, suspended account, so don't use `gh` for this repo.
- End commit messages with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
