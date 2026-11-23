-- People STAP relational reference design 0.1. PostgreSQL 18.
-- Applies to a new task-owned database only. Application services and migrations
-- are still required; this is not a deployed production application.
BEGIN;
CREATE SCHEMA stap;
SET search_path TO stap, public;
CREATE DOMAIN lyd AS numeric(24,3) CHECK (VALUE <> 'NaN'::numeric);
CREATE DOMAIN asp_rate AS numeric(20,6) CHECK (VALUE > 0 AND VALUE <> 'NaN'::numeric);
CREATE DOMAIN planned_units AS numeric(18,0) CHECK (VALUE >= 0 AND VALUE <> 'NaN'::numeric);
CREATE TABLE planning_year (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), year integer NOT NULL UNIQUE CHECK(year BETWEEN 2000 AND 2100),
 state text NOT NULL DEFAULT 'setup' CHECK(state IN ('setup','open','closed')),
 row_version bigint NOT NULL DEFAULT 1, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE company (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), code text NOT NULL UNIQUE, name text NOT NULL, active boolean NOT NULL DEFAULT true, row_version bigint NOT NULL DEFAULT 1);
CREATE TABLE segment (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), code text NOT NULL UNIQUE, name text NOT NULL, active boolean NOT NULL DEFAULT true, row_version bigint NOT NULL DEFAULT 1);
CREATE TABLE company_segment (company_id uuid REFERENCES company, segment_id uuid REFERENCES segment, active boolean NOT NULL DEFAULT true, PRIMARY KEY(company_id,segment_id));
CREATE TABLE branch (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), code text NOT NULL UNIQUE, company_id uuid NOT NULL REFERENCES company, name text NOT NULL, active boolean NOT NULL DEFAULT true, row_version bigint NOT NULL DEFAULT 1, UNIQUE(id,company_id));
CREATE TABLE app_user (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), external_code text NOT NULL UNIQUE, display_name text NOT NULL, email text NOT NULL, active boolean NOT NULL DEFAULT true, row_version bigint NOT NULL DEFAULT 1);
CREATE UNIQUE INDEX app_user_email ON app_user(lower(email));
CREATE TABLE auth_identity (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES app_user, issuer text NOT NULL, subject text NOT NULL, tenant_id text NOT NULL, UNIQUE(issuer,subject));
CREATE TABLE app_session (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), token_hash text NOT NULL UNIQUE, user_id uuid NOT NULL REFERENCES app_user, created_at timestamptz NOT NULL DEFAULT now(), last_seen_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz NOT NULL, revoked_at timestamptz);
CREATE TABLE role_assignment (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), external_code text NOT NULL UNIQUE, user_id uuid NOT NULL REFERENCES app_user,
 role text NOT NULL CHECK(role IN ('Admin','Sales Manager','Sales Director','CCO','CFO','CEO')),
 year_id uuid REFERENCES planning_year, company_id uuid REFERENCES company, segment_id uuid REFERENCES segment, branch_id uuid,
 active boolean NOT NULL DEFAULT true, row_version bigint NOT NULL DEFAULT 1,
 FOREIGN KEY(branch_id,company_id) REFERENCES branch(id,company_id),
 CHECK(branch_id IS NULL OR company_id IS NOT NULL),
 CHECK((role='Admin' AND year_id IS NULL AND company_id IS NULL AND segment_id IS NULL AND branch_id IS NULL) OR
       (role<>'Admin' AND year_id IS NOT NULL)),
 CHECK(role<>'Sales Manager' OR (company_id IS NOT NULL AND segment_id IS NOT NULL AND branch_id IS NOT NULL))
);
CREATE TABLE person (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), external_code text NOT NULL UNIQUE, display_name text NOT NULL, active boolean NOT NULL DEFAULT true, row_version bigint NOT NULL DEFAULT 1);
CREATE TABLE planning_assignment (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), year_id uuid NOT NULL REFERENCES planning_year, person_id uuid NOT NULL REFERENCES person,
 company_id uuid NOT NULL, segment_id uuid NOT NULL, branch_id uuid NOT NULL, manager_user_id uuid NOT NULL REFERENCES app_user,
 active boolean NOT NULL DEFAULT true, volume_unit text NOT NULL DEFAULT 'Unit' CHECK(volume_unit='Unit'), row_version bigint NOT NULL DEFAULT 1,
 UNIQUE(year_id,person_id), UNIQUE(id,year_id,person_id),
 FOREIGN KEY(company_id,segment_id) REFERENCES company_segment,
 FOREIGN KEY(branch_id,company_id) REFERENCES branch(id,company_id)
);
CREATE TABLE asp_version (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), year_id uuid NOT NULL REFERENCES planning_year, person_id uuid NOT NULL REFERENCES person,
 version integer NOT NULL CHECK(version>0), rate asp_rate NOT NULL, created_by uuid NOT NULL REFERENCES app_user,
 created_at timestamptz NOT NULL DEFAULT now(), reason text NOT NULL,
 UNIQUE(year_id,person_id,version), UNIQUE(id,year_id,person_id,rate), UNIQUE(id,year_id,person_id)
);
CREATE TABLE asp_current (
 year_id uuid NOT NULL REFERENCES planning_year, person_id uuid NOT NULL REFERENCES person, version_id uuid NOT NULL,
 row_version bigint NOT NULL DEFAULT 1, PRIMARY KEY(year_id,person_id),
 FOREIGN KEY(version_id,year_id,person_id) REFERENCES asp_version(id,year_id,person_id)
);
CREATE TABLE budget_scope (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), year_id uuid NOT NULL REFERENCES planning_year, company_id uuid NOT NULL REFERENCES company,
 current_version_id uuid, row_version bigint NOT NULL DEFAULT 1, UNIQUE(year_id,company_id)
);
CREATE TABLE budget_version (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), budget_scope_id uuid NOT NULL REFERENCES budget_scope, version integer NOT NULL CHECK(version>0),
 company_target lyd NOT NULL CHECK(company_target>=0), sealed boolean NOT NULL DEFAULT false,
 created_by uuid NOT NULL REFERENCES app_user, created_at timestamptz NOT NULL DEFAULT now(), reason text NOT NULL,
 UNIQUE(budget_scope_id,version), UNIQUE(id,budget_scope_id)
);
ALTER TABLE budget_scope ADD CONSTRAINT current_budget_fk FOREIGN KEY(current_version_id,id) REFERENCES budget_version(id,budget_scope_id);
CREATE TABLE segment_limit (
 budget_version_id uuid NOT NULL REFERENCES budget_version, segment_id uuid NOT NULL REFERENCES segment,
 limit_value lyd NOT NULL CHECK(limit_value>=0), PRIMARY KEY(budget_version_id,segment_id)
);
CREATE TABLE plan (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), code text NOT NULL UNIQUE, year_id uuid NOT NULL REFERENCES planning_year,
 company_id uuid NOT NULL, segment_id uuid NOT NULL, branch_id uuid NOT NULL, originating_manager_id uuid NOT NULL REFERENCES app_user,
 state text NOT NULL DEFAULT 'draft' CHECK(state IN ('draft','awaiting_admin_director','pending_director','awaiting_admin_cco','pending_cco','awaiting_admin_cfo','pending_cfo','awaiting_admin_ceo','pending_ceo','returned_director','approved')),
 current_revision_id uuid, current_cycle_id uuid, row_version bigint NOT NULL DEFAULT 1,
 created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(year_id,company_id,segment_id,branch_id,originating_manager_id),
 FOREIGN KEY(company_id,segment_id) REFERENCES company_segment,
 FOREIGN KEY(branch_id,company_id) REFERENCES branch(id,company_id)
);
-- One logical current plan claims a person/year. Historical snapshots do not
-- depend on this mutable claim; a replacement must never double-count people.
CREATE TABLE plan_person_claim (year_id uuid NOT NULL REFERENCES planning_year, person_id uuid NOT NULL REFERENCES person, plan_id uuid NOT NULL REFERENCES plan, PRIMARY KEY(year_id,person_id));
CREATE TABLE plan_working_copy (plan_id uuid PRIMARY KEY REFERENCES plan, base_revision_id uuid, row_version bigint NOT NULL DEFAULT 1, payload jsonb NOT NULL DEFAULT '{}'::jsonb, edited_by uuid NOT NULL REFERENCES app_user, edited_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE plan_revision (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), plan_id uuid NOT NULL REFERENCES plan, revision integer NOT NULL CHECK(revision>0),
 budget_version_id uuid NOT NULL REFERENCES budget_version, total_value lyd NOT NULL CHECK(total_value>=0),
 organization_snapshot jsonb NOT NULL, calculation_version text NOT NULL,
 sealed boolean NOT NULL DEFAULT false, reason text NOT NULL, created_by uuid NOT NULL REFERENCES app_user, created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(plan_id,revision), UNIQUE(id,plan_id)
);
ALTER TABLE plan ADD CONSTRAINT current_plan_revision_fk FOREIGN KEY(current_revision_id,id) REFERENCES plan_revision(id,plan_id);
ALTER TABLE plan_working_copy ADD CONSTRAINT working_copy_base_fk FOREIGN KEY(base_revision_id,plan_id) REFERENCES plan_revision(id,plan_id);
CREATE TABLE plan_revision_line (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), revision_id uuid NOT NULL REFERENCES plan_revision, assignment_id uuid NOT NULL,
 year_id uuid NOT NULL, person_id uuid NOT NULL, person_name_snapshot text NOT NULL,
 asp_version_id uuid NOT NULL, asp_snapshot asp_rate NOT NULL, annual_volume planned_units NOT NULL,
 annual_value numeric(24,3) GENERATED ALWAYS AS (round(annual_volume*asp_snapshot,3)) STORED,
 UNIQUE(revision_id,person_id),
 FOREIGN KEY(assignment_id,year_id,person_id) REFERENCES planning_assignment(id,year_id,person_id),
 FOREIGN KEY(asp_version_id,year_id,person_id,asp_snapshot) REFERENCES asp_version(id,year_id,person_id,rate)
);
CREATE TABLE plan_revision_month (
 line_id uuid NOT NULL REFERENCES plan_revision_line, month smallint NOT NULL CHECK(month BETWEEN 1 AND 12),
 seasonality_bps integer NOT NULL CHECK(seasonality_bps BETWEEN 0 AND 10000), volume planned_units NOT NULL,
 rounded_value lyd NOT NULL CHECK(rounded_value>=0), adjustment lyd NOT NULL CHECK(abs(adjustment)<=0.001),
 final_value numeric(24,3) GENERATED ALWAYS AS (rounded_value+adjustment) STORED,
 CHECK(rounded_value+adjustment>=0), CHECK(volume<>0 OR (rounded_value=0 AND adjustment=0)), PRIMARY KEY(line_id,month)
);
CREATE TABLE plan_reservation (
 plan_id uuid PRIMARY KEY REFERENCES plan, revision_id uuid NOT NULL, budget_scope_id uuid NOT NULL REFERENCES budget_scope,
 segment_id uuid NOT NULL REFERENCES segment, amount lyd NOT NULL CHECK(amount>=0), updated_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(revision_id,plan_id) REFERENCES plan_revision(id,plan_id)
);
CREATE INDEX reservation_scope_segment ON plan_reservation(budget_scope_id,segment_id);
CREATE TABLE approval_cycle (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), plan_id uuid NOT NULL REFERENCES plan, revision_id uuid NOT NULL,
 cycle integer NOT NULL CHECK(cycle>0), started_at timestamptz NOT NULL DEFAULT now(), superseded_at timestamptz,
 UNIQUE(plan_id,cycle), UNIQUE(id,plan_id), FOREIGN KEY(revision_id,plan_id) REFERENCES plan_revision(id,plan_id)
);
ALTER TABLE plan ADD CONSTRAINT current_cycle_fk FOREIGN KEY(current_cycle_id,id) REFERENCES approval_cycle(id,plan_id);
CREATE TABLE approval_stage (
 cycle_id uuid NOT NULL REFERENCES approval_cycle, stage text NOT NULL CHECK(stage IN ('Sales Director','CCO','CFO','CEO')),
 reviewer_user_id uuid NOT NULL REFERENCES app_user, assigned_by uuid NOT NULL REFERENCES app_user, assigned_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(cycle_id,stage), UNIQUE(cycle_id,reviewer_user_id), UNIQUE(cycle_id,stage,reviewer_user_id)
);
CREATE TABLE approval_decision (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), cycle_id uuid NOT NULL, stage text NOT NULL, actor_user_id uuid NOT NULL,
 decision text NOT NULL CHECK(decision IN ('approve','decline')), comment text NOT NULL DEFAULT '', created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(cycle_id,stage), FOREIGN KEY(cycle_id,stage,actor_user_id) REFERENCES approval_stage(cycle_id,stage,reviewer_user_id),
 CHECK(decision<>'decline' OR length(trim(comment))>0)
);
CREATE TABLE plan_comment (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), plan_id uuid NOT NULL REFERENCES plan, revision_id uuid NOT NULL, actor_user_id uuid NOT NULL REFERENCES app_user, acting_role text NOT NULL, body text NOT NULL CHECK(length(trim(body))>0), created_at timestamptz NOT NULL DEFAULT now(), FOREIGN KEY(revision_id,plan_id) REFERENCES plan_revision(id,plan_id));
CREATE TABLE import_batch (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), source_file_key text NOT NULL, file_hash text NOT NULL, manifest_hash text NOT NULL, state text NOT NULL CHECK(state IN ('staged','invalid','validated','committed','failed')), imported_by uuid NOT NULL REFERENCES app_user, imported_at timestamptz, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE import_row_issue (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), batch_id uuid NOT NULL REFERENCES import_batch, sheet text NOT NULL, row_number integer NOT NULL CHECK(row_number>=5), field text NOT NULL, code text NOT NULL, message text NOT NULL);
CREATE TABLE actual_observation (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), month date NOT NULL CHECK(extract(day FROM month)=1), person_id uuid NOT NULL REFERENCES person,
 company_id uuid NOT NULL, segment_id uuid NOT NULL, branch_id uuid NOT NULL, current_revision_id uuid,
 UNIQUE(month,person_id,company_id,segment_id,branch_id), FOREIGN KEY(company_id,segment_id) REFERENCES company_segment,
 FOREIGN KEY(branch_id,company_id) REFERENCES branch(id,company_id)
);
CREATE TABLE actual_revision (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), observation_id uuid NOT NULL REFERENCES actual_observation, revision integer NOT NULL CHECK(revision>0),
 volume numeric(22,6) NOT NULL CHECK(volume<>'NaN'::numeric), value_lyd lyd NOT NULL,
 coverage text NOT NULL CHECK(coverage IN ('Complete','Partial')), source_as_of date NOT NULL,
 source_reference text NOT NULL, source_hash text NOT NULL, batch_id uuid NOT NULL REFERENCES import_batch, created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(observation_id,revision), UNIQUE(id,observation_id)
);
ALTER TABLE actual_observation ADD CONSTRAINT actual_current_fk FOREIGN KEY(current_revision_id,id) REFERENCES actual_revision(id,observation_id);
CREATE TABLE historical_target (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), year_id uuid NOT NULL REFERENCES planning_year, person_id uuid NOT NULL REFERENCES person,
 company_id uuid NOT NULL, segment_id uuid NOT NULL, branch_id uuid NOT NULL, volume numeric(22,6) NOT NULL CHECK(volume<>'NaN'::numeric), value_lyd lyd NOT NULL,
 approval_reference text NOT NULL, batch_id uuid NOT NULL REFERENCES import_batch,
 UNIQUE(year_id,person_id,company_id,segment_id,branch_id),
 FOREIGN KEY(company_id,segment_id) REFERENCES company_segment, FOREIGN KEY(branch_id,company_id) REFERENCES branch(id,company_id)
);
CREATE TABLE forecast_run (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), year_id uuid NOT NULL REFERENCES planning_year, method text NOT NULL,
 algorithm_version text NOT NULL, source_cutoff timestamptz NOT NULL, input_manifest_hash text NOT NULL, scope jsonb NOT NULL,
 created_by uuid NOT NULL REFERENCES app_user, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE forecast_source (run_id uuid REFERENCES forecast_run, actual_revision_id uuid REFERENCES actual_revision, PRIMARY KEY(run_id,actual_revision_id));
