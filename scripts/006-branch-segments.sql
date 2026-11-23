-- Branches declare the segments they serve (for example Tripoli: B2B and B2C). Additive only.
BEGIN;
SET search_path TO stap,public;
CREATE TABLE branch_segment (
 branch_id uuid NOT NULL REFERENCES branch, segment_id uuid NOT NULL REFERENCES segment,
 active boolean NOT NULL DEFAULT true, created_at timestamptz NOT NULL DEFAULT now(), row_version bigint NOT NULL DEFAULT 1,
 PRIMARY KEY(branch_id,segment_id)
);
-- A branch can only serve segments its company offers.
CREATE FUNCTION check_branch_segment() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM branch b JOIN company_segment cs ON cs.company_id=b.company_id WHERE b.id=NEW.branch_id AND cs.segment_id=NEW.segment_id)
 THEN RAISE EXCEPTION 'The segment is not configured for this branch''s company'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER branch_segment_company BEFORE INSERT OR UPDATE ON branch_segment FOR EACH ROW EXECUTE FUNCTION check_branch_segment();
-- Existing branches: the segments they already serve through salespeople or Manager roles.
INSERT INTO branch_segment(branch_id,segment_id)
 SELECT branch_id,segment_id FROM planning_assignment
 UNION SELECT branch_id,segment_id FROM role_assignment WHERE role='Sales Manager' AND branch_id IS NOT NULL AND segment_id IS NOT NULL
ON CONFLICT DO NOTHING;
COMMIT;
