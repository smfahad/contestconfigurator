-- Rules have a purpose; each contest dropdown lists one purpose (D-032)
ALTER TABLE rule ADD COLUMN purpose text NOT NULL DEFAULT 'GENERAL'
  CHECK (purpose IN ('ELIGIBILITY', 'DERIVATION', 'MILESTONE', 'REWARD', 'GENERAL'));
ALTER TABLE rule_version ADD COLUMN purpose text NOT NULL DEFAULT 'GENERAL';

-- Lists of values for the wizard's dropdowns (D-026). Contests store code, never label.
-- attrs holds extras: BASE_METRIC has {"parent", "attribute"}; reward options have {"help"}.
CREATE TABLE lov (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  list_code  text NOT NULL,
  code       text NOT NULL,
  label      text NOT NULL,
  sort_order int  NOT NULL DEFAULT 0,
  active     boolean NOT NULL DEFAULT true,
  attrs      jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (list_code, code)
);

-- Contests follow the wizard (docs/screens.md). Overview fields are columns; the other
-- steps live in config (see packages/contest). Drafts may be incomplete, so checks run on submit.
ALTER TABLE contest RENAME COLUMN code TO bulletin_number;
ALTER TABLE contest DROP CONSTRAINT contest_code_key;
ALTER TABLE contest ALTER COLUMN bulletin_number DROP NOT NULL;
CREATE UNIQUE INDEX contest_bulletin_number_key ON contest (lower(bulletin_number)) WHERE bulletin_number <> '';
ALTER TABLE contest ALTER COLUMN name SET DEFAULT '';
ALTER TABLE contest DROP COLUMN description;
ALTER TABLE contest DROP CONSTRAINT contest_check;
ALTER TABLE contest DROP CONSTRAINT contest_status_check;
UPDATE contest SET status = CASE WHEN status = 'DRAFT' THEN 'DRAFT' ELSE 'APPROVED' END;
-- Scheduled, Ongoing and Ended are worked out from the dates once approved (D-018)
ALTER TABLE contest ADD CONSTRAINT contest_status_check CHECK (status IN ('DRAFT', 'PENDING_APPROVAL', 'APPROVED'));
ALTER TABLE contest
  ADD COLUMN visible_until date,
  ADD COLUMN submission_different boolean,
  ADD COLUMN submission_start_date date,
  ADD COLUMN submission_end_date date,
  ADD COLUMN submitted_at timestamptz,
  ADD COLUMN approved_at timestamptz,
  ADD COLUMN rejection_comment text NOT NULL DEFAULT '';

-- A contest can pin rules in many places, so usage (e.g. "segment:<id>") is part of the key
DROP TABLE contest_rule;
CREATE TABLE contest_rule (
  contest_id      uuid NOT NULL REFERENCES contest (id) ON DELETE CASCADE,
  usage           text NOT NULL,
  rule_id         uuid NOT NULL REFERENCES rule (id),
  rule_version_id uuid NOT NULL REFERENCES rule_version (id),
  PRIMARY KEY (contest_id, usage)
);
CREATE INDEX contest_rule_rule_idx ON contest_rule (rule_id);

-- Uploaded files (D-044): logo, brochure and participant lists. Uploaded before the contest
-- is saved, so they aren't tied to one; contest.config refers to them by id.
CREATE TABLE contest_file (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind       text NOT NULL CHECK (kind IN ('LOGO', 'BROCHURE', 'PARTICIPANTS')),
  name       text NOT NULL,
  mime       text NOT NULL,
  size       int  NOT NULL,
  data       bytea NOT NULL,
  -- PARTICIPANTS only: the parsed agent IDs
  agent_ids  jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
