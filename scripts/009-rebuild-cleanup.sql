-- Rebuild to the real 2026 structure, part 1: remove the branch-based planning model.
-- Kept: companies, segments, accounts infrastructure, the activity log and the audit log.
-- The two logs keep every row; only their links to deleted accounts and plans are dropped
-- (each activity row already stores the actor, recipient and plan names).
SET search_path TO stap,public;

DO $$ DECLARE c record; BEGIN
 FOR c IN SELECT conrelid::regclass tbl, conname FROM pg_constraint
  WHERE contype='f' AND conrelid IN ('stap.activity_log'::regclass,'stap.audit_event'::regclass)
 LOOP EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I', c.tbl, c.conname); END LOOP;
END $$;

DROP VIEW IF EXISTS budget_commitment;
DROP TABLE IF EXISTS
 segment_plan_reservation, scope_plan_reservation, scope_plan_revision, scope_plan_branch, scope_plan,
 branch_target_revision, branch_target,
 plan_comment, approval_decision, approval_stage, approval_cycle, plan_reservation,
 plan_revision_month, plan_revision_line, plan_revision, plan_working_copy, plan_person_claim, plan,
 segment_limit, budget_version, budget_scope, asp_current, asp_version, planning_assignment,
 forecast_point, forecast_source, forecast_run, historical_target, actual_revision, actual_observation,
 import_row_issue, import_batch, durable_job,
 role_assignment, auth_identity, person, branch_segment, company_segment, branch, planning_year
 CASCADE;
DROP FUNCTION IF EXISTS valid_seasonality(integer[]), enforce_plan_branch_target(), check_branch_segment(),
 protect_sealed(), protect_version_children(), validate_seal(), require_unsealed_insert();

-- Reset every account. The first-run Admin setup appears again; the logs keep the names.
DO $$ DECLARE n jsonb; BEGIN
 IF NOT EXISTS(SELECT 1 FROM app_user) THEN RETURN; END IF;   -- a new, empty database has nothing to reset
 SELECT jsonb_build_object('accounts',(SELECT count(*) FROM app_user),'sessions',(SELECT count(*) FROM app_session),
  'lockouts',(SELECT count(*) FROM login_throttle),'pendingEmails',(SELECT count(*) FROM notification_outbox WHERE state IN ('pending','leased','failed')),
  'retryRecords',(SELECT count(*) FROM idempotency_record)) INTO n;
 DELETE FROM notification_outbox; DELETE FROM idempotency_record; DELETE FROM app_session;
 DELETE FROM local_credential; DELETE FROM login_throttle; DELETE FROM local_settings; DELETE FROM app_user;
 INSERT INTO activity_log(actor_name,actor_role,action,comment,details)
 VALUES('System','System','accounts_reset','All accounts were reset for the rebuild to the 2026 organisation. Trial planning data, including the legacy plans, was removed.',n);
END $$;

-- Roles of the new model. Scope comes from the organisation tables through employee_key (migration 010).
CREATE TABLE role_assignment (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 user_id uuid NOT NULL REFERENCES app_user,
 role text NOT NULL CHECK (role IN ('Admin','Director','Sales Manager','Team Leader','CCO','CFO','CEO')),
 employee_key integer,
 active boolean NOT NULL DEFAULT true,
 created_at timestamptz NOT NULL DEFAULT now(),
 row_version bigint NOT NULL DEFAULT 1,
 CHECK ((role IN ('Director','Sales Manager','Team Leader')) = (employee_key IS NOT NULL))
);
CREATE UNIQUE INDEX role_once_per_user ON role_assignment(user_id, role) WHERE active;
CREATE UNIQUE INDEX one_c_level ON role_assignment(role) WHERE active AND role IN ('CCO','CFO','CEO');

-- A one-time password issued by the Admin must be changed at the first sign-in.
ALTER TABLE app_user ADD COLUMN must_change_password boolean NOT NULL DEFAULT false;
