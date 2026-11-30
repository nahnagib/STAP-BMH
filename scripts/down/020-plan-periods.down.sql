-- Reverts 020 while only one plan per year exists (the unique planning year comes back).
SET search_path TO stap,public;
DO $$BEGIN
 IF EXISTS (SELECT planning_year FROM planning_cycle GROUP BY 1 HAVING count(*)>1) THEN
  RAISE EXCEPTION 'Several plans exist for one year. Keep migration 020.';
 END IF;
END$$;
DROP INDEX planning_cycle_name_live;
ALTER TABLE planning_cycle DROP CONSTRAINT planning_cycle_no_overlap, DROP CONSTRAINT planning_cycle_period_check, DROP CONSTRAINT planning_cycle_name_check;
ALTER TABLE planning_cycle DROP COLUMN deleted_by, DROP COLUMN deleted_at, DROP COLUMN archived_by, DROP COLUMN archived_at, DROP COLUMN name;
ALTER TABLE planning_cycle ADD CONSTRAINT planning_cycle_planning_year_key UNIQUE (planning_year);
