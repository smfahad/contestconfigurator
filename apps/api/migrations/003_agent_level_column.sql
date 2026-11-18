-- D-058: segments filter on Agent Level, so the agent facts table gets an AGENT_LEVEL column in
-- the catalogue. It holds the codes from the Agent level list. Added only where the table exists
-- and has no such column, so an edited catalogue is left alone. A new database gets it from the seed.
INSERT INTO catalogue_field (table_id, name, label, data_type, allowed_values, description, sort_order)
SELECT t.id, 'AGENT_LEVEL', 'Agent level', 'ENUM',
  '[{"value":"UM1","label":"UM1"},{"value":"UM2","label":"UM2"},{"value":"AM","label":"AM"},{"value":"SAM","label":"SAM"},{"value":"AGENT","label":"Agent"},{"value":"GM","label":"GM"}]'::jsonb,
  'Codes from the Agent level list. Segments filter on it.',
  coalesce((SELECT max(f.sort_order) + 1 FROM catalogue_field f WHERE f.table_id = t.id), 0)
FROM catalogue_table t
WHERE t.code = 'AGENT_FACT'
  AND NOT EXISTS (SELECT 1 FROM catalogue_field f WHERE f.table_id = t.id AND f.name = 'AGENT_LEVEL');
