-- FY planning cycle (docs/specs/target-planning-2027.md). Additive only: no existing table or row is changed,
-- except two widened checks (Salesperson role) and nullable columns added to audit_event.
-- Money and quantities: numeric(24,6) (D-11, D-28). Missing = NULL, never 0.
-- Revert: scripts/down/016-planning-cycle.down.sql
SET search_path TO stap,public;

-- ------------------------------------------------------------------ roles
ALTER TABLE role_assignment DROP CONSTRAINT IF EXISTS role_assignment_role_check;
ALTER TABLE role_assignment ADD CONSTRAINT role_assignment_role_check CHECK (role IN ('Admin','Director','Sales Manager','Team Leader','Salesperson','CCO','CFO','CEO'));
ALTER TABLE role_assignment DROP CONSTRAINT IF EXISTS role_assignment_check;
ALTER TABLE role_assignment ADD CONSTRAINT role_assignment_check CHECK ((role IN ('Director','Sales Manager','Team Leader','Salesperson')) = (employee_key IS NOT NULL));

-- ------------------------------------------------------------------ dimensions
CREATE TABLE unit_of_measure (code text PRIMARY KEY CHECK (code ~ '^[A-Z0-9_]+$'), name text NOT NULL);
INSERT INTO unit_of_measure VALUES ('UNIT','Unit'),('M2','Square metre'),('KG','Kilogram'),('BAG','Bag'),('L','Litre');
-- The canonical target cell (§5.1): company × sales channel. The channel is the existing segment (D-20).
CREATE TABLE company_channel (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 company_id uuid NOT NULL REFERENCES company, segment_id uuid NOT NULL REFERENCES segment,
 unit_code text NOT NULL DEFAULT 'UNIT' REFERENCES unit_of_measure, active boolean NOT NULL DEFAULT true,
 row_version bigint NOT NULL DEFAULT 1, UNIQUE (company_id,segment_id));
INSERT INTO company_channel(company_id,segment_id) SELECT c.id,s.id FROM company c CROSS JOIN segment s ON CONFLICT DO NOTHING;

-- ------------------------------------------------------------------ cycle and configuration
CREATE TABLE planning_cycle (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 planning_year integer NOT NULL UNIQUE CHECK (planning_year BETWEEN 2020 AND 2100),
 status text NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT','ADMIN_SETUP','WORKFORCE_PLANNING','TARGET_ALLOCATION','ORGANIZATIONAL_REVIEW','ADMIN_REVIEW','PENDING_CCO','PENDING_CFO','PENDING_CEO','FINALIZING','FINALIZED')),
 historical_cutoff_date date NOT NULL, effective_data_cutoff_date date,
 forecast_start_date date NOT NULL, forecast_end_date date NOT NULL,
 config jsonb NOT NULL, config_version integer NOT NULL DEFAULT 1,
 current_version integer NOT NULL DEFAULT 1, reference_version integer NOT NULL DEFAULT 1,
 provisional_accepted_at timestamptz, provisional_accepted_by uuid REFERENCES app_user,
 workforce_completed_at timestamptz,
 created_by uuid REFERENCES app_user, created_at timestamptz NOT NULL DEFAULT now(),
 launched_at timestamptz, approved_at timestamptz, locked_at timestamptz,
 row_version bigint NOT NULL DEFAULT 1,
 CHECK (forecast_end_date >= forecast_start_date));
-- Every configuration version is kept (calculations record the version they used).
CREATE TABLE cycle_config_version (
 cycle_id uuid NOT NULL REFERENCES planning_cycle, version integer NOT NULL, config jsonb NOT NULL,
 created_by uuid REFERENCES app_user, created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (cycle_id,version));
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE ON cycle_config_version FOR EACH ROW EXECUTE FUNCTION immutable_record();

