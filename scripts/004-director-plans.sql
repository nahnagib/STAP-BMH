-- CR-01: Director-led scope plans, direct approval chain, Admin decline handling
-- and the append-only activity log. Additive only: no existing table changes.
BEGIN;
SET search_path TO stap,public;
-- One plan per Director scope (year, company, segment) covering every team branch.
CREATE TABLE scope_plan (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), code text NOT NULL UNIQUE, name text NOT NULL,
 year_id uuid NOT NULL REFERENCES planning_year, company_id uuid NOT NULL, segment_id uuid NOT NULL,
 director_user_id uuid NOT NULL REFERENCES app_user,
 state text NOT NULL DEFAULT 'draft' CHECK(state IN ('draft','with_managers','pending_cco','pending_cfo','pending_ceo','declined','approved')),
 payload jsonb NOT NULL DEFAULT '{"branches":[]}'::jsonb,
 current_revision_id uuid, current_reviewer_id uuid REFERENCES app_user, stage_reviewers jsonb NOT NULL DEFAULT '{}'::jsonb,
 declined_stage text CHECK(declined_stage IN ('CCO','CFO','CEO')), declined_by uuid REFERENCES app_user, decline_comment text,
 return_comment text, submitted_by uuid REFERENCES app_user, submitted_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), row_version bigint NOT NULL DEFAULT 1,
 UNIQUE(year_id,company_id,segment_id),
 FOREIGN KEY(company_id,segment_id) REFERENCES company_segment,
 CHECK((state='declined')=(declined_stage IS NOT NULL))
);
-- Each branch Manager's salesperson split. Separate rows let Managers work concurrently.
CREATE TABLE scope_plan_branch (
 plan_id uuid NOT NULL REFERENCES scope_plan, branch_id uuid NOT NULL REFERENCES branch,
 manager_user_id uuid REFERENCES app_user, people jsonb NOT NULL DEFAULT '[]'::jsonb,
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','distributed')),
 updated_by uuid REFERENCES app_user, updated_at timestamptz NOT NULL DEFAULT now(), row_version bigint NOT NULL DEFAULT 1,
 PRIMARY KEY(plan_id,branch_id)
);
-- Immutable revisions: full snapshot plus the old → new changes made by the editor.
CREATE TABLE scope_plan_revision (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), plan_id uuid NOT NULL REFERENCES scope_plan, revision integer NOT NULL CHECK(revision>0),
 state text NOT NULL, reason text NOT NULL, total_volume planned_units NOT NULL, total_value lyd NOT NULL CHECK(total_value>=0),
 snapshot jsonb NOT NULL, changes jsonb NOT NULL DEFAULT '[]'::jsonb,
 created_by uuid NOT NULL REFERENCES app_user, acting_role text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(plan_id,revision), UNIQUE(id,plan_id)
);
ALTER TABLE scope_plan ADD CONSTRAINT scope_plan_current_revision_fk FOREIGN KEY(current_revision_id,id) REFERENCES scope_plan_revision(id,plan_id);
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE ON scope_plan_revision FOR EACH ROW EXECUTE FUNCTION immutable_record();
CREATE TABLE scope_plan_reservation (
 plan_id uuid PRIMARY KEY REFERENCES scope_plan, revision_id uuid NOT NULL, budget_scope_id uuid NOT NULL REFERENCES budget_scope,
 segment_id uuid NOT NULL REFERENCES segment, amount lyd NOT NULL CHECK(amount>=0), updated_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(revision_id,plan_id) REFERENCES scope_plan_revision(id,plan_id)
);
CREATE INDEX scope_reservation_segment ON scope_plan_reservation(budget_scope_id,segment_id);
-- Every capacity check counts earlier-workflow and Director plans once each.
CREATE VIEW budget_commitment AS
 SELECT 'team'::text kind,plan_id,budget_scope_id,segment_id,amount FROM plan_reservation
 UNION ALL SELECT 'director',plan_id,budget_scope_id,segment_id,amount FROM scope_plan_reservation;
-- Append-only activity log. Names and values are captured at the moment of the action.
CREATE TABLE activity_log (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 actor_user_id uuid REFERENCES app_user, actor_name text NOT NULL, actor_role text NOT NULL, action text NOT NULL,
 plan_id uuid REFERENCES scope_plan, plan_name text, year integer,
 from_stage text, to_stage text, recipient_user_id uuid REFERENCES app_user, recipient_name text,
 comment text, plan_value lyd, plan_volume planned_units, details jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX activity_plan_time ON activity_log(plan_id,created_at);
CREATE INDEX activity_time ON activity_log(created_at);
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE ON activity_log FOR EACH ROW EXECUTE FUNCTION immutable_record();
CREATE TRIGGER immutable_truncate BEFORE TRUNCATE ON activity_log FOR EACH STATEMENT EXECUTE FUNCTION immutable_record();
CREATE INDEX scope_plan_state ON scope_plan(year_id,state);
CREATE INDEX scope_plan_reviewer ON scope_plan(current_reviewer_id) WHERE current_reviewer_id IS NOT NULL;
COMMIT;
