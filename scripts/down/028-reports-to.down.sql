-- Reverts 028. Refused while a reporting line or a structure import is stored (never drop entered data).
SET search_path TO stap,public;
DO $$BEGIN
 IF EXISTS (SELECT 1 FROM employee WHERE reports_to_key IS NOT NULL OR structure_updated_at IS NOT NULL)
  OR EXISTS (SELECT 1 FROM import_batch WHERE kind='people_structure') THEN
  RAISE EXCEPTION 'Reporting lines (Reports to) are stored. Keep migration 028 (export them first if you must revert).';
 END IF;
END$$;
ALTER TABLE import_batch DROP CONSTRAINT IF EXISTS import_batch_kind_check;
ALTER TABLE import_batch ADD CONSTRAINT import_batch_kind_check CHECK (kind IN ('targets_v4','sales_history','sales_daily','sales_monthly_source'));
DROP INDEX employee_reports_to;
ALTER TABLE employee DROP CONSTRAINT employee_structure_segment, DROP CONSTRAINT employee_not_own_manager;
ALTER TABLE employee DROP COLUMN reports_to_key, DROP COLUMN role_title, DROP COLUMN is_seller, DROP COLUMN team_label, DROP COLUMN structure_company, DROP COLUMN structure_segment, DROP COLUMN structure_updated_at;