-- ------------------------------------------------------------------ plan versions
CREATE TABLE plan_version (
 cycle_id uuid NOT NULL REFERENCES planning_cycle, version integer NOT NULL CHECK (version > 0),
 status text NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','SUPERSEDED','FINAL')),
 reason text NOT NULL, parent_version integer, forecast_run_id uuid,
 workforce_snapshot jsonb, approved_snapshot jsonb, approved_hash text,
 created_by uuid REFERENCES app_user, created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY (cycle_id,version));

-- ------------------------------------------------------------------ reference targets (Admin, §14)
CREATE TABLE reference_target (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 cycle_id uuid NOT NULL REFERENCES planning_cycle, version integer NOT NULL DEFAULT 1,
 company_channel_id uuid NOT NULL REFERENCES company_channel,
 value numeric(24,6) CHECK (value >= 0), asp numeric(24,6) CHECK (asp > 0), volume numeric(24,6) CHECK (volume >= 0),
 frozen boolean NOT NULL DEFAULT false,
 updated_by uuid REFERENCES app_user, updated_at timestamptz NOT NULL DEFAULT now(), row_version bigint NOT NULL DEFAULT 1,
 UNIQUE (cycle_id,version,company_channel_id));
-- Optional independently entered totals (company, channel or group), compared with the cells (§14).
CREATE TABLE reference_total (
 cycle_id uuid NOT NULL REFERENCES planning_cycle, version integer NOT NULL DEFAULT 1,
 kind text NOT NULL CHECK (kind IN ('COMPANY','CHANNEL','GROUP')), scope_key text NOT NULL,
 value numeric(24,6) NOT NULL CHECK (value >= 0), updated_by uuid REFERENCES app_user, updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY (cycle_id,version,kind,scope_key));

-- ------------------------------------------------------------------ workforce (§7, §15)
CREATE TABLE workforce_member (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 cycle_id uuid NOT NULL REFERENCES planning_cycle,
 kind text NOT NULL CHECK (kind IN ('EXISTING','PLANNED')),
 employee_key integer REFERENCES employee,                 -- EXISTING; a filled planned hire links here too
 title text NOT NULL,                                      -- name snapshot, or the vacancy title
 company_id uuid NOT NULL REFERENCES company, segment_id uuid NOT NULL REFERENCES segment,
 grade text CHECK (grade IN ('Junior','Mid','Senior','Lead')),
 employment_start date, employment_start_inferred boolean NOT NULL DEFAULT false,
 expected_joining_date date, probation_months integer CHECK (probation_months BETWEEN 0 AND 24),
 status text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','PLANNED','FILLED','CANCELLED','EXCLUDED')),
 notes text, created_by uuid REFERENCES app_user, created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(), row_version bigint NOT NULL DEFAULT 1,
 CHECK (kind<>'EXISTING' OR employee_key IS NOT NULL),
 CHECK (kind<>'PLANNED' OR expected_joining_date IS NOT NULL),
 FOREIGN KEY (company_id,segment_id) REFERENCES company_channel(company_id,segment_id));
-- Invariant 5: an employee is counted once per cycle.
CREATE UNIQUE INDEX workforce_employee_once ON workforce_member(cycle_id,employee_key) WHERE employee_key IS NOT NULL AND status<>'CANCELLED';
CREATE INDEX workforce_cycle ON workforce_member(cycle_id);

