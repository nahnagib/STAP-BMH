-- Rebuild to the real 2026 structure, part 2: organisation, the additive target lines, the 2027 cascade,
-- turnover, actuals, forecasts and imports.
-- Golden rule: target_line is the ONLY table whose money adds up (month x seat x salesperson). Every
-- team, manager, segment, company and group figure is a view over it; no total is stored anywhere.
SET search_path TO stap,public;
CREATE EXTENSION IF NOT EXISTS btree_gist;

-- ---------------------------------------------------------------- organisation
ALTER TABLE company ADD COLUMN source_key integer UNIQUE;   -- CompanyKey in the workbook (Majaal 1, Tika 3)
UPDATE company SET source_key=1 WHERE code='MAJAAL';
UPDATE company SET source_key=3 WHERE code='TIKA';
-- Selling segments only (B2B, B2C). Backoffice and Inter Company are not part of STAP.
ALTER TABLE segment ADD CONSTRAINT selling_segment CHECK (code IN ('B2B','B2C'));

CREATE TABLE region (code text PRIMARY KEY CHECK (code IN ('East','West','Central')), sort_order integer NOT NULL);
INSERT INTO region VALUES ('East',1),('West',2),('Central',3);

CREATE TABLE sales_team (
 key text PRIMARY KEY CHECK (key ~ '^(MJ|TK)-[A-Z]+-[A-Z0-9-]+$'),
 name text NOT NULL, display_name text NOT NULL,
 company_id uuid NOT NULL REFERENCES company, segment_id uuid NOT NULL REFERENCES segment,
 region text NOT NULL REFERENCES region, city text CHECK (city = btrim(city) AND city <> ''),
 active boolean NOT NULL DEFAULT true, notes text,
 created_at timestamptz NOT NULL DEFAULT now(), row_version bigint NOT NULL DEFAULT 1
);

