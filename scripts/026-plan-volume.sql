-- The plan is made in VOLUME (D-119): a row's target volume is what the person types; its value = volume × the row's
-- ASP 2027 is derived. New input mode 'VOLUME' for those rows. Existing rows keep their mode (typed in value); the
-- one-off conversion of saved drafts to volume is a separate, reviewed step (scripts/convert-plan-volume.mjs).
-- Revert: scripts/down/026-plan-volume.down.sql
SET search_path TO stap,public;
ALTER TABLE allocation DROP CONSTRAINT allocation_input_mode_check;
ALTER TABLE allocation ADD CONSTRAINT allocation_input_mode_check CHECK (input_mode IN ('VALUE','VALUE_ASP','VALUE_VOLUME','VOLUME'));
