SET search_path TO stap,public;
CREATE TABLE IF NOT EXISTS local_credential (
 user_id uuid PRIMARY KEY REFERENCES app_user,
 password_hash text NOT NULL, changed_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS login_throttle (
 identity_hash text PRIMARY KEY, attempts integer NOT NULL DEFAULT 0,
 window_start timestamptz NOT NULL DEFAULT now(), blocked_until timestamptz
);
CREATE TABLE IF NOT EXISTS local_settings (
 key text PRIMARY KEY, value jsonb NOT NULL, row_version bigint NOT NULL DEFAULT 1
);
CREATE INDEX IF NOT EXISTS plan_state_year ON plan(year_id,state);
CREATE INDEX IF NOT EXISTS plan_assignment_manager ON planning_assignment(year_id,manager_user_id);
CREATE INDEX IF NOT EXISTS role_user_year ON role_assignment(user_id,year_id) WHERE active;
CREATE INDEX IF NOT EXISTS actual_person_month ON actual_observation(person_id,month);
CREATE INDEX IF NOT EXISTS stage_reviewer ON approval_stage(reviewer_user_id,cycle_id);
CREATE INDEX IF NOT EXISTS session_by_user ON app_session(user_id);
-- Key changes are never allowed once an entity is referenced.
CREATE OR REPLACE FUNCTION stable_code() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN IF NEW.code IS DISTINCT FROM OLD.code THEN RAISE EXCEPTION 'stable code cannot be changed'; END IF; RETURN NEW; END $$;
DROP TRIGGER IF EXISTS stable_company_code ON company;
CREATE TRIGGER stable_company_code BEFORE UPDATE ON company FOR EACH ROW EXECUTE FUNCTION stable_code();
DROP TRIGGER IF EXISTS stable_segment_code ON segment;
CREATE TRIGGER stable_segment_code BEFORE UPDATE ON segment FOR EACH ROW EXECUTE FUNCTION stable_code();
DROP TRIGGER IF EXISTS stable_branch_code ON branch;
CREATE TRIGGER stable_branch_code BEFORE UPDATE ON branch FOR EACH ROW EXECUTE FUNCTION stable_code();
