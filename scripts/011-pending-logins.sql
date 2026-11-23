-- Logins for Directors, Managers and Team Leaders are created by the V4 import without an email or password.
-- The Admin types the email when issuing the one-time password (answer 3), so email stays empty until then.
SET search_path TO stap,public;
ALTER TABLE app_user ALTER COLUMN email DROP NOT NULL;
ALTER TABLE app_user ADD CONSTRAINT email_format CHECK (email IS NULL OR email ~ '^\S+@\S+\.\S+$');
