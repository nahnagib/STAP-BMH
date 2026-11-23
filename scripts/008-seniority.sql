BEGIN;
SET search_path TO stap,public;
ALTER TABLE person ADD COLUMN IF NOT EXISTS seniority text;
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='stap.person'::regclass AND conname='person_seniority_check') THEN
  ALTER TABLE person ADD CONSTRAINT person_seniority_check CHECK (seniority IN ('Senior','Junior'));
 END IF;
END $$;
COMMENT ON COLUMN person.seniority IS 'Admin classification. NULL means unclassified. Prognosis multiplies the history forecast by 1.5 for Senior or 0.5 for Junior.';
COMMIT;
