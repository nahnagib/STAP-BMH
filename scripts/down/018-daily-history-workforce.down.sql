-- Reverts 018. Refuses while daily history is committed or monthly rows are archived: roll the import back first
-- (npm run import:daily -- --rollback <batch>), so no sales history is lost.
SET search_path TO stap,public;
DO $$BEGIN
 IF EXISTS (SELECT 1 FROM actual_salesperson_day) OR EXISTS (SELECT 1 FROM actual_month_archive WHERE restored_at IS NULL) THEN
  RAISE EXCEPTION 'Daily sales history is loaded. Roll the daily import back before reverting migration 018.';
 END IF;
 IF EXISTS (SELECT 1 FROM workforce_member WHERE status='REMOVED') THEN
  RAISE EXCEPTION 'Workforce members are soft-removed. Restore them before reverting migration 018.';
 END IF;
END$$;
ALTER TABLE app_user DROP COLUMN IF EXISTS test_account;
ALTER TABLE workforce_member DROP COLUMN IF EXISTS employment_start_source, DROP COLUMN IF EXISTS status_before_removal,
 DROP COLUMN IF EXISTS removal_reason, DROP COLUMN IF EXISTS removed_by, DROP COLUMN IF EXISTS removed_at;
ALTER TABLE workforce_member DROP CONSTRAINT IF EXISTS workforce_member_status_check;
ALTER TABLE workforce_member ADD CONSTRAINT workforce_member_status_check CHECK (status IN ('ACTIVE','PLANNED','FILLED','CANCELLED','EXCLUDED'));
ALTER TABLE cycle_forecast_line DROP COLUMN IF EXISTS closed_asp_basis, DROP COLUMN IF EXISTS ytd_asp_basis,
 DROP COLUMN IF EXISTS actual_2025_asp_basis, DROP COLUMN IF EXISTS actual_2024_asp_basis;
DROP TABLE IF EXISTS actual_month_archive;
ALTER TABLE actual_salesperson_month DROP COLUMN IF EXISTS covered_through, DROP COLUMN IF EXISTS volume_unknown_value, DROP COLUMN IF EXISTS source;
DROP TABLE IF EXISTS actual_salesperson_day;
DROP TABLE IF EXISTS employee_alias;
ALTER TABLE import_batch DROP COLUMN IF EXISTS rolled_back_by, DROP COLUMN IF EXISTS rolled_back_at;
-- Batches of the daily kind stay as a record; the widened checks are kept while any exists.
DO $$BEGIN
 IF NOT EXISTS (SELECT 1 FROM import_batch WHERE kind='sales_daily' OR state='rolled_back') THEN
  ALTER TABLE import_batch DROP CONSTRAINT IF EXISTS import_batch_state_check;
  ALTER TABLE import_batch ADD CONSTRAINT import_batch_state_check CHECK (state IN ('preview','committed','discarded'));
  ALTER TABLE import_batch DROP CONSTRAINT IF EXISTS import_batch_kind_check;
  ALTER TABLE import_batch ADD CONSTRAINT import_batch_kind_check CHECK (kind IN ('targets_v4','sales_history'));
 END IF;
END$$;
