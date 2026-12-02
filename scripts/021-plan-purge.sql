-- Plan delete removes the whole plan (D-97, D-96): every row that belongs to one planning cycle — versions, reference
-- targets, workforce and its snapshots, forecasts, seasonality, allocations, scope statuses, approvals with their
-- actions (returns and comments), revision requests, act-as periods, monthly targets, configuration versions, queued
-- notifications — in ONE call inside the caller's transaction: all of it goes or nothing does. Kept: sales history,
-- employees, users, the organisation outside the plan, the audit trail and the activity log (D-79; audit_event has no
-- foreign key to the plan and is never touched here).
-- The append-only triggers of the plan's own tables (and the finalized lock, invariant 18) now let exactly one thing
-- through: a DELETE made by stap.purge_plan for the cycle it is purging (a transaction-local setting checked together
-- with the function owner's identity). The app role still has no DELETE privilege on the append-only tables; only
-- purge_plan (SECURITY DEFINER) can remove them. Updates stay refused. audit_event / activity_log keep immutable_record.
-- Additive and reversible: scripts/down/021-plan-purge.down.sql. No data is changed by this migration.
SET search_path TO stap,public;

-- true only inside stap.purge_plan(cid): the setting names this cycle and the code runs as the function's owner
CREATE FUNCTION plan_purge_ok(cid uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT cid IS NOT NULL AND coalesce(current_setting('stap.purge_cycle',true),'')=cid::text
  AND current_user=(SELECT pg_get_userbyid(p.proowner) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='stap' AND p.proname='purge_plan' LIMIT 1)
$$;

-- append-only plan records: refused, except the purge of their own cycle
CREATE FUNCTION plan_immutable_record() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE cid uuid;
BEGIN
 IF TG_OP='DELETE' THEN
  IF TG_TABLE_NAME='cycle_forecast_line' THEN SELECT cycle_id INTO cid FROM stap.cycle_forecast_run WHERE id=OLD.run_id;
  ELSIF TG_TABLE_NAME='approval_action' THEN SELECT cycle_id INTO cid FROM stap.approval WHERE id=OLD.approval_id;
  ELSE cid:=OLD.cycle_id; END IF;
  IF stap.plan_purge_ok(cid) THEN RETURN OLD; END IF;
 END IF;
 RAISE EXCEPTION 'append-only record cannot be changed';
END $$;
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['cycle_config_version','seasonality_profile','cycle_forecast_run','cycle_forecast_line','approval_action','monthly_target'] LOOP
  EXECUTE format('DROP TRIGGER immutable ON stap.%I',t);
  EXECUTE format('CREATE TRIGGER immutable BEFORE UPDATE OR DELETE ON stap.%I FOR EACH ROW EXECUTE FUNCTION stap.plan_immutable_record()',t);
 END LOOP;
END $$;

-- invariant 18 (a finalized cycle is immutable) — unchanged, except the purge of that cycle
CREATE OR REPLACE FUNCTION cycle_not_finalized() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE cid uuid; st text;
BEGIN
 cid:=CASE WHEN TG_OP='DELETE' THEN OLD.cycle_id ELSE NEW.cycle_id END;
 IF TG_OP='DELETE' AND stap.plan_purge_ok(cid) THEN RETURN OLD; END IF;
 SELECT status INTO st FROM stap.planning_cycle WHERE id=cid;
 IF st='FINALIZED' THEN RAISE EXCEPTION 'The planning cycle is finalized; its plan cannot change.'; END IF;
 RETURN CASE WHEN TG_OP='DELETE' THEN OLD ELSE NEW END;
END $$;

-- The purge itself: children first, then the plan row. Returns the number of rows removed per table.
CREATE FUNCTION purge_plan(p_cycle uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=stap,public AS $$
DECLARE n integer; r jsonb:='{}'::jsonb;
BEGIN
 IF p_cycle IS NULL OR NOT EXISTS(SELECT 1 FROM planning_cycle WHERE id=p_cycle) THEN RAISE EXCEPTION 'Planning cycle not found.'; END IF;
 PERFORM set_config('stap.purge_cycle',p_cycle::text,true);
 DELETE FROM notification_outbox o USING audit_event e WHERE o.event_id=e.id AND e.cycle_id=p_cycle; GET DIAGNOSTICS n=ROW_COUNT; r:=r||jsonb_build_object('notifications',n);
 DELETE FROM monthly_target WHERE cycle_id=p_cycle; GET DIAGNOSTICS n=ROW_COUNT; r:=r||jsonb_build_object('monthlyTargets',n);
 DELETE FROM approval_action x USING approval a WHERE x.approval_id=a.id AND a.cycle_id=p_cycle; GET DIAGNOSTICS n=ROW_COUNT; r:=r||jsonb_build_object('approvalActions',n);
 DELETE FROM approval WHERE cycle_id=p_cycle; GET DIAGNOSTICS n=ROW_COUNT; r:=r||jsonb_build_object('approvals',n);
 DELETE FROM revision_request WHERE cycle_id=p_cycle; GET DIAGNOSTICS n=ROW_COUNT; r:=r||jsonb_build_object('revisionRequests',n);
 DELETE FROM acting_assignment WHERE cycle_id=p_cycle; GET DIAGNOSTICS n=ROW_COUNT; r:=r||jsonb_build_object('actingPeriods',n);
 DELETE FROM scope_state WHERE cycle_id=p_cycle; GET DIAGNOSTICS n=ROW_COUNT; r:=r||jsonb_build_object('scopeStatuses',n);
 DELETE FROM allocation WHERE cycle_id=p_cycle; GET DIAGNOSTICS n=ROW_COUNT; r:=r||jsonb_build_object('allocations',n);
 DELETE FROM workforce_gate WHERE cycle_id=p_cycle; GET DIAGNOSTICS n=ROW_COUNT; r:=r||jsonb_build_object('workforceGates',n);
 DELETE FROM cycle_forecast_line l USING cycle_forecast_run f WHERE l.run_id=f.id AND f.cycle_id=p_cycle; GET DIAGNOSTICS n=ROW_COUNT; r:=r||jsonb_build_object('forecastLines',n);
 DELETE FROM plan_version WHERE cycle_id=p_cycle; GET DIAGNOSTICS n=ROW_COUNT; r:=r||jsonb_build_object('planVersions',n);
 DELETE FROM cycle_forecast_run WHERE cycle_id=p_cycle; GET DIAGNOSTICS n=ROW_COUNT; r:=r||jsonb_build_object('forecastRuns',n);
 DELETE FROM seasonality_profile WHERE cycle_id=p_cycle; GET DIAGNOSTICS n=ROW_COUNT; r:=r||jsonb_build_object('seasonality',n);
 DELETE FROM reference_target WHERE cycle_id=p_cycle; GET DIAGNOSTICS n=ROW_COUNT; r:=r||jsonb_build_object('referenceTargets',n);
 DELETE FROM reference_total WHERE cycle_id=p_cycle; GET DIAGNOSTICS n=ROW_COUNT; r:=r||jsonb_build_object('referenceTotals',n);
 DELETE FROM org_node WHERE cycle_id=p_cycle; GET DIAGNOSTICS n=ROW_COUNT; r:=r||jsonb_build_object('orgNodes',n);
 DELETE FROM workforce_member WHERE cycle_id=p_cycle; GET DIAGNOSTICS n=ROW_COUNT; r:=r||jsonb_build_object('workforce',n);
 DELETE FROM cycle_config_version WHERE cycle_id=p_cycle; GET DIAGNOSTICS n=ROW_COUNT; r:=r||jsonb_build_object('configVersions',n);
 DELETE FROM planning_cycle WHERE id=p_cycle;
 PERFORM set_config('stap.purge_cycle','',true);
 RETURN r;
END $$;
