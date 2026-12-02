-- Reverts 022. A row's own seasonality is plan data; the table is dropped only when no row has one.
SET search_path TO stap,public;
DO $$BEGIN
 IF EXISTS (SELECT 1 FROM row_seasonality) THEN
  RAISE EXCEPTION 'Rows have their own seasonality. Keep migration 022 (reset them to the default first).';
 END IF;
END$$;
DROP TABLE row_seasonality;