CREATE TABLE forecast_point (
 run_id uuid NOT NULL REFERENCES forecast_run, person_id uuid NOT NULL REFERENCES person, month smallint NOT NULL CHECK(month BETWEEN 1 AND 12),
 asp_version_id uuid REFERENCES asp_version, volume numeric(22,6), value_lyd lyd, unavailable_reason text,
 CHECK(volume IS NULL OR volume<>'NaN'::numeric),
 CHECK((unavailable_reason IS NOT NULL AND volume IS NULL AND value_lyd IS NULL) OR (unavailable_reason IS NULL AND volume IS NOT NULL AND value_lyd IS NOT NULL AND asp_version_id IS NOT NULL)),
 PRIMARY KEY(run_id,person_id,month)
);
CREATE TABLE audit_event (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), actor_user_id uuid REFERENCES app_user, acting_role text NOT NULL,
 request_id uuid NOT NULL, action text NOT NULL, entity_type text NOT NULL, entity_id uuid NOT NULL,
 scope jsonb NOT NULL, changes jsonb NOT NULL, reason text, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_entity_time ON audit_event(entity_type,entity_id,created_at);
CREATE TABLE notification_outbox (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), event_id uuid NOT NULL REFERENCES audit_event, recipient_user_id uuid NOT NULL REFERENCES app_user,
 template text NOT NULL, payload jsonb NOT NULL, state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','leased','accepted','delivered','failed')),
 attempts integer NOT NULL DEFAULT 0, available_at timestamptz NOT NULL DEFAULT now(), lease_until timestamptz, provider_message_id text,
 UNIQUE(event_id,recipient_user_id,template)
);
CREATE INDEX outbox_ready ON notification_outbox(state,available_at);
CREATE TABLE durable_job (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), kind text NOT NULL CHECK(kind IN ('import','forecast','export')),
 requested_by uuid NOT NULL REFERENCES app_user, scope jsonb NOT NULL, payload jsonb NOT NULL,
 state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','leased','complete','failed')), attempts integer NOT NULL DEFAULT 0,
 available_at timestamptz NOT NULL DEFAULT now(), lease_until timestamptz, result_file_key text, error_code text
);
CREATE TABLE idempotency_record (actor_user_id uuid REFERENCES app_user, command text NOT NULL, key text NOT NULL, request_hash text NOT NULL, response jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(actor_user_id,command,key));

