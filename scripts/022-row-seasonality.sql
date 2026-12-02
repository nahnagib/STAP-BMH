-- Editable seasonality per row (split-redesign Part 3, D-101): the person who sets a row's target may give that row
-- (a person or a team, in one company-channel cell, in one plan version) its own 12 monthly percentages. A separate
-- record: the system seasonality (seasonality_profile) is never overwritten. A row without a record uses its parent
-- row's seasonality, up to the system seasonality of the cell. Changes are audited (SEASONALITY_SET, before/after).
-- Additive: no existing row is changed or dropped. Plan delete removes these rows with the plan (ON DELETE CASCADE
-- from planning_cycle / org_node). Revert: scripts/down/022-row-seasonality.down.sql
SET search_path TO stap,public;
CREATE TABLE row_seasonality (
 cycle_id uuid NOT NULL REFERENCES planning_cycle ON DELETE CASCADE,
 plan_version integer NOT NULL,
 org_node_id uuid NOT NULL REFERENCES org_node ON DELETE CASCADE,
 company_channel_id uuid NOT NULL REFERENCES company_channel,
 pcts numeric(5,2)[] NOT NULL CHECK (array_length(pcts,1)=12 AND 0<=ALL(pcts) AND 100>=ALL(pcts)),
 updated_by uuid REFERENCES app_user,
 updated_at timestamptz NOT NULL DEFAULT now(),
 row_version integer NOT NULL DEFAULT 1,
 PRIMARY KEY (cycle_id,plan_version,org_node_id,company_channel_id)
);
