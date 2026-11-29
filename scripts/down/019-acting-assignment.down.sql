-- Reverts 019. Acting periods are history of who worked a level; the table is dropped only when none exist.
SET search_path TO stap,public;
DO $$BEGIN
 IF EXISTS (SELECT 1 FROM acting_assignment) THEN
  RAISE EXCEPTION 'Acting periods are recorded. Keep migration 019 (they are part of the audit history).';
 END IF;
END$$;
DROP TABLE acting_assignment;
