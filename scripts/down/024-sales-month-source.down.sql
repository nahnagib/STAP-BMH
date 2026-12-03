-- Reverts 024. Top-down forecast runs are part of the plan history: refused while any stored line uses them, or while
-- a sales source batch is committed (roll it back first: npm run local:import-prognosis -- rollback <batch>).
SET search_path TO stap,public;
DO $$BEGIN
 IF EXISTS (SELECT 1 FROM cycle_forecast_line WHERE category='T') THEN
  RAISE EXCEPTION 'Top-down forecast runs are stored. Keep migration 024 (runs are part of the plan history).';
 END IF;
 IF EXISTS (SELECT 1 FROM import_batch WHERE kind='sales_monthly_source' AND state='committed') THEN
  RAISE EXCEPTION 'A Sales_Monthly import is committed. Roll it back first.';
 END IF;
END$$;
ALTER TABLE cycle_forecast_line DROP COLUMN forecast_asp;
ALTER TABLE cycle_forecast_line DROP CONSTRAINT cycle_forecast_line_category_check;
ALTER TABLE cycle_forecast_line ADD CONSTRAINT cycle_forecast_line_category_check CHECK (category IN ('A','B','C'));
DROP TABLE sales_person_source;
DROP TABLE sales_month_source;
DELETE FROM import_batch WHERE kind='sales_monthly_source';
ALTER TABLE import_batch DROP CONSTRAINT import_batch_kind_check;
ALTER TABLE import_batch ADD CONSTRAINT import_batch_kind_check CHECK (kind IN ('targets_v4','sales_history','sales_daily'));
