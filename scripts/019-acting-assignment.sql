-- "Act as" for an empty level (D-73): a Director (or a Manager) may work one team whose manager / Team Leader slot
-- is empty, in one cycle. One row per acting period; it ends when the person stops or the slot is filled.
-- Additive: no existing row is changed or dropped. Revert: scripts/down/019-acting-assignment.down.sql
SET search_path TO stap,public;
CREATE TABLE acting_assignment (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 cycle_id uuid NOT NULL REFERENCES planning_cycle,
 org_node_id uuid NOT NULL REFERENCES org_node,
 employee_key integer NOT NULL REFERENCES employee,
 acting_as text NOT NULL CHECK (acting_as IN ('MANAGER','TEAM_LEADER')),
 started_by uuid NOT NULL REFERENCES app_user,
 started_at timestamptz NOT NULL DEFAULT now(),
 ended_at timestamptz,
 ended_by uuid REFERENCES app_user,
 ended_reason text CHECK (ended_reason IN ('STOPPED','SLOT_FILLED'))
);
CREATE UNIQUE INDEX acting_assignment_open ON acting_assignment(cycle_id,org_node_id) WHERE ended_at IS NULL;
