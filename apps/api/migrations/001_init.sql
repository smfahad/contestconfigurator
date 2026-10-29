-- Catalogue: the tables and columns the rule builder offers. Rules refer to columns by name.
CREATE TABLE catalogue_table (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code          text NOT NULL UNIQUE CHECK (code ~ '^[A-Z][A-Z0-9_]*$'),
  label         text NOT NULL,
  physical_name text NOT NULL,
  grain         text NOT NULL DEFAULT '',
  -- AGENT: one row per agent, joined into the agent table. FACT: many rows per agent, read by aggregates.
  role          text NOT NULL CHECK (role IN ('AGENT', 'FACT')),
  description   text NOT NULL DEFAULT '',
  sort_order    int  NOT NULL DEFAULT 0,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE catalogue_field (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  table_id       uuid NOT NULL REFERENCES catalogue_table (id) ON DELETE CASCADE,
  name           text NOT NULL CHECK (name ~ '^[A-Z][A-Z0-9_]*$'),
  label          text NOT NULL,
  data_type      text NOT NULL CHECK (data_type IN ('STRING', 'NUMBER', 'DATE', 'ENUM')),
  -- ENUM only: [{"value": "Y", "label": "Yes"}, ...]
  allowed_values jsonb NOT NULL DEFAULT '[]',
  description    text NOT NULL DEFAULT '',
  sort_order     int  NOT NULL DEFAULT 0,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (table_id, name)
);

-- Rule library. The row holds the current name and any unpublished draft;
-- every publish adds an immutable rule_version.
CREATE TABLE rule (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  rule_no          serial UNIQUE,
  name             text NOT NULL,
  output_column    text NOT NULL CHECK (output_column ~ '^[A-Z][A-Z0-9_]*$'),
  kind             text NOT NULL CHECK (kind IN ('FLAG', 'AGGREGATE', 'CALC')),
  description      text NOT NULL DEFAULT '',
  draft            jsonb,
  draft_updated_at timestamptz,
  latest_version   int,
  archived_at      timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX rule_name_key ON rule (lower(name));
CREATE UNIQUE INDEX rule_output_column_key ON rule (output_column);

CREATE TABLE rule_version (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  rule_id          uuid NOT NULL REFERENCES rule (id) ON DELETE CASCADE,
  version          int  NOT NULL,
  name             text NOT NULL,
  output_column    text NOT NULL,
  kind             text NOT NULL,
  description      text NOT NULL DEFAULT '',
  output_type      text,
  output_values    jsonb NOT NULL DEFAULT '[]',
  -- The rule definition (see docs/rule-definition.md). The source of truth.
  definition       jsonb NOT NULL,
  -- [{"rule_id", "version", "output_column"}]: the exact versions this one reads
  depends_on       jsonb NOT NULL DEFAULT '[]',
  readable_text    text NOT NULL,
  compiled_sql     text NOT NULL,
  compiled_pyspark text NOT NULL,
  definition_hash  text NOT NULL,
  note             text NOT NULL DEFAULT '',
  published_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (rule_id, version)
);

-- Contests. config holds the contest form fields still to be designed.
CREATE TABLE contest (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code        text NOT NULL UNIQUE,
  name        text NOT NULL,
  description text NOT NULL DEFAULT '',
  start_date  date,
  end_date    date,
  status      text NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'ACTIVE', 'CLOSED')),
  config      jsonb NOT NULL DEFAULT '{}',
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  CHECK (start_date IS NULL OR end_date IS NULL OR end_date >= start_date)
);

-- A contest pins one published version of each rule it uses.
-- usage names the contest form field that picked the rule.
CREATE TABLE contest_rule (
  contest_id      uuid NOT NULL REFERENCES contest (id) ON DELETE CASCADE,
  rule_id         uuid NOT NULL REFERENCES rule (id),
  rule_version_id uuid NOT NULL REFERENCES rule_version (id),
  usage           text NOT NULL DEFAULT 'GENERAL',
  sort_order      int  NOT NULL DEFAULT 0,
  PRIMARY KEY (contest_id, rule_id)
);
CREATE INDEX contest_rule_rule_idx ON contest_rule (rule_id);
