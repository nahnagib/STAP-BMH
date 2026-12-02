-- "Send it to the team" and sending again (split-redesign Part 4, D-102): one row per send of a level, with what was
-- sent (snapshot: every row's target and seasonality per company-channel) and, for a send that overwrote numbers the
-- next level already had, the list of changes (old → new) and the state of each affected person. The allocation rows
-- stay the source of the figures; this is the record of what was handed down and when. Plan delete removes these rows
-- with the plan (ON DELETE CASCADE). Additive. Revert: scripts/down/023-target-send.down.sql
SET search_path TO stap,public;
CREATE TABLE target_send (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 cycle_id uuid NOT NULL REFERENCES planning_cycle ON DELETE CASCADE,
 plan_version integer NOT NULL,
 org_node_id uuid NOT NULL REFERENCES org_node ON DELETE CASCADE,
 kind text NOT NULL CHECK (kind IN ('FIRST','RESEND')),
 snapshot jsonb NOT NULL,
 changes jsonb,
 sent_by uuid REFERENCES app_user,
 sent_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX target_send_node ON target_send(cycle_id,plan_version,org_node_id,sent_at);
