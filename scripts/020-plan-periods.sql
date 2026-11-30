-- Plans with a period (D-82): several plans per year, each covering a run of months of its planning year (e.g. H1 =
-- Jan–Jun, H2 = Jul–Dec, or the full year). The period is forecast_start_date … forecast_end_date (already there).
-- Active plans never overlap; archived or deleted plans do not count. A plan is archived (read-only, hidden from
-- users) or deleted (hidden, its working data removed; immutable history kept, D-79) — rows are never dropped here.
-- Additive: the existing 2027 cycle becomes the plan "2027" (Jan–Dec). Revert: scripts/down/020-plan-periods.down.sql
SET search_path TO stap,public;
ALTER TABLE planning_cycle DROP CONSTRAINT planning_cycle_planning_year_key;
ALTER TABLE planning_cycle ADD COLUMN name text,
 ADD COLUMN archived_at timestamptz, ADD COLUMN archived_by uuid REFERENCES app_user,
 ADD COLUMN deleted_at timestamptz, ADD COLUMN deleted_by uuid REFERENCES app_user;
UPDATE planning_cycle SET name=planning_year::text WHERE name IS NULL;
ALTER TABLE planning_cycle ALTER COLUMN name SET NOT NULL;
ALTER TABLE planning_cycle ADD CONSTRAINT planning_cycle_name_check CHECK (length(btrim(name)) BETWEEN 1 AND 60);
ALTER TABLE planning_cycle ADD CONSTRAINT planning_cycle_period_check CHECK (
 extract(year FROM forecast_start_date)=planning_year AND extract(year FROM forecast_end_date)=planning_year
 AND extract(day FROM forecast_start_date)=1 AND forecast_end_date=(date_trunc('month',forecast_end_date)+interval '1 month - 1 day')::date);
ALTER TABLE planning_cycle ADD CONSTRAINT planning_cycle_no_overlap EXCLUDE USING gist (daterange(forecast_start_date,forecast_end_date,'[]') WITH &&)
 WHERE (archived_at IS NULL AND deleted_at IS NULL);
CREATE UNIQUE INDEX planning_cycle_name_live ON planning_cycle(lower(btrim(name))) WHERE deleted_at IS NULL;
