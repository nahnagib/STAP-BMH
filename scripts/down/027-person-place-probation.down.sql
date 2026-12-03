-- Reverts 027. Refused while any city, country or probation override is stored (never drop entered data).
SET search_path TO stap,public;
DO $$BEGIN
 IF EXISTS (SELECT 1 FROM workforce_member WHERE city IS NOT NULL OR country IS NOT NULL OR probation_end_date IS NOT NULL)
  OR EXISTS (SELECT 1 FROM employee WHERE city IS NOT NULL OR country IS NOT NULL) THEN
  RAISE EXCEPTION 'City, country or probation overrides are stored. Keep migration 027 (export them first if you must revert).';
 END IF;
END$$;
ALTER TABLE workforce_member DROP CONSTRAINT workforce_probation_after_start;
ALTER TABLE workforce_member DROP COLUMN city, DROP COLUMN country, DROP COLUMN probation_end_date;
ALTER TABLE employee DROP COLUMN city, DROP COLUMN country;
