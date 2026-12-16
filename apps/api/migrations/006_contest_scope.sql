-- D-076: whose agents a contest is for. Existing contests stay empty until someone chooses.
ALTER TABLE contest ADD COLUMN scope text CHECK (scope IN ('COMMON', 'PAMB', 'PBTB'));

-- Keeps shared.contest_register in step (D-077), whatever changes the contest: the app, the seed or a script
CREATE FUNCTION sync_contest_register() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' OR coalesce(NEW.bulletin_number, '') = '' THEN
    DELETE FROM shared.contest_register WHERE contest_id = OLD.id;
  ELSE
    INSERT INTO shared.contest_register (contest_id, business, bulletin_number)
    VALUES (NEW.id, upper(TG_TABLE_SCHEMA), NEW.bulletin_number)
    ON CONFLICT (contest_id) DO UPDATE SET bulletin_number = EXCLUDED.bulletin_number;
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER contest_register AFTER INSERT OR DELETE OR UPDATE OF bulletin_number ON contest
  FOR EACH ROW EXECUTE FUNCTION sync_contest_register();

INSERT INTO shared.contest_register (contest_id, business, bulletin_number)
SELECT id, upper(current_schema()), bulletin_number FROM contest WHERE coalesce(bulletin_number, '') <> '';
