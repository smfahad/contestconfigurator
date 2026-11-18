-- D-060: each version stores its combined code, with every rule it reads built in (D-057).
-- Generated from the stored compiled code of the pinned versions, so it can be rebuilt any time
-- (npm run db:refresh). Empty until then for versions published before this change.
ALTER TABLE rule_version ADD COLUMN combined_sql text;
ALTER TABLE rule_version ADD COLUMN combined_pyspark text;
