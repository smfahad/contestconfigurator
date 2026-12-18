-- D-089: who a contest is for is the business (schema) it's in, so contests don't need a scope,
-- and bulletin numbers only need to be unique within a business (the index from 002 does that).
-- Contests marked COMMON would lose that mark, so this stops until they've been moved to the
-- market's business for contests that cover every business: npm run db:move-common -- --apply
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM contest WHERE scope = 'COMMON') THEN
    RAISE EXCEPTION 'This business has contests for every business. Move them first: npm run db:move-common -- --apply';
  END IF;
END $$;

DROP TRIGGER contest_register ON contest;
DROP FUNCTION sync_contest_register();
ALTER TABLE contest DROP COLUMN scope;
