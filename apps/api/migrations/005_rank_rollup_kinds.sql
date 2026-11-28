-- Two more rule types (D-068): RANK (a place among agents, with tie-breaks) and ROLLUP (a team total for a leader)
ALTER TABLE rule DROP CONSTRAINT rule_kind_check;
ALTER TABLE rule ADD CONSTRAINT rule_kind_check CHECK (kind IN ('FLAG', 'AGGREGATE', 'CALC', 'RANK', 'ROLLUP'));
