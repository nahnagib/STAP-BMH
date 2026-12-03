-- Reverts 026. Rows planned in volume keep their figures and are marked VALUE_VOLUME (value and volume both stored),
-- so no number changes.
SET search_path TO stap,public;
UPDATE allocation SET input_mode='VALUE_VOLUME' WHERE input_mode='VOLUME';
ALTER TABLE allocation DROP CONSTRAINT allocation_input_mode_check;
ALTER TABLE allocation ADD CONSTRAINT allocation_input_mode_check CHECK (input_mode IN ('VALUE','VALUE_ASP','VALUE_VOLUME'));