CREATE FUNCTION immutable_record() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'append-only record cannot be changed'; END $$;
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['asp_version','actual_revision','audit_event','approval_decision','plan_comment','forecast_run','forecast_source','forecast_point'] LOOP
 EXECUTE format('CREATE TRIGGER immutable BEFORE UPDATE OR DELETE ON stap.%I FOR EACH ROW EXECUTE FUNCTION stap.immutable_record()',t);
 END LOOP;
END $$;
CREATE FUNCTION protect_sealed() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN IF OLD.sealed THEN RAISE EXCEPTION 'sealed version cannot be changed'; END IF; IF TG_OP='DELETE' THEN RETURN OLD; END IF; RETURN NEW; END $$;
CREATE TRIGGER protect_plan_version BEFORE UPDATE OR DELETE ON plan_revision FOR EACH ROW EXECUTE FUNCTION protect_sealed();
CREATE TRIGGER protect_budget_version BEFORE UPDATE OR DELETE ON budget_version FOR EACH ROW EXECUTE FUNCTION protect_sealed();
CREATE FUNCTION protect_version_children() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE parent_sealed boolean; pid uuid;
BEGIN
 IF TG_TABLE_NAME='segment_limit' THEN
   IF TG_OP='DELETE' THEN pid:=OLD.budget_version_id; ELSE pid:=NEW.budget_version_id; END IF;
   SELECT sealed INTO parent_sealed FROM stap.budget_version WHERE id=pid FOR UPDATE;
 ELSIF TG_TABLE_NAME='plan_revision_line' THEN
   IF TG_OP='DELETE' THEN pid:=OLD.revision_id; ELSE pid:=NEW.revision_id; END IF;
   SELECT sealed INTO parent_sealed FROM stap.plan_revision WHERE id=pid FOR UPDATE;
 ELSE
   IF TG_OP='DELETE' THEN pid:=OLD.line_id; ELSE pid:=NEW.line_id; END IF;
   SELECT r.sealed INTO parent_sealed FROM stap.plan_revision r JOIN stap.plan_revision_line l ON l.revision_id=r.id WHERE l.id=pid FOR UPDATE OF r;
 END IF;
 IF parent_sealed THEN RAISE EXCEPTION 'sealed version children cannot be changed'; END IF;
 -- Changing a parent is unnecessary for construction and could bypass OLD checks.
 IF TG_OP='UPDATE' AND ((TG_TABLE_NAME='segment_limit' AND to_jsonb(OLD)->>'budget_version_id' IS DISTINCT FROM to_jsonb(NEW)->>'budget_version_id') OR
 (TG_TABLE_NAME='plan_revision_line' AND to_jsonb(OLD)->>'revision_id' IS DISTINCT FROM to_jsonb(NEW)->>'revision_id') OR
 (TG_TABLE_NAME='plan_revision_month' AND to_jsonb(OLD)->>'line_id' IS DISTINCT FROM to_jsonb(NEW)->>'line_id')) THEN RAISE EXCEPTION 'parent key is immutable'; END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF; RETURN NEW;
