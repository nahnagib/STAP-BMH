-- CR-03: one plan per planning year and segment across every company, the full cycle
-- Director → Managers → Director → Admin check → CCO → CFO → CEO, and rejections that
-- restart the approvals. Additive only: no existing row is changed.
BEGIN;
SET search_path TO stap,public;
-- Segment plans leave the company blank; per-company plans from CR-01/CR-02 keep theirs.
ALTER TABLE scope_plan ALTER COLUMN company_id DROP NOT NULL;
ALTER TABLE scope_plan DROP CONSTRAINT scope_plan_state_check;
ALTER TABLE scope_plan ADD CONSTRAINT scope_plan_state_check CHECK(state IN ('draft','with_managers','director_review','admin_check','pending_cco','pending_cfo','pending_ceo','declined','approved'));
ALTER TABLE scope_plan ADD CONSTRAINT scope_plan_segment_state CHECK(company_id IS NOT NULL OR state<>'declined');
-- Each rejection starts a new approval cycle; approvals from earlier cycles are superseded.
ALTER TABLE scope_plan ADD COLUMN cycle integer NOT NULL DEFAULT 1 CHECK(cycle>0), ADD COLUMN issued_at timestamptz;
CREATE UNIQUE INDEX scope_plan_one_per_segment ON scope_plan(year_id,segment_id) WHERE company_id IS NULL;
-- Manager submission time, open rejection and the changes others made to the Manager's numbers.
ALTER TABLE scope_plan_branch
 ADD COLUMN submitted_at timestamptz,
 ADD COLUMN rejection jsonb,
 ADD COLUMN change_notes jsonb NOT NULL DEFAULT '[]'::jsonb;
-- One reservation per company covered by a segment plan.
CREATE TABLE segment_plan_reservation (
 plan_id uuid NOT NULL REFERENCES scope_plan, budget_scope_id uuid NOT NULL REFERENCES budget_scope, segment_id uuid NOT NULL REFERENCES segment,
 revision_id uuid NOT NULL, amount lyd NOT NULL CHECK(amount>=0), updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(plan_id,budget_scope_id),
 FOREIGN KEY(revision_id,plan_id) REFERENCES scope_plan_revision(id,plan_id)
);
CREATE INDEX segment_reservation_scope ON segment_plan_reservation(budget_scope_id,segment_id);
-- Per-company plans that never reached CEO approval are frozen history and no longer hold budget.
CREATE OR REPLACE VIEW budget_commitment AS
 SELECT 'team'::text kind,plan_id,budget_scope_id,segment_id,amount FROM plan_reservation
 UNION ALL SELECT 'director',r.plan_id,r.budget_scope_id,r.segment_id,r.amount FROM scope_plan_reservation r JOIN scope_plan p ON p.id=r.plan_id WHERE p.state='approved'
 UNION ALL SELECT 'segment',plan_id,budget_scope_id,segment_id,amount FROM segment_plan_reservation;
-- Exactly one active segment Director (company and branch blank) per planning year and segment.
CREATE UNIQUE INDEX one_segment_director ON role_assignment(year_id,segment_id) WHERE role='Sales Director' AND active AND company_id IS NULL AND branch_id IS NULL AND segment_id IS NOT NULL;
COMMIT;
