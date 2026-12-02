-- Reverts 021: the plan tables' append-only triggers and the finalized lock go back to refusing every change; the
-- purge function is removed. No data is changed (plans deleted while 021 was applied stay deleted; their audit stays).
SET search_path TO stap,public;
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['cycle_config_version','seasonality_profile','cycle_forecast_run','cycle_forecast_line','approval_action','monthly_target'] LOOP
  EXECUTE format('DROP TRIGGER immutable ON stap.%I',t);
  EXECUTE format('CREATE TRIGGER immutable BEFORE UPDATE OR DELETE ON stap.%I FOR EACH ROW EXECUTE FUNCTION stap.immutable_record()',t);
 END LOOP;
END $$;
CREATE OR REPLACE FUNCTION cycle_not_finalized() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE cid uuid; st text;
BEGIN
 cid:=CASE WHEN TG_OP='DELETE' THEN OLD.cycle_id ELSE NEW.cycle_id END;
 SELECT status INTO st FROM stap.planning_cycle WHERE id=cid;
 IF st='FINALIZED' THEN RAISE EXCEPTION 'The planning cycle is finalized; its plan cannot change.'; END IF;
 RETURN CASE WHEN TG_OP='DELETE' THEN OLD ELSE NEW END;
END $$;
DROP FUNCTION purge_plan(uuid);
DROP FUNCTION plan_immutable_record();
DROP FUNCTION plan_purge_ok(uuid);
