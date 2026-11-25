-- Per company-channel results of a forecast run (Category C remaining target, surplus, unresolved gap) and the
-- seasonality profile each cell used. Additive. Revert: scripts/down/017-forecast-cells.down.sql
SET search_path TO stap,public;
ALTER TABLE cycle_forecast_run ADD COLUMN cells jsonb NOT NULL DEFAULT '[]'::jsonb;