END $$;
CREATE TRIGGER protect_limits BEFORE INSERT OR UPDATE OR DELETE ON segment_limit FOR EACH ROW EXECUTE FUNCTION protect_version_children();
CREATE TRIGGER protect_lines BEFORE INSERT OR UPDATE OR DELETE ON plan_revision_line FOR EACH ROW EXECUTE FUNCTION protect_version_children();
CREATE TRIGGER protect_months BEFORE INSERT OR UPDATE OR DELETE ON plan_revision_month FOR EACH ROW EXECUTE FUNCTION protect_version_children();
CREATE FUNCTION validate_seal() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.sealed AND NOT OLD.sealed THEN
  IF TG_TABLE_NAME='budget_version' THEN
   IF (SELECT count(*)=0 OR coalesce(sum(limit_value),0)<>NEW.company_target FROM stap.segment_limit WHERE budget_version_id=NEW.id) THEN RAISE EXCEPTION 'company and segment limits do not reconcile'; END IF;
   IF EXISTS(SELECT 1 FROM stap.segment_limit l JOIN stap.budget_scope b ON b.id=NEW.budget_scope_id WHERE l.budget_version_id=NEW.id AND NOT EXISTS(SELECT 1 FROM stap.company_segment cs WHERE cs.company_id=b.company_id AND cs.segment_id=l.segment_id)) THEN RAISE EXCEPTION 'segment is not configured for this company'; END IF;
  ELSE
   IF EXISTS(SELECT 1 FROM stap.plan p JOIN stap.budget_version bv ON bv.id=NEW.budget_version_id JOIN stap.budget_scope bs ON bs.id=bv.budget_scope_id WHERE p.id=NEW.plan_id AND (NOT bv.sealed OR bs.year_id<>p.year_id OR bs.company_id<>p.company_id)) THEN RAISE EXCEPTION 'budget version does not match plan scope'; END IF;
   IF (SELECT count(*)=0 OR coalesce(sum(annual_value),0)<>NEW.total_value FROM stap.plan_revision_line WHERE revision_id=NEW.id) THEN RAISE EXCEPTION 'plan annual totals do not reconcile'; END IF;
   IF EXISTS(SELECT 1 FROM stap.plan_revision_line l LEFT JOIN stap.plan_revision_month m ON m.line_id=l.id WHERE l.revision_id=NEW.id GROUP BY l.id HAVING count(m.month)<>12 OR sum(m.seasonality_bps)<>10000 OR sum(m.volume)<>l.annual_volume OR sum(m.final_value)<>l.annual_value) THEN RAISE EXCEPTION 'monthly totals do not reconcile'; END IF;
   IF EXISTS(SELECT 1 FROM stap.plan_revision_month m JOIN stap.plan_revision_line l ON l.id=m.line_id WHERE l.revision_id=NEW.id AND m.rounded_value<>round(m.volume*l.asp_snapshot,3)) THEN RAISE EXCEPTION 'monthly value differs from volume and ASP'; END IF;
   IF EXISTS(SELECT 1 FROM stap.plan_revision_line l JOIN stap.planning_assignment a ON a.id=l.assignment_id JOIN stap.plan p ON p.id=NEW.plan_id WHERE l.revision_id=NEW.id AND (a.year_id<>p.year_id OR a.company_id<>p.company_id OR a.segment_id<>p.segment_id OR a.branch_id<>p.branch_id)) THEN RAISE EXCEPTION 'person assignment outside plan scope'; END IF;
  END IF;
 END IF; RETURN NEW;
END $$;
CREATE TRIGGER validate_budget_seal BEFORE UPDATE ON budget_version FOR EACH ROW EXECUTE FUNCTION validate_seal();
CREATE TRIGGER validate_plan_seal BEFORE UPDATE ON plan_revision FOR EACH ROW EXECUTE FUNCTION validate_seal();
CREATE FUNCTION require_unsealed_insert() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN IF NEW.sealed THEN RAISE EXCEPTION 'construct a version before sealing it'; END IF; RETURN NEW; END $$;
CREATE TRIGGER require_plan_construction BEFORE INSERT ON plan_revision FOR EACH ROW EXECUTE FUNCTION require_unsealed_insert();
CREATE TRIGGER require_budget_construction BEFORE INSERT ON budget_version FOR EACH ROW EXECUTE FUNCTION require_unsealed_insert();
COMMIT;
-- Service-layer release gates still required: scoped authorization; immutable
-- master identifiers; approved-plan locks; pointer targets must be sealed;
-- reservation totals/current revision/cycle consistency; reviewer role membership
-- and originator conflict; exact largest-remainder distribution; import lineage;
-- transaction lock order, audit/outbox coupling and idempotency enforcement.
