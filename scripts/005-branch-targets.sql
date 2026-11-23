-- CR-02: freeze the Director's branch targets for the Manager's split. Additive only.
BEGIN;
SET search_path TO stap,public;
ALTER TABLE scope_plan_branch
 ADD COLUMN target_volume planned_units,
 ADD COLUMN target_value lyd,
 ADD COLUMN target_asp asp_rate,
 ADD COLUMN target_seasonality jsonb CHECK(target_seasonality IS NULL OR valid_seasonality(target_seasonality)),
 ADD COLUMN blocked_reason text;
COMMIT;
