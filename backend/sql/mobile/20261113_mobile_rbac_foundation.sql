-- Mobile RBAC and revocable-session foundation.
--
-- This migration is additive. It contains no default roles, permissions,
-- user assignments, credentials, or business-record changes.

BEGIN;

-- A composite key lets every tenant-owned mobile record prove that its user
-- belongs to the same salon. `users.id` remains the existing primary key.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.users'::regclass
      AND conname = 'users_id_salon_unique'
  ) THEN
    ALTER TABLE users
      ADD CONSTRAINT users_id_salon_unique UNIQUE (id, salon_id);
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS mobile_roles (
  id BIGSERIAL PRIMARY KEY,
  salon_id INTEGER NOT NULL REFERENCES salons(id) ON DELETE RESTRICT,
  code VARCHAR(80) NOT NULL CHECK (code ~ '^[a-z][a-z0-9:_-]{1,79}$'),
  name VARCHAR(160) NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT mobile_roles_salon_code_unique UNIQUE (salon_id, code),
  CONSTRAINT mobile_roles_id_salon_unique UNIQUE (id, salon_id)
);

CREATE TABLE IF NOT EXISTS mobile_permissions (
  id BIGSERIAL PRIMARY KEY,
  code VARCHAR(120) NOT NULL UNIQUE
    CHECK (code ~ '^[a-z][a-z0-9:_-]{1,119}$'),
  description TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS mobile_user_roles (
  id BIGSERIAL PRIMARY KEY,
  salon_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  role_id BIGINT NOT NULL,
  assigned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  revoked_at TIMESTAMPTZ,
  CONSTRAINT mobile_user_roles_user_salon_fkey
    FOREIGN KEY (user_id, salon_id)
    REFERENCES users(id, salon_id) ON DELETE RESTRICT,
  CONSTRAINT mobile_user_roles_role_salon_fkey
    FOREIGN KEY (role_id, salon_id)
    REFERENCES mobile_roles(id, salon_id) ON DELETE RESTRICT
);

CREATE UNIQUE INDEX IF NOT EXISTS mobile_user_roles_active_unique
  ON mobile_user_roles (salon_id, user_id, role_id)
  WHERE revoked_at IS NULL;

CREATE INDEX IF NOT EXISTS mobile_user_roles_lookup_idx
  ON mobile_user_roles (salon_id, user_id)
  WHERE revoked_at IS NULL;

CREATE TABLE IF NOT EXISTS mobile_role_permissions (
  id BIGSERIAL PRIMARY KEY,
  salon_id INTEGER NOT NULL,
  role_id BIGINT NOT NULL,
  permission_id BIGINT NOT NULL REFERENCES mobile_permissions(id) ON DELETE RESTRICT,
  granted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  revoked_at TIMESTAMPTZ,
  CONSTRAINT mobile_role_permissions_role_salon_fkey
    FOREIGN KEY (role_id, salon_id)
    REFERENCES mobile_roles(id, salon_id) ON DELETE RESTRICT
);

CREATE UNIQUE INDEX IF NOT EXISTS mobile_role_permissions_active_unique
  ON mobile_role_permissions (salon_id, role_id, permission_id)
  WHERE revoked_at IS NULL;

CREATE INDEX IF NOT EXISTS mobile_role_permissions_lookup_idx
  ON mobile_role_permissions (salon_id, role_id)
  WHERE revoked_at IS NULL;

-- The application creates UUIDs and cryptographically random bearer tokens.
-- PostgreSQL stores only the HMAC-SHA-256 token digest, never the raw token.
CREATE TABLE IF NOT EXISTS mobile_sessions (
  id UUID PRIMARY KEY,
  salon_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  token_hash CHAR(64) NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  issued_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL,
  last_seen_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ,
  revoke_reason VARCHAR(120),
  device_label VARCHAR(160),
  CONSTRAINT mobile_sessions_user_salon_fkey
    FOREIGN KEY (user_id, salon_id)
    REFERENCES users(id, salon_id) ON DELETE RESTRICT,
  CONSTRAINT mobile_sessions_expiry_check CHECK (expires_at > issued_at)
);

CREATE INDEX IF NOT EXISTS mobile_sessions_active_lookup_idx
  ON mobile_sessions (token_hash, expires_at)
  WHERE revoked_at IS NULL;

CREATE INDEX IF NOT EXISTS mobile_sessions_user_idx
  ON mobile_sessions (salon_id, user_id, expires_at DESC);

COMMIT;