-- ------------------------------------------------------------------ hierarchy (§5.2): self-referencing, optional levels
CREATE TABLE org_node (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 cycle_id uuid NOT NULL REFERENCES planning_cycle, parent_id uuid REFERENCES org_node,
 node_type text NOT NULL CHECK (node_type IN ('DIRECTOR','MANAGER','TEAM','EMPLOYEE_ASSIGNMENT')),
 name text NOT NULL,
 segment_id uuid NOT NULL REFERENCES segment,              -- channel
 company_id uuid REFERENCES company,                       -- NULL = every company of the channel (a director)
 responsible_employee_key integer REFERENCES employee,     -- director, manager, team leader (an assignment, never a new employee)
 team_key text REFERENCES sales_team,
 workforce_member_id uuid REFERENCES workforce_member,
 effective_from date NOT NULL, effective_to date NOT NULL DEFAULT '2099-12-31',
 is_active boolean NOT NULL DEFAULT true, sort_order integer NOT NULL DEFAULT 0,
 created_at timestamptz NOT NULL DEFAULT now(), row_version bigint NOT NULL DEFAULT 1,
 CHECK (effective_to >= effective_from), CHECK (parent_id IS DISTINCT FROM id),
 CHECK ((node_type='DIRECTOR') = (parent_id IS NULL)),
 CHECK ((node_type='EMPLOYEE_ASSIGNMENT') = (workforce_member_id IS NOT NULL)),
 CHECK (node_type IN ('DIRECTOR','EMPLOYEE_ASSIGNMENT') OR company_id IS NOT NULL OR node_type='MANAGER'));
CREATE INDEX org_node_parent ON org_node(parent_id);
CREATE INDEX org_node_cycle ON org_node(cycle_id,node_type);
CREATE UNIQUE INDEX org_node_member_once ON org_node(workforce_member_id) WHERE workforce_member_id IS NOT NULL AND is_active;

-- Complete Workforce Planning gate (§15), per director (channel). The snapshot is the workforce the forecasts used.
CREATE TABLE workforce_gate (
 cycle_id uuid NOT NULL REFERENCES planning_cycle, org_node_id uuid NOT NULL REFERENCES org_node,
 completed_by uuid REFERENCES app_user, completed_at timestamptz NOT NULL DEFAULT now(), snapshot jsonb NOT NULL,
 PRIMARY KEY (cycle_id,org_node_id));

-- ------------------------------------------------------------------ seasonality (§10)
CREATE TABLE seasonality_profile (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), cycle_id uuid NOT NULL REFERENCES planning_cycle,
 company_id uuid REFERENCES company, segment_id uuid REFERENCES segment,
 level text NOT NULL CHECK (level IN ('COMPANY_CHANNEL','CHANNEL','COMPANY','GROUP','NEUTRAL')),
 version integer NOT NULL DEFAULT 1, method text NOT NULL, reference_years integer[] NOT NULL,
 indices jsonb NOT NULL, dec_index numeric(24,6), details jsonb NOT NULL DEFAULT '{}'::jsonb,
 created_by uuid REFERENCES app_user, created_at timestamptz NOT NULL DEFAULT now());
CREATE UNIQUE INDEX seasonality_once ON seasonality_profile(cycle_id,version,level,coalesce(company_id::text,''),coalesce(segment_id::text,''));
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE ON seasonality_profile FOR EACH ROW EXECUTE FUNCTION immutable_record();

-- ------------------------------------------------------------------ forecasts (§11, §12): immutable runs
CREATE TABLE cycle_forecast_run (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), cycle_id uuid NOT NULL REFERENCES planning_cycle,
 plan_version integer NOT NULL, config_version integer NOT NULL, seasonality_version integer NOT NULL,
 effective_cutoff date NOT NULL, provisional boolean NOT NULL, input_hash text NOT NULL, reason text NOT NULL,
 created_by uuid REFERENCES app_user, created_at timestamptz NOT NULL DEFAULT clock_timestamp());
CREATE TABLE cycle_forecast_line (
 run_id uuid NOT NULL REFERENCES cycle_forecast_run, workforce_member_id uuid NOT NULL REFERENCES workforce_member,
 company_channel_id uuid NOT NULL REFERENCES company_channel,
 category text NOT NULL CHECK (category IN ('A','B','C')), method text NOT NULL,
 actual_2024_value numeric(24,6), actual_2024_volume numeric(24,6),
 actual_2025_value numeric(24,6), actual_2025_volume numeric(24,6),
 ytd_value numeric(24,6), ytd_volume numeric(24,6),
 closed_value numeric(24,6), closed_volume numeric(24,6),
 forecast_value numeric(24,6), forecast_volume numeric(24,6),
 explanation jsonb NOT NULL, warnings text[] NOT NULL DEFAULT '{}',
 PRIMARY KEY (run_id,workforce_member_id));
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE ON cycle_forecast_run FOR EACH ROW EXECUTE FUNCTION immutable_record();
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE ON cycle_forecast_line FOR EACH ROW EXECUTE FUNCTION immutable_record();
ALTER TABLE plan_version ADD CONSTRAINT plan_version_forecast FOREIGN KEY (forecast_run_id) REFERENCES cycle_forecast_run;

