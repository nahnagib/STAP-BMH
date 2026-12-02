-- Reverts 023. Sends are part of the plan's history; the table is dropped only when no send is recorded.
SET search_path TO stap,public;
DO $$BEGIN
 IF EXISTS (SELECT 1 FROM target_send) THEN
  RAISE EXCEPTION 'Sends are recorded. Keep migration 023 (they are part of the plan history).';
 END IF;
END$$;
DROP TABLE target_send;
