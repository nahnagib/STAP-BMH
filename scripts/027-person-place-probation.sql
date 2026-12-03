-- New hire / person details (VOLUME_PLAN Part 5, D-125): city and country of a person, and an optional override of the
-- probation end (the calculated end = start + probation months − 1 day, D-01). Nullable: existing people keep NULL
-- (shown N/A). The people import fills employee.city / employee.country; a workforce row may set its own.
-- Revert: scripts/down/027-person-place-probation.down.sql
SET search_path TO stap,public;
ALTER TABLE workforce_member ADD COLUMN city text, ADD COLUMN country text, ADD COLUMN probation_end_date date;
ALTER TABLE workforce_member ADD CONSTRAINT workforce_probation_after_start CHECK (probation_end_date IS NULL OR expected_joining_date IS NULL OR probation_end_date>=expected_joining_date);
ALTER TABLE employee ADD COLUMN city text, ADD COLUMN country text;