-- ------------------------------------------------------------------ allocation (§16): manager plans, separate from forecasts
CREATE TABLE allocation (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 cycle_id uuid NOT NULL REFERENCES planning_cycle, plan_version integer NOT NULL,
 org_node_id uuid NOT NULL REFERENCES org_node, company_channel_id uuid NOT NULL REFERENCES company_channel,
 source text NOT NULL CHECK (source IN ('REFERENCE','ALLOCATION')),   -- REFERENCE = a director's assigned target from the Admin
 value numeric(24,6) NOT NULL CHECK (value >= 0), volume numeric(24,6) CHECK (volume >= 0), planned_asp numeric(24,6) CHECK (planned_asp > 0),
 unit_code text NOT NULL REFERENCES unit_of_measure, input_mode text NOT NULL CHECK (input_mode IN ('VALUE','VALUE_ASP','VALUE_VOLUME')),
 justification text, updated_by uuid REFERENCES app_user, updated_at timestamptz NOT NULL DEFAULT now(), row_version bigint NOT NULL DEFAULT 1,
 UNIQUE (cycle_id,plan_version,org_node_id,company_channel_id),
 FOREIGN KEY (cycle_id,plan_version) REFERENCES plan_version);
CREATE INDEX allocation_node ON allocation(org_node_id);

-- ------------------------------------------------------------------ workflow (§17–§20)
CREATE TABLE scope_state (
 cycle_id uuid NOT NULL REFERENCES planning_cycle, plan_version integer NOT NULL, org_node_id uuid NOT NULL REFERENCES org_node,
 status text NOT NULL DEFAULT 'NOT_STARTED' CHECK (status IN ('NOT_STARTED','IN_PROGRESS','READY_FOR_SUBMISSION','SUBMITTED','UNDER_REVIEW','APPROVED','RETURNED_FOR_REVISION','LOCKED')),
 owner_employee_key integer REFERENCES employee, submitted_by uuid REFERENCES app_user, submitted_at timestamptz, data_hash text,
 updated_at timestamptz NOT NULL DEFAULT now(), row_version bigint NOT NULL DEFAULT 1,
 PRIMARY KEY (cycle_id,plan_version,org_node_id), FOREIGN KEY (cycle_id,plan_version) REFERENCES plan_version);
CREATE TABLE approval (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 cycle_id uuid NOT NULL REFERENCES planning_cycle, plan_version integer NOT NULL,
 org_node_id uuid REFERENCES org_node,                    -- NULL = the consolidated plan (Admin, CCO, CFO, CEO)
 stage text NOT NULL CHECK (stage IN ('SCOPE','ADMIN','CCO','CFO','CEO')),
 approver_role text NOT NULL, approver_employee_key integer REFERENCES employee,
 status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','APPROVED','RETURNED','SUPERSEDED','INVALIDATED')),
 data_hash text NOT NULL, submitted_by uuid REFERENCES app_user, submitted_at timestamptz NOT NULL DEFAULT now(),
 decided_by uuid REFERENCES app_user, decided_at timestamptz, comment text,
 row_version bigint NOT NULL DEFAULT 1, FOREIGN KEY (cycle_id,plan_version) REFERENCES plan_version,
 CHECK ((stage='SCOPE') = (org_node_id IS NOT NULL)));
