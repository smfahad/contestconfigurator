# Contest Configurator

Users build contest configurations here, and a Databricks pipeline runs them. It has three parts:

- **Contests**: create, edit and delete contests, and pick the rules each one uses.
- **Rule library**: build rules with a point-and-click builder (flags, aggregates, formulas, If / then). There's no free-text SQL. Each publish makes an immutable version, and contests pin the version they use.
- **Catalogue**: the tables and columns the builder offers.

Rules are stored as JSON (the source of truth) alongside the Spark SQL, PySpark and plain-English text generated from them. See [docs/rule-definition.md](docs/rule-definition.md).

## Run it

You need Node 22+ and Docker.

```bash
npm install
npm run db:up       # PostgreSQL 16 in Docker on port 5433; data persists in a named volume
npm run db:seed     # example catalogue, 18 rules and an MDRT 2026 contest
npm run dev         # API on http://localhost:3001, app on http://localhost:5173
```

Open http://localhost:5173.

| Command | Does |
|---|---|
| `npm run db:reset` | Wipes the database and loads the example data again |
| `npm run db:down` | Stops PostgreSQL (data is kept; `docker compose down -v` deletes it) |
| `npm test` | Rule engine tests |
| `npm run typecheck` | Type-checks every package |

Settings live in `.env`, copied from `.env.example`.

## Layout

```
packages/rule-engine/   rule format, validation, Spark SQL / PySpark compilers (shared)
apps/api/               Fastify API + PostgreSQL migrations and seed
apps/web/               React app
prototype/              the original single-file prototype
docs/                   architecture, decisions, project memory, reference files
```

More detail is in [docs/architecture.md](docs/architecture.md). Decisions made so far are in [docs/decisions.md](docs/decisions.md).
