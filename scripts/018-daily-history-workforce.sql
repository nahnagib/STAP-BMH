-- Test readiness: daily sales history (with import batches that can be rolled back), employee name aliases, the
-- ASP basis of history with missing volume, soft removal in workforce planning, and test-account flags.
-- Additive: no existing row is changed or dropped. Revert: scripts/down/018-daily-history-workforce.down.sql
SET search_path TO stap,public;

-- ---------------------------------------------------------------- imports
ALTER TABLE import_batch DROP CONSTRAINT IF EXISTS import_batch_kind_check;
ALTER TABLE import_batch ADD CONSTRAINT import_batch_kind_check CHECK (kind IN ('targets_v4','sales_history','sales_daily'));
ALTER TABLE import_batch DROP CONSTRAINT IF EXISTS import_batch_state_check;
ALTER TABLE import_batch ADD CONSTRAINT import_batch_state_check CHECK (state IN ('preview','committed','discarded','rolled_back'));
ALTER TABLE import_batch ADD COLUMN rolled_back_at timestamptz, ADD COLUMN rolled_back_by uuid REFERENCES app_user;

-- Spellings of a name seen in a source file, kept when the display name is normalised (proper case).
CREATE TABLE employee_alias (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 employee_key integer NOT NULL REFERENCES employee, alias text NOT NULL CHECK (alias <> ''),
 source text NOT NULL, import_batch_id uuid REFERENCES import_batch, created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE (employee_key,alias)
);

-- Daily sales per salesperson (net of returns: value and volume may be negative). volume NULL = unknown (D-51).
-- team_key = the team the day is attributed to for team / company-channel history (D-52).
CREATE TABLE actual_salesperson_day (
 sale_date date NOT NULL, employee_key integer NOT NULL REFERENCES employee,
 team_key text NOT NULL REFERENCES sales_team, team_source text NOT NULL,
 value numeric(24,6) NOT NULL, volume numeric(24,6), orders integer CHECK (orders >= 0),
 flags text[] NOT NULL DEFAULT '{}', source_name text,
 import_batch_id uuid NOT NULL REFERENCES import_batch,
 PRIMARY KEY (sale_date,employee_key)
);
CREATE INDEX salesperson_day_batch ON actual_salesperson_day(import_batch_id);
CREATE INDEX salesperson_day_employee ON actual_salesperson_day(employee_key,sale_date);

-- Monthly rows: where they came from, the value whose volume is unknown (ASP basis = revenue − this), and the last
-- day the month's data covers (daily-derived months only).
ALTER TABLE actual_salesperson_month ADD COLUMN source text NOT NULL DEFAULT 'MONTHLY' CHECK (source IN ('MONTHLY','DAILY')),
 ADD COLUMN volume_unknown_value lyd, ADD COLUMN covered_through date;

-- Monthly rows set aside by an import (restored by its rollback). Never deleted.
CREATE TABLE actual_month_archive (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 import_batch_id uuid NOT NULL REFERENCES import_batch, table_name text NOT NULL, row jsonb NOT NULL,
 archived_at timestamptz NOT NULL DEFAULT now(), restored_at timestamptz
);
CREATE INDEX month_archive_batch ON actual_month_archive(import_batch_id);

-- ---------------------------------------------------------------- forecast lines: ASP basis (D-51)
-- Value whose volume is known; NULL = the whole value. ASP = basis ÷ volume.
ALTER TABLE cycle_forecast_line ADD COLUMN actual_2024_asp_basis numeric(24,6), ADD COLUMN actual_2025_asp_basis numeric(24,6),
 ADD COLUMN ytd_asp_basis numeric(24,6), ADD COLUMN closed_asp_basis numeric(24,6);

-- ---------------------------------------------------------------- workforce planning: soft removal, start source
ALTER TABLE workforce_member DROP CONSTRAINT IF EXISTS workforce_member_status_check;
ALTER TABLE workforce_member ADD CONSTRAINT workforce_member_status_check CHECK (status IN ('ACTIVE','PLANNED','FILLED','CANCELLED','EXCLUDED','REMOVED'));
ALTER TABLE workforce_member ADD COLUMN removed_at timestamptz, ADD COLUMN removed_by uuid REFERENCES app_user, ADD COLUMN removal_reason text,
 ADD COLUMN status_before_removal text, ADD COLUMN employment_start_source text;

-- ---------------------------------------------------------------- test accounts
ALTER TABLE app_user ADD COLUMN test_account boolean NOT NULL DEFAULT false;
