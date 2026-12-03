-- Reverts 025 (per-segment approval). Segment approvals are part of the plan history: refused once any segment went
-- past the Admin or was finalised. Otherwise the director-level approvals superseded by 025 are restored, the
-- per-segment Admin approvals are invalidated (kept, with their actions), and the new objects are removed. The
-- company_channel_id columns are kept (history); the old code ignores them.
SET search_path TO stap,public;
DO $$BEGIN
 IF EXISTS (SELECT 1 FROM segment_state WHERE status NOT IN ('BEING_SPLIT','AT_ADMIN')) THEN
  RAISE EXCEPTION 'Segments went past the Admin. Keep migration 025 (their approvals are part of the plan history).';
 END IF;
END$$;
UPDATE approval SET status='PENDING',row_version=row_version+1 WHERE status='SUPERSEDED' AND id IN (SELECT approval_id FROM approval_action WHERE action='SUPERSEDE' AND comment='Split into one Admin approval per segment (D-112).');
UPDATE approval SET status='INVALIDATED',row_version=row_version+1 WHERE company_channel_id IS NOT NULL AND status IN ('PENDING','APPROVED');
DROP TRIGGER segment_lock ON allocation;
DROP TRIGGER segment_lock ON row_seasonality;
DROP FUNCTION segment_not_finalized();
DROP TABLE segment_state;
DROP INDEX approval_segment_idx;
DROP INDEX approval_live;
CREATE UNIQUE INDEX approval_live ON approval(cycle_id,plan_version,stage,coalesce(org_node_id::text,'')) WHERE status IN ('PENDING','APPROVED');
ALTER TABLE approval DROP CONSTRAINT approval_segment;
