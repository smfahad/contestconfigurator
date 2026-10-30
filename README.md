# Contest Configurator

Users build contest configurations here, and a Databricks pipeline runs them. It has three parts:

- **Contest Setup**: a six-step wizard (Overview, Agent Eligibility, Metrics Derivation, Rewards Qualification, Preview Milestones Display, Content), with draft, approval and date-based status tabs.
- **Rule library**: build rules with a point-and-click builder (flags, aggregates, formulas, If / then). There's no free-text SQL. Each publish makes an immutable version, and contests pin the version they use.
- **Catalogue** and **Lists of values**: the tables, columns and dropdown values the builder and wizard offer.

Rules are stored as JSON (the source of truth) alongside the Spark SQL, PySpark and plain-English text generated from them. See [docs/rule-definition.md](docs/rule-definition.md).

## Run it

You need Node 22+ and Homebrew. `npm run db:up` installs PostgreSQL 16 with Homebrew if it's missing.

```bash
npm install
npm run db:up       # PostgreSQL 16 (Homebrew service) on port 5433, with the app's user and database
npm run db:seed     # example catalogue, lists of values, 21 rules and an MDRT 2026 contest
npm run dev         # API on http://localhost:3001, app on http://localhost:5173
```

Open http://localhost:5173.

| Command | Does |
|---|---|
| `npm run db:reset` | Wipes the database and loads the example data again |
| `npm run db:down` | Stops PostgreSQL (data is kept in `/opt/homebrew/var/postgresql@16`) |
| `npm test` | Rule engine and contest tests |
| `npm run typecheck` | Type-checks every package |

Settings live in `.env`, copied from `.env.example`.

## Layout

```
packages/rule-engine/   rule format, validation, Spark SQL / PySpark compilers (shared)
packages/contest/       contest configuration shape and wizard validation (shared)
apps/api/               Fastify API + PostgreSQL migrations and seed
apps/web/               React app
prototype/              the original single-file prototype
docs/                   architecture, decisions, project memory, reference files
```

More detail is in [docs/architecture.md](docs/architecture.md). Decisions made so far are in [docs/decisions.md](docs/decisions.md).
