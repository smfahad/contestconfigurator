# Data model

How the app stores data in PostgreSQL (30 Oct 2026). The tables come from `apps/api/migrations`. The shape of `contest.config` is defined in `packages/contest`.

![Contest Configurator data model](diagrams/data-model.drawio.png)

The PNG has the diagram embedded, so open it in draw.io (desktop or app.diagrams.net) to edit it.

## Reading it

- **Solid lines** are foreign keys that Postgres enforces. **Dashed lines** are references held in jsonb or by name, which the app checks instead.
- **Catalogue (orange).** `catalogue_table` and `catalogue_field` are the tables and columns the rule builder offers. Rules refer to columns by name inside their definition.
- **Rule library (purple).** A `rule` holds the current name, purpose and any unpublished `draft`. Each publish adds an immutable `rule_version` with the definition (the source of truth), the generated SQL, PySpark and text, and `depends_on`, which pins the exact versions of other rules it reads.
- **Contest (blue).**
  - `contest` holds the Overview step and the approval status. Scheduled, Ongoing and Ended are worked out from the dates, not stored.
  - `contest.config` (jsonb, green) holds the other steps: segments, metrics, gates, reward definitions with milestones, routes and rewards, total rewards, and content.
  - `contest_rule` copies every rule pick in `config` into a row keyed by where it's used (`segment:<id>`, `route:<id>` and so on), so the rule library can see which versions are in use and block deletes.
  - `lov` holds the dropdown values. Contests store the `code`, never the label.
  - `contest_file` holds uploads: the logo, brochure and participant CSVs, with the parsed agent IDs.
- **System (grey).** `schema_migrations` records which migration files have run.

## Why config is jsonb

The wizard's later steps are deeply nested: reward definitions hold milestones, milestones hold routes and rewards, and routes and rewards hold lists of segments and metrics. They change as the screens are refined, and they are always read and saved as one document per contest. Keeping them in `config` means no migration for each screen change. `packages/contest` validates the document, and `contest_rule` keeps the rule links queryable (D-045).
