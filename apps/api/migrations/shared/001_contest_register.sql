-- D-077: one row per contest with a bulletin number, across both businesses. PostgreSQL can't keep
-- a number unique across two schemas, so this table's index does it. Triggers on each schema's
-- contest table (006) keep it up to date in the same transaction as the contest.
CREATE TABLE contest_register (
  contest_id      uuid PRIMARY KEY,
  business        text NOT NULL,
  bulletin_number text NOT NULL
);
CREATE UNIQUE INDEX contest_register_number_key ON contest_register (lower(bulletin_number));
