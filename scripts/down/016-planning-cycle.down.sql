-- Reverts 016-planning-cycle.sql. DESTROYS every planning-cycle record (cycles, workforce, allocations, approvals,
-- monthly targets) and the structured audit columns. Back up first (npm run backup). Legacy tables are untouched.
SET search_path TO stap,public;
DROP TRIGGER IF EXISTS immutable_truncate ON audit_event;
DROP INDEX IF EXISTS audit_cycle_time;
-- audit_event is append-only (row trigger); dropping columns does not fire it.
ALTER TABLE audit_event DROP COLUMN IF EXISTS cycle_id, DROP COLUMN IF EXISTS plan_version, DROP COLUMN IF EXISTS before,
 DROP COLUMN IF EXISTS after, DROP COLUMN IF EXISTS comment, DROP COLUMN IF EXISTS correlation_id, DROP COLUMN IF EXISTS actor_name;
DROP TABLE IF EXISTS monthly_target, revision_request, approval_action, approval, scope_state, allocation,
 cycle_forecast_line, cycle_forecast_run, seasonality_profile, workforce_gate, org_node, workforce_member, reference_total, reference_target,
 plan_version, cycle_config_version, planning_cycle, company_channel, unit_of_measure CASCADE;
DROP FUNCTION IF EXISTS cycle_not_finalized();
DELETE FROM role_assignment WHERE role='Salesperson';
ALTER TABLE role_assignment DROP CONSTRAINT IF EXISTS role_assignment_role_check;
ALTER TABLE role_assignment ADD CONSTRAINT role_assignment_role_check CHECK (role IN ('Admin','Director','Sales Manager','Team Leader','CCO','CFO','CEO'));
ALTER TABLE role_assignment DROP CONSTRAINT IF EXISTS role_assignment_check;
ALTER TABLE role_assignment ADD CONSTRAINT role_assignment_check CHECK ((role IN ('Director','Sales Manager','Team Leader')) = (employee_key IS NOT NULL));
