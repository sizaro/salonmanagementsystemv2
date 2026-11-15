-- Mobile login and explicit-enrollment controls.
--
-- This is additive. It never copies existing users, password hashes, or web
-- roles into mobile tables. An account has no mobile access until it is
-- explicitly enrolled and a database-configured role resolves to permissions.

BEGIN;

CREATE TABLE IF NOT EXISTS mobile_enrollments (
  id BIGSERIAL PRIMARY KEY,
  salon_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  enrolled_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  revoked_at TIMESTAMPTZ,
  revoked_reason VARCHAR(120),
  CONSTRAINT mobile_enrollments_user_salon_fkey
    FOREIGN KEY (user_id, salon_id)
    REFERENCES users(id, salon_id) ON DELETE RESTRICT,
  CONSTRAINT mobile_enrollments_user_salon_unique UNIQUE (salon_id, user_id)
);

CREATE INDEX IF NOT EXISTS mobile_enrollments_active_lookup_idx
  ON mobile_enrollments (salon_id, user_id)
  WHERE revoked_at IS NULL;

ALTER TABLE mobile_roles
  ADD COLUMN IF NOT EXISTS source_business_role VARCHAR(80);

-- A business-role mapping is a default only. An active mobile_user_roles row
-- is an explicit replacement override, never an additional permission grant.
CREATE UNIQUE INDEX IF NOT EXISTS mobile_roles_active_default_business_role_unique
  ON mobile_roles (salon_id, LOWER(source_business_role))
  WHERE is_active = TRUE AND source_business_role IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS mobile_user_roles_one_active_override_per_user
  ON mobile_user_roles (salon_id, user_id)
  WHERE revoked_at IS NULL;

-- Comparing a keyed fingerprint of the current bcrypt value makes a password
-- change invalidate every existing mobile session without storing a password.
ALTER TABLE mobile_sessions
  ADD COLUMN IF NOT EXISTS credential_fingerprint CHAR(64);

ALTER TABLE mobile_sessions
  DROP CONSTRAINT IF EXISTS mobile_sessions_credential_fingerprint_check;
ALTER TABLE mobile_sessions
  ADD CONSTRAINT mobile_sessions_credential_fingerprint_check
  CHECK (
    credential_fingerprint IS NULL
    OR credential_fingerprint ~ '^[0-9a-f]{64}$'
  );

COMMIT;