-- At most one live (pending or approved) approval per scope/stage and version: no duplicate approvals.
CREATE UNIQUE INDEX approval_live ON approval(cycle_id,plan_version,stage,coalesce(org_node_id::text,'')) WHERE status IN ('PENDING','APPROVED');
CREATE TABLE approval_action (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, approval_id uuid NOT NULL REFERENCES approval,
 action text NOT NULL CHECK (action IN ('SUBMIT','APPROVE','RETURN','SUPERSEDE','INVALIDATE','AUTO_APPROVE')),
 from_status text, to_status text NOT NULL, actor_user_id uuid REFERENCES app_user, actor_role text NOT NULL,
 comment text, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CHECK (action<>'RETURN' OR length(btrim(coalesce(comment,'')))>0));
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE ON approval_action FOR EACH ROW EXECUTE FUNCTION immutable_record();
CREATE TABLE revision_request (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 cycle_id uuid NOT NULL REFERENCES planning_cycle, plan_version integer NOT NULL,
 org_node_id uuid NOT NULL REFERENCES org_node, company_id uuid REFERENCES company, segment_id uuid REFERENCES segment,
 allocation_id uuid REFERENCES allocation, workforce_member_id uuid REFERENCES workforce_member,
 stage text NOT NULL, comment text NOT NULL CHECK (length(btrim(comment))>0),
 requested_by uuid NOT NULL REFERENCES app_user, requested_role text NOT NULL,
 status text NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','RESOLVED')),
 created_at timestamptz NOT NULL DEFAULT now(), resolved_at timestamptz, resolved_version integer);

-- ------------------------------------------------------------------ monthly targets (§21)
CREATE TABLE monthly_target (
 cycle_id uuid NOT NULL REFERENCES planning_cycle, plan_version integer NOT NULL,
 workforce_member_id uuid NOT NULL REFERENCES workforce_member, org_node_id uuid NOT NULL REFERENCES org_node,
 company_channel_id uuid NOT NULL REFERENCES company_channel, month integer NOT NULL CHECK (month BETWEEN 1 AND 12),
 value numeric(24,6) NOT NULL CHECK (value >= 0), volume numeric(24,6) CHECK (volume >= 0), weight numeric(24,12) NOT NULL CHECK (weight >= 0),
 unit_code text NOT NULL REFERENCES unit_of_measure, created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY (cycle_id,workforce_member_id,month));
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE ON monthly_target FOR EACH ROW EXECUTE FUNCTION immutable_record();

-- ------------------------------------------------------------------ invariant 18: a finalized cycle is immutable
CREATE FUNCTION cycle_not_finalized() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE cid uuid; st text;
BEGIN
 cid:=CASE WHEN TG_OP='DELETE' THEN OLD.cycle_id ELSE NEW.cycle_id END;
 SELECT status INTO st FROM stap.planning_cycle WHERE id=cid;
 IF st='FINALIZED' THEN RAISE EXCEPTION 'The planning cycle is finalized; its plan cannot change.'; END IF;
 RETURN CASE WHEN TG_OP='DELETE' THEN OLD ELSE NEW END;
END $$;
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['allocation','workforce_gate','reference_target','reference_total','workforce_member','org_node','scope_state','approval','revision_request','plan_version'] LOOP
  EXECUTE format('CREATE TRIGGER cycle_lock BEFORE INSERT OR UPDATE OR DELETE ON stap.%I FOR EACH ROW EXECUTE FUNCTION stap.cycle_not_finalized()',t);
 END LOOP;
END $$;

-- ------------------------------------------------------------------ structured audit (§22): additive columns
ALTER TABLE audit_event
 ADD COLUMN cycle_id uuid, ADD COLUMN plan_version integer, ADD COLUMN before jsonb, ADD COLUMN after jsonb,
 ADD COLUMN comment text, ADD COLUMN correlation_id uuid, ADD COLUMN actor_name text;
CREATE INDEX audit_cycle_time ON audit_event(cycle_id,created_at) WHERE cycle_id IS NOT NULL;
CREATE TRIGGER immutable_truncate BEFORE TRUNCATE ON audit_event FOR EACH STATEMENT EXECUTE FUNCTION immutable_record();