CREATE TABLE employee (
 key integer PRIMARY KEY CHECK (key > 0 AND key < 9000),   -- 9000+ were workbook placeholders for vacant seats
 name text NOT NULL,
 primary_role text NOT NULL CHECK (primary_role IN ('Salesperson','Teamleader','SalesManager','Director')),
 status text NOT NULL CHECK (status IN ('Active','Left','Inactive','Unknown')),
 hire_date date, leave_date date, notes text,
 row_version bigint NOT NULL DEFAULT 1,
 CHECK (leave_date IS NULL OR hire_date IS NULL OR leave_date >= hire_date)
);
CREATE TABLE employee_rank (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 employee_key integer NOT NULL REFERENCES employee ON DELETE CASCADE,
 rank text NOT NULL CHECK (rank IN ('Junior','Mid','Senior','Lead')),
 valid_from date NOT NULL, valid_to date NOT NULL DEFAULT '2099-12-31', notes text,
 CHECK (valid_to >= valid_from),
 EXCLUDE USING gist (employee_key WITH =, daterange(valid_from,valid_to,'[]') WITH &&)
);
-- A seat is the planned position that owns a monthly target; people occupy it for date ranges.
CREATE TABLE seat (
 key text PRIMARY KEY, team_key text NOT NULL REFERENCES sales_team,
 origin text NOT NULL DEFAULT 'Planned' CHECK (origin IN ('Planned','NewSeat','Transfer','Handover','Plan')),
 notes text, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX seat_team ON seat(team_key);
CREATE TABLE team_leader (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 team_key text NOT NULL REFERENCES sales_team, employee_key integer NOT NULL REFERENCES employee,
 valid_from date NOT NULL, valid_to date NOT NULL DEFAULT '2099-12-31',
 CHECK (valid_to >= valid_from),
 EXCLUDE USING gist (team_key WITH =, daterange(valid_from,valid_to,'[]') WITH &&)
);
-- Rule-based manager scope: a new team with the same company, segment and region falls under the manager
-- automatically. region NULL = any region. Exactly one rule may cover a team on a date (checked in code
-- and by the view below, which prefers a region-specific rule over an any-region rule).
CREATE TABLE manager_scope_rule (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 employee_key integer NOT NULL REFERENCES employee,
 company_id uuid NOT NULL REFERENCES company, segment_id uuid NOT NULL REFERENCES segment, region text REFERENCES region,
 valid_from date NOT NULL, valid_to date NOT NULL DEFAULT '2099-12-31',
 CHECK (valid_to >= valid_from),
 EXCLUDE USING gist (company_id WITH =, segment_id WITH =, (coalesce(region,'*')) WITH =, daterange(valid_from,valid_to,'[]') WITH &&)
);
CREATE TABLE director_scope (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 employee_key integer NOT NULL REFERENCES employee, segment_id uuid NOT NULL REFERENCES segment,
 valid_from date NOT NULL, valid_to date NOT NULL DEFAULT '2099-12-31',
 CHECK (valid_to >= valid_from),
 EXCLUDE USING gist (segment_id WITH =, daterange(valid_from,valid_to,'[]') WITH &&)
);

-- ---------------------------------------------------------------- accounts
ALTER TABLE role_assignment ADD CONSTRAINT role_employee FOREIGN KEY (employee_key) REFERENCES employee;
CREATE UNIQUE INDEX one_login_per_employee ON role_assignment(employee_key,role) WHERE active AND employee_key IS NOT NULL;

-- ---------------------------------------------------------------- imports
CREATE TABLE import_batch (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 kind text NOT NULL CHECK (kind IN ('targets_v4','sales_history')),
 file_name text NOT NULL, file_sha256 text NOT NULL,
 state text NOT NULL DEFAULT 'preview' CHECK (state IN ('preview','committed','discarded')),
 summary jsonb NOT NULL DEFAULT '{}'::jsonb,
 created_by uuid REFERENCES app_user, created_at timestamptz NOT NULL DEFAULT now(), committed_at timestamptz
);
CREATE TABLE import_row_issue (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 batch_id uuid NOT NULL REFERENCES import_batch ON DELETE CASCADE,
 sheet text NOT NULL, row_number integer, field text,
 severity text NOT NULL CHECK (severity IN ('error','warning','info')), message text NOT NULL
);
CREATE INDEX issue_batch ON import_row_issue(batch_id);
CREATE TABLE import_check_result (
 batch_id uuid NOT NULL REFERENCES import_batch ON DELETE CASCADE,
 year integer NOT NULL, month integer NOT NULL CHECK (month BETWEEN 1 AND 12),
 salesperson_total lyd NOT NULL, team_total lyd NOT NULL, manager_total lyd NOT NULL,
 director_total lyd NOT NULL, workbook_director lyd, workbook_checks lyd,
 status text NOT NULL CHECK (status IN ('OK','CHECK')), details jsonb NOT NULL DEFAULT '{}'::jsonb,
 PRIMARY KEY (batch_id,year,month)
);

-- ---------------------------------------------------------------- the additive money
CREATE TABLE target_year (
 year integer PRIMARY KEY CHECK (year BETWEEN 2020 AND 2100),
 kind text NOT NULL CHECK (kind IN ('history','planning')),
 locked boolean NOT NULL DEFAULT false
);
INSERT INTO target_year VALUES (2025,'history',true),(2026,'history',true),(2027,'planning',false);
CREATE TABLE target_line (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 year integer NOT NULL REFERENCES target_year, month integer NOT NULL CHECK (month BETWEEN 1 AND 12),
 seat_key text NOT NULL REFERENCES seat,
 employee_key integer REFERENCES employee,   -- NULL = vacant seat month (the leaders carry it)
 assignment_type text NOT NULL CHECK (assignment_type IN ('Planned','Replacement','Transfer-In','NewSeat','Vacant')),
 revenue lyd NOT NULL, volume numeric(20,6) CHECK (volume IS NULL OR volume >= 0), asp_ly numeric(20,6),
 channel text, source text NOT NULL CHECK (source IN ('import','turnover','plan')),
 import_batch_id uuid REFERENCES import_batch, updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE (seat_key,year,month),
 CHECK ((assignment_type='Vacant') = (employee_key IS NULL))
);
CREATE INDEX target_line_month ON target_line(year,month);
CREATE INDEX target_line_employee ON target_line(employee_key,year,month);
-- Locked years change only inside a turnover or import transaction (SET LOCAL stap.history_write='on').
CREATE FUNCTION protect_locked_year() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE y integer;
BEGIN
 FOR y IN SELECT DISTINCT x FROM unnest(ARRAY[CASE WHEN TG_OP<>'INSERT' THEN OLD.year END, CASE WHEN TG_OP<>'DELETE' THEN NEW.year END]) x WHERE x IS NOT NULL LOOP
  IF (SELECT locked FROM target_year WHERE year=y) AND coalesce(current_setting('stap.history_write',true),'')<>'on' THEN
   RAISE EXCEPTION 'Targets for % are locked history. Only turnover events can change them.', y;
  END IF;
 END LOOP;
 RETURN CASE WHEN TG_OP='DELETE' THEN OLD ELSE NEW END;
END $$;
CREATE TRIGGER locked_year BEFORE INSERT OR UPDATE OR DELETE ON target_line FOR EACH ROW EXECUTE FUNCTION protect_locked_year();

-- One row per target line with its organisation as of that month. Every total is a SUM over this view.
CREATE VIEW target_line_view AS
SELECT l.*, make_date(l.year,l.month,1) month_start, s.team_key, t.name team_name, t.display_name team_display,
 t.company_id, c.name company_name, t.segment_id, g.code segment_code, t.region, t.city,
 e.name employee_name,
 (SELECT r.rank FROM employee_rank r WHERE r.employee_key=l.employee_key AND make_date(l.year,l.month,1) BETWEEN r.valid_from AND r.valid_to) employee_rank,
 (SELECT x.employee_key FROM team_leader x WHERE x.team_key=s.team_key AND make_date(l.year,l.month,1) BETWEEN x.valid_from AND x.valid_to) team_leader_key,
 (SELECT m.employee_key FROM manager_scope_rule m WHERE m.company_id=t.company_id AND m.segment_id=t.segment_id AND (m.region=t.region OR m.region IS NULL)
   AND make_date(l.year,l.month,1) BETWEEN m.valid_from AND m.valid_to ORDER BY (m.region IS NULL) LIMIT 1) sales_manager_key,
 (SELECT d.employee_key FROM director_scope d WHERE d.segment_id=t.segment_id AND make_date(l.year,l.month,1) BETWEEN d.valid_from AND d.valid_to) director_key,
 CASE WHEN l.volume>0 THEN round(l.revenue/l.volume,6) END asp
FROM target_line l JOIN seat s ON s.key=l.seat_key JOIN sales_team t ON t.key=s.team_key
JOIN company c ON c.id=t.company_id JOIN segment g ON g.id=t.segment_id LEFT JOIN employee e ON e.key=l.employee_key;

CREATE VIEW team_month_total AS
SELECT year,month,team_key,company_id,segment_id,region,sum(revenue)::lyd revenue,sum(volume) volume,
 CASE WHEN sum(volume)>0 THEN round(sum(revenue)/sum(volume),6) END asp,count(*) seats,count(*) FILTER (WHERE employee_key IS NULL) vacant_seats
FROM target_line_view GROUP BY year,month,team_key,company_id,segment_id,region;
CREATE VIEW manager_month_total AS
SELECT year,month,segment_id,sales_manager_key,sum(revenue)::lyd revenue,sum(volume) volume
FROM target_line_view GROUP BY year,month,segment_id,sales_manager_key;   -- NULL manager = segment-NoSalesManager
CREATE VIEW director_month_total AS
SELECT year,month,segment_id,director_key,sum(revenue)::lyd revenue,sum(volume) volume
FROM target_line_view GROUP BY year,month,segment_id,director_key;
CREATE VIEW company_segment_month_total AS
SELECT year,month,company_id,segment_id,sum(revenue)::lyd revenue,sum(volume) volume FROM target_line_view GROUP BY year,month,company_id,segment_id;
CREATE VIEW group_month_total AS
SELECT year,month,sum(revenue)::lyd revenue,sum(volume) volume FROM target_line GROUP BY year,month;

-- ---------------------------------------------------------------- turnover
CREATE TABLE turnover_event (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 source_event_id integer UNIQUE,   -- EventID in the workbook's Turnover_Log
 event_type text NOT NULL CHECK (event_type IN ('Resign','Replace','Transfer','NewSeat','RankChange','RemovePlaceholder','Handover')),
 effective_month text NOT NULL CHECK (effective_month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
 salesperson_keys integer[] NOT NULL DEFAULT '{}', person_name text, replaces_key integer,
 seat_keys text[] NOT NULL DEFAULT '{}', new_team_key text REFERENCES sales_team,
 new_rank text CHECK (new_rank IS NULL OR new_rank IN ('Junior','Mid','Senior','Lead')),
 annual_target lyd, leaver_achieved lyd, seat_annual lyd, notes text,
 applied_at timestamptz, applied_by uuid REFERENCES app_user,
 source text NOT NULL CHECK (source IN ('import','app')), result jsonb NOT NULL DEFAULT '{}'::jsonb,
 created_at timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------- the 2027 cascade
CREATE TABLE planning_rule (key text PRIMARY KEY, value jsonb NOT NULL, row_version bigint NOT NULL DEFAULT 1);
INSERT INTO planning_rule VALUES
 ('tolerance_lyd','1000'::jsonb,1),
 ('rank_weights','{"Junior":1,"Mid":1,"Senior":1,"Lead":1}'::jsonb,1),
 ('suggest_default','"last_year_seat_plan"'::jsonb,1);
CREATE TABLE plan (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 year integer NOT NULL REFERENCES target_year,
 stage text NOT NULL DEFAULT 'building' CHECK (stage IN ('building','admin','CCO','CFO','CEO','approved')),
 created_by uuid REFERENCES app_user, created_at timestamptz NOT NULL DEFAULT now(), approved_at timestamptz,
 row_version bigint NOT NULL DEFAULT 1
);
CREATE UNIQUE INDEX one_plan_per_year ON plan(year);
-- One node per accountability level. A node receives an amount from its parent (plan_assignment) and splits
-- it across its children; a team node splits across seats (plan_seat_line).
CREATE TABLE plan_node (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 plan_id uuid NOT NULL REFERENCES plan ON DELETE CASCADE, parent_id uuid REFERENCES plan_node,
 level text NOT NULL CHECK (level IN ('group','segment','manager','team')),
 segment_id uuid REFERENCES segment, manager_key integer REFERENCES employee, team_key text REFERENCES sales_team,
 splitter_role text CHECK (splitter_role IN ('Admin','Director','Sales Manager','Team Leader')),
 splitter_key integer REFERENCES employee,
 status text NOT NULL DEFAULT 'not_started' CHECK (status IN ('not_started','draft','submitted','approved','rejected')),
 updated_at timestamptz NOT NULL DEFAULT now(), row_version bigint NOT NULL DEFAULT 1,
 CHECK ((level='group')=(parent_id IS NULL)),
 CHECK (level<>'segment' OR segment_id IS NOT NULL),
 CHECK (level<>'manager' OR manager_key IS NOT NULL),
 CHECK (level<>'team' OR team_key IS NOT NULL)
);
CREATE UNIQUE INDEX plan_node_unique ON plan_node(plan_id,level,coalesce(segment_id::text,''),coalesce(manager_key,0),coalesce(team_key,''));
-- The amount handed down to a node, per month. These are accountability numbers: never added to seat lines.
CREATE TABLE plan_assignment (
 node_id uuid NOT NULL REFERENCES plan_node ON DELETE CASCADE,
 month integer NOT NULL CHECK (month BETWEEN 1 AND 12), revenue lyd NOT NULL CHECK (revenue >= 0), volume numeric(20,6),
 PRIMARY KEY (node_id,month)
);
-- Seat-level plan lines; copied into target_line when the CEO approves.
CREATE TABLE plan_seat_line (
 plan_id uuid NOT NULL REFERENCES plan ON DELETE CASCADE, node_id uuid NOT NULL REFERENCES plan_node ON DELETE CASCADE,
 seat_key text NOT NULL REFERENCES seat, employee_key integer REFERENCES employee,
 month integer NOT NULL CHECK (month BETWEEN 1 AND 12), revenue lyd NOT NULL CHECK (revenue >= 0), volume numeric(20,6),
 PRIMARY KEY (plan_id,seat_key,month)
);
CREATE TABLE plan_decision (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 plan_id uuid NOT NULL REFERENCES plan, node_id uuid REFERENCES plan_node,
 actor_user_id uuid, actor_name text NOT NULL, actor_role text NOT NULL,
 decision text NOT NULL CHECK (decision IN ('submit','approve','reject','reopen','admin_check')),
 comment text, items jsonb NOT NULL DEFAULT '[]'::jsonb, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CHECK (decision<>'reject' OR length(btrim(coalesce(comment,'')))>0)
);
CREATE TABLE plan_revision (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 plan_id uuid NOT NULL REFERENCES plan, node_id uuid REFERENCES plan_node, revision integer NOT NULL,
 snapshot jsonb NOT NULL, created_by uuid, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE (plan_id,node_id,revision)
);
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE ON plan_decision FOR EACH ROW EXECUTE FUNCTION immutable_record();
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE ON plan_revision FOR EACH ROW EXECUTE FUNCTION immutable_record();

-- ---------------------------------------------------------------- actuals (ASP only in views)
CREATE TABLE actual_salesperson_month (
 year integer NOT NULL, month integer NOT NULL CHECK (month BETWEEN 1 AND 12),
 employee_key integer NOT NULL REFERENCES employee, team_key text NOT NULL REFERENCES sales_team,
 revenue lyd NOT NULL, volume numeric(20,6) CHECK (volume IS NULL OR volume >= 0),
 invoices integer CHECK (invoices >= 0), customers integer CHECK (customers >= 0), returns_revenue lyd,
 working_days numeric(4,1) CHECK (working_days BETWEEN 0 AND 31), notes text,
 import_batch_id uuid REFERENCES import_batch, updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY (year,month,employee_key,team_key)
);
CREATE TABLE actual_team_unassigned_month (
 year integer NOT NULL, month integer NOT NULL CHECK (month BETWEEN 1 AND 12), team_key text NOT NULL REFERENCES sales_team,
 revenue lyd NOT NULL, volume numeric(20,6) CHECK (volume IS NULL OR volume >= 0), notes text,
 import_batch_id uuid REFERENCES import_batch, updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY (year,month,team_key)
);
CREATE TABLE actual_segment_month (
 year integer NOT NULL, month integer NOT NULL CHECK (month BETWEEN 1 AND 12),
 company_id uuid NOT NULL REFERENCES company, segment_id uuid NOT NULL REFERENCES segment,
 revenue lyd NOT NULL, volume numeric(20,6) CHECK (volume IS NULL OR volume >= 0), notes text,
 import_batch_id uuid REFERENCES import_batch, updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY (year,month,company_id,segment_id)
);
-- Team actual = its salespeople + its unassigned sales.
CREATE VIEW actual_team_month AS
SELECT year,month,team_key,sum(revenue)::lyd revenue,sum(volume) volume,CASE WHEN sum(volume)>0 THEN round(sum(revenue)/sum(volume),6) END asp FROM (
 SELECT year,month,team_key,revenue,volume FROM actual_salesperson_month
 UNION ALL SELECT year,month,team_key,revenue,volume FROM actual_team_unassigned_month) a
GROUP BY year,month,team_key;

CREATE TABLE forecast_run (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), year integer NOT NULL, as_of text NOT NULL,
 method jsonb NOT NULL, created_by uuid, created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE forecast_line (
 run_id uuid NOT NULL REFERENCES forecast_run ON DELETE CASCADE,
 level text NOT NULL CHECK (level IN ('seat','team','segment','company','group')), scope_key text NOT NULL,
 year integer NOT NULL, month integer NOT NULL CHECK (month BETWEEN 1 AND 12),
 revenue lyd NOT NULL, explanation jsonb NOT NULL,
 PRIMARY KEY (run_id,level,scope_key,year,month)
);
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE ON forecast_run FOR EACH ROW EXECUTE FUNCTION immutable_record();
