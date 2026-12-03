-- Per-segment approval (split-redesign Part 7, D-112…D-117). A segment is one company-channel cell (Majaal B2B, …).
-- Each segment moves on its own: being split → at the Admin → CCO → CFO → CEO → finalised. Overrides "no partial
-- plans" (D-32, spec §17).
--  * segment_state: one row per plan version and segment (missing row = being split).
--  * approval.company_channel_id: the segment an ADMIN / CCO / CFO / CEO approval is for (NULL = the consolidated
--    approvals of plans made before this migration). One live approval per segment, stage and version.
--  * revision_request.company_channel_id: the segment a return concerns.
--  * a finalised segment's targets cannot change (trigger on allocation and row_seasonality; plan delete still works).
-- Existing data: a channel plan already submitted to the Admin (director scope SUBMITTED, its approval waiting for
-- the Admin) becomes "at the Admin" in each of its segments, with one Admin approval per segment carrying the
-- director's submission hash ('scope:<hash>'); the director-level approval is SUPERSEDED (kept, with its actions).
-- A plan already past the Admin under the consolidated flow cannot be mapped: the migration stops and names it
-- (exception report), nothing is changed. Revert: scripts/down/025-segment-approval.down.sql
SET search_path TO stap,public;

DO $$DECLARE bad text;BEGIN
 SELECT string_agg(planning_year||' ('||status||')',', ') INTO bad FROM planning_cycle
  WHERE deleted_at IS NULL AND status IN ('PENDING_CCO','PENDING_CFO','PENDING_CEO','FINALIZING');
 IF bad IS NOT NULL THEN
  RAISE EXCEPTION 'Migration 025 cannot map plans that are already with the executives under the consolidated flow: %. Finish or return them first.',bad;
 END IF;
END$$;

ALTER TABLE approval ADD COLUMN company_channel_id uuid REFERENCES company_channel;
ALTER TABLE approval ADD CONSTRAINT approval_segment CHECK (company_channel_id IS NULL OR (stage IN ('ADMIN','CCO','CFO','CEO') AND org_node_id IS NULL));
DROP INDEX approval_live;
CREATE UNIQUE INDEX approval_live ON approval(cycle_id,plan_version,stage,coalesce(org_node_id::text,''),coalesce(company_channel_id::text,'')) WHERE status IN ('PENDING','APPROVED');
CREATE INDEX approval_segment_idx ON approval(cycle_id,plan_version,company_channel_id) WHERE company_channel_id IS NOT NULL;
ALTER TABLE revision_request ADD COLUMN company_channel_id uuid REFERENCES company_channel;

CREATE TABLE segment_state (
 cycle_id uuid NOT NULL REFERENCES planning_cycle ON DELETE CASCADE,
 plan_version integer NOT NULL,
 company_channel_id uuid NOT NULL REFERENCES company_channel,
 status text NOT NULL DEFAULT 'BEING_SPLIT' CHECK (status IN ('BEING_SPLIT','AT_ADMIN','PENDING_CCO','PENDING_CFO','PENDING_CEO','FINALIZED')),
 submitted_by uuid REFERENCES app_user, submitted_at timestamptz,
 returned_by uuid REFERENCES app_user, returned_role text, returned_at timestamptz, return_comment text,
 finalized_at timestamptz,
 updated_at timestamptz NOT NULL DEFAULT now(), row_version bigint NOT NULL DEFAULT 1,
 PRIMARY KEY (cycle_id,plan_version,company_channel_id),
 FOREIGN KEY (cycle_id,plan_version) REFERENCES plan_version ON DELETE CASCADE);
CREATE TRIGGER cycle_lock BEFORE INSERT OR UPDATE OR DELETE ON segment_state FOR EACH ROW EXECUTE FUNCTION cycle_not_finalized();

