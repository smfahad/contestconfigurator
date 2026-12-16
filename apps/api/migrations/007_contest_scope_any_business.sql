-- D-085: the businesses come from the market's settings, so the database can't list them. The API
-- only saves a scope the contest's business allows (scopeFor); this keeps it a plain code.
ALTER TABLE contest DROP CONSTRAINT contest_scope_check;
ALTER TABLE contest ADD CONSTRAINT contest_scope_check CHECK (scope ~ '^[A-Z][A-Z0-9_]*$');
