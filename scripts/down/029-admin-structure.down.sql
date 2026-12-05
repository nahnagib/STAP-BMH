-- Reverts 029. Refused while data entered through it is stored (never drop entered data).
SET search_path TO stap,public;
DO $$BEGIN
 IF EXISTS (SELECT 1 FROM hire_request) OR EXISTS (SELECT 1 FROM prognosis_upload_line) OR EXISTS (SELECT 1 FROM prognosis_upload_cell)
  OR EXISTS (SELECT 1 FROM import_batch WHERE kind IN ('structure_template','prognosis_upload'))
  OR EXISTS (SELECT 1 FROM employee WHERE email IS NOT NULL OR odoo_user_ids IS NOT NULL)
  OR EXISTS (SELECT 1 FROM sales_team WHERE region IS NULL OR valid_from IS NOT NULL OR closed_at IS NOT NULL OR created_source IS NOT NULL) THEN
  RAISE EXCEPTION 'People & Teams data from migration 029 is stored. Keep migration 029 (export it first if you must revert).';
 END IF;
END$$;
ALTER TABLE import_batch DROP CONSTRAINT IF EXISTS import_batch_kind_check;
ALTER TABLE import_batch ADD CONSTRAINT import_batch_kind_check CHECK (kind IN ('targets_v4','sales_history','sales_daily','sales_monthly_source','people_structure'));
DROP TABLE prognosis_upload_cell;
DROP TABLE prognosis_upload_line;
DROP TABLE hire_request;
ALTER TABLE sales_team DROP COLUMN valid_from, DROP COLUMN closed_at, DROP COLUMN created_by, DROP COLUMN created_source;
ALTER TABLE sales_team ALTER COLUMN region SET NOT NULL;
ALTER TABLE employee DROP CONSTRAINT employee_email_format;
ALTER TABLE employee DROP COLUMN email, DROP COLUMN odoo_user_ids;