-- a finalised segment is locked (its monthly targets are published); plan delete (purge_plan) still removes it
CREATE FUNCTION segment_not_finalized() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE cid uuid; v integer; cc uuid;
BEGIN
 IF TG_OP='DELETE' THEN cid:=OLD.cycle_id;v:=OLD.plan_version;cc:=OLD.company_channel_id;ELSE cid:=NEW.cycle_id;v:=NEW.plan_version;cc:=NEW.company_channel_id;END IF;
 IF TG_OP='DELETE' AND stap.plan_purge_ok(cid) THEN RETURN OLD; END IF;
 IF EXISTS (SELECT 1 FROM stap.segment_state s WHERE s.cycle_id=cid AND s.plan_version=v AND s.company_channel_id=cc AND s.status='FINALIZED') THEN
  RAISE EXCEPTION 'This segment is finalised; its targets cannot change.';
 END IF;
 RETURN CASE WHEN TG_OP='DELETE' THEN OLD ELSE NEW END;
END $$;
CREATE TRIGGER segment_lock BEFORE INSERT OR UPDATE OR DELETE ON allocation FOR EACH ROW EXECUTE FUNCTION segment_not_finalized();
CREATE TRIGGER segment_lock BEFORE INSERT OR UPDATE OR DELETE ON row_seasonality FOR EACH ROW EXECUTE FUNCTION segment_not_finalized();

-- carry channel plans already submitted to the Admin into per-segment approvals
DO $$DECLARE a record; seg record; na uuid; ev uuid;BEGIN
 FOR a IN SELECT ap.*,n.segment_id seg,n.name node_name FROM approval ap JOIN org_node n ON n.id=ap.org_node_id
   JOIN planning_cycle p ON p.id=ap.cycle_id AND p.current_version=ap.plan_version
   WHERE ap.stage='SCOPE' AND ap.approver_role='ADMIN' AND ap.status IN ('PENDING','APPROVED') AND n.node_type='DIRECTOR'
    AND p.deleted_at IS NULL AND p.status IN ('ORGANIZATIONAL_REVIEW','ADMIN_REVIEW') LOOP
  FOR seg IN SELECT id FROM company_channel WHERE segment_id=a.seg AND active LOOP
   INSERT INTO segment_state(cycle_id,plan_version,company_channel_id,status,submitted_by,submitted_at) VALUES(a.cycle_id,a.plan_version,seg.id,'AT_ADMIN',a.submitted_by,a.submitted_at);
   INSERT INTO approval(cycle_id,plan_version,company_channel_id,stage,approver_role,data_hash,submitted_by,submitted_at)
    VALUES(a.cycle_id,a.plan_version,seg.id,'ADMIN','ADMIN','scope:'||a.data_hash,a.submitted_by,a.submitted_at) RETURNING id INTO na;
   INSERT INTO approval_action(approval_id,action,from_status,to_status,actor_role,comment) VALUES(na,'SUBMIT',NULL,'PENDING','System','Carried over from the channel plan submitted before per-segment approval (D-112).');
  END LOOP;
  UPDATE approval SET status='SUPERSEDED',row_version=row_version+1 WHERE id=a.id;
  INSERT INTO approval_action(approval_id,action,from_status,to_status,actor_role,comment) VALUES(a.id,'SUPERSEDE',a.status,'SUPERSEDED','System','Split into one Admin approval per segment (D-112).');
  INSERT INTO audit_event(acting_role,request_id,action,entity_type,entity_id,scope,changes,cycle_id,plan_version,before,after,comment,correlation_id,actor_name)
   VALUES('System',gen_random_uuid(),'SEGMENTS_CARRIED_OVER','approval',a.id,jsonb_build_object('node',a.org_node_id),'{}'::jsonb,a.cycle_id,a.plan_version,
    jsonb_build_object('status',a.status,'stage','SCOPE'),jsonb_build_object('segments','AT_ADMIN','node',a.node_name),'Migration 025: per-segment approval (D-112)',gen_random_uuid(),'System') RETURNING id INTO ev;
 END LOOP;
 -- the cycle status is the summary of its segments (D-115): a plan at the Admin review with segments still being split goes back to the organisational review
 UPDATE planning_cycle p SET status='ORGANIZATIONAL_REVIEW',row_version=row_version+1 WHERE p.deleted_at IS NULL AND p.status='ADMIN_REVIEW'
  AND EXISTS (SELECT 1 FROM company_channel cc WHERE cc.active AND NOT EXISTS (SELECT 1 FROM segment_state s WHERE s.cycle_id=p.id AND s.plan_version=p.current_version AND s.company_channel_id=cc.id));
END$$;
