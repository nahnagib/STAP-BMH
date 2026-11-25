SET search_path TO stap,public;
ALTER TABLE cycle_forecast_run DROP COLUMN IF EXISTS cells;
