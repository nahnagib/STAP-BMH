-- Admin-only structure, People & Teams, the three template uploads (ADMIN_ONLY_STRUCTURE prompt, D-154…D-158).
-- Additive: new nullable columns and new tables; the import kinds list grows; sales_team.region may be empty for
-- teams added from the template (it has no region column). No existing row is changed.
-- Revert: scripts/down/029-admin-structure.down.sql (refused while new data is stored).
SET search_path TO stap,public;

-- People: the login e-mail and the Odoo user ids of the template (text, as typed: "140, 141")
ALTER TABLE employee ADD COLUMN email text, ADD COLUMN odoo_user_ids text;
ALTER TABLE employee ADD CONSTRAINT employee_email_format CHECK (email IS NULL OR email ~ '^\S+@\S+\.\S+$');

-- Teams: valid from (first month), when it was closed, who created it (the Admin page / an upload)
ALTER TABLE sales_team ALTER COLUMN region DROP NOT NULL;
ALTER TABLE sales_team ADD COLUMN valid_from date, ADD COLUMN closed_at timestamptz, ADD COLUMN created_by uuid REFERENCES app_user(id), ADD COLUMN created_source text;

-- A manager's request for a new position in a plan (D-155): it becomes a planned hire only when the Admin approves.
CREATE TABLE hire_request (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 cycle_id uuid NOT NULL REFERENCES planning_cycle(id),
 parent_node_id uuid NOT NULL REFERENCES org_node(id),
 segment_id uuid NOT NULL REFERENCES segment(id),
 details jsonb NOT NULL,
 status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','APPROVED','REJECTED','WITHDRAWN')),
 requested_by uuid NOT NULL REFERENCES app_user(id),
 requested_role text NOT NULL,
 requested_at timestamptz NOT NULL DEFAULT now(),
 decided_by uuid REFERENCES app_user(id),
 decided_at timestamptz,
 decision_comment text,
 workforce_member_id uuid REFERENCES workforce_member(id),
 row_version bigint NOT NULL DEFAULT 1
);
CREATE INDEX hire_request_cycle ON hire_request(cycle_id,status);

-- The uploaded prognosis (D-157): kept next to the calculated one, never over it (rule 6).
CREATE TABLE prognosis_upload_line (
 import_batch_id uuid NOT NULL REFERENCES import_batch(id),
 year integer NOT NULL,
 employee_key integer NOT NULL REFERENCES employee(key),
 company_id uuid NOT NULL REFERENCES company(id),
 segment_id uuid NOT NULL REFERENCES segment(id),
 value numeric(24,6) NOT NULL CHECK (value>=0),
 volume numeric(24,6),
 unit_code text,
 asp numeric(24,6),
 note text,
 row_number integer,
 PRIMARY KEY (import_batch_id,employee_key,company_id,segment_id)
);
CREATE TABLE prognosis_upload_cell (
 import_batch_id uuid NOT NULL REFERENCES import_batch(id),
 year integer NOT NULL,
 company_id uuid NOT NULL REFERENCES company(id),
 segment_id uuid NOT NULL REFERENCES segment(id),
 value numeric(24,6) NOT NULL,
 volume numeric(24,6),
 unit_code text,
 PRIMARY KEY (import_batch_id,company_id,segment_id)
);

ALTER TABLE import_batch DROP CONSTRAINT IF EXISTS import_batch_kind_check;
ALTER TABLE import_batch ADD CONSTRAINT import_batch_kind_check CHECK (kind IN ('targets_v4','sales_history','sales_daily','sales_monthly_source','people_structure','structure_template','prognosis_upload'));
