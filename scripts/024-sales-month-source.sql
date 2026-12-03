-- Top-down Closed 2026 / Prognosis 2027 (D-105…D-111): the `Sales_Monthly` import format (one row per Year × Month ×
-- Company × Odoo team × Odoo user, from Odoo sale.report — D-109) and the `People` sheet, each loaded as one import
-- batch (kind sales_monthly_source); the latest committed batch is the data version a run reads. Rows of teams that are
-- not B2B/B2C are kept (segment as given) and excluded only in the calculation (D-105). Forecast lines get the
-- top-down category 'T' and the person's ASP 2027 (Volume = Value ÷ ASP, D-111). Additive; nothing existing changes.
-- Revert: scripts/down/024-sales-month-source.down.sql
SET search_path TO stap,public;
ALTER TABLE import_batch DROP CONSTRAINT IF EXISTS import_batch_kind_check;
ALTER TABLE import_batch ADD CONSTRAINT import_batch_kind_check CHECK (kind IN ('targets_v4','sales_history','sales_daily','sales_monthly_source'));
CREATE TABLE sales_month_source (
 import_batch_id uuid NOT NULL REFERENCES import_batch,
 row_no integer NOT NULL,
 year integer NOT NULL CHECK (year BETWEEN 2000 AND 2100), month integer NOT NULL CHECK (month BETWEEN 1 AND 12),
 company_code text NOT NULL, segment text NOT NULL,
 odoo_team_id integer, team_name text, odoo_user_id integer, odoo_user text,
 employee_key integer, salesperson text,
 value numeric(24,6) NOT NULL, volume numeric(24,6),
 PRIMARY KEY (import_batch_id,row_no)
);
CREATE INDEX sales_month_source_batch ON sales_month_source(import_batch_id,year,month);
CREATE TABLE sales_person_source (
 import_batch_id uuid NOT NULL REFERENCES import_batch,
 employee_key integer NOT NULL, name text NOT NULL, company_code text NOT NULL, segment text NOT NULL CHECK (segment IN ('B2B','B2C')),
 team_key text, odoo_user_ids integer[] NOT NULL DEFAULT '{}', joining_date date,
 PRIMARY KEY (import_batch_id,employee_key)
);
ALTER TABLE cycle_forecast_line DROP CONSTRAINT IF EXISTS cycle_forecast_line_category_check;
ALTER TABLE cycle_forecast_line ADD CONSTRAINT cycle_forecast_line_category_check CHECK (category IN ('A','B','C','T'));
ALTER TABLE cycle_forecast_line ADD COLUMN forecast_asp numeric(24,6);
