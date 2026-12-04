-- People structure by "Reports to" (SPLIT_CLEANUP Part 4, D-147): every person has one manager (reports_to_key);
-- whoever has people reporting to them plans for them. role_title is display text only (Director / Manager / Team
-- Leader / Salesperson); team_label is a grouping label, not a planning level. Filled by the structure import or the
-- Admin's People screen; NULL for people never imported (older plans keep their team structure).
-- Additive and nullable: no existing data changes. Revert: scripts/down/028-reports-to.down.sql
SET search_path TO stap,public;
ALTER TABLE employee ADD COLUMN reports_to_key integer REFERENCES employee(key), ADD COLUMN role_title text, ADD COLUMN is_seller boolean,
 ADD COLUMN team_label text, ADD COLUMN structure_company text, ADD COLUMN structure_segment text, ADD COLUMN structure_updated_at timestamptz;
ALTER TABLE employee ADD CONSTRAINT employee_not_own_manager CHECK (reports_to_key IS NULL OR reports_to_key<>key);
ALTER TABLE employee ADD CONSTRAINT employee_structure_segment CHECK (structure_segment IS NULL OR structure_segment IN ('B2B','B2C'));
CREATE INDEX employee_reports_to ON employee(reports_to_key);
ALTER TABLE import_batch DROP CONSTRAINT IF EXISTS import_batch_kind_check;
ALTER TABLE import_batch ADD CONSTRAINT import_batch_kind_check CHECK (kind IN ('targets_v4','sales_history','sales_daily','sales_monthly_source','people_structure'));
