import db from "../../models/database.js";

const activeUserPredicate = "LOWER(COALESCE(NULLIF(BTRIM(u.status), ''), 'active')) = 'active'";

export async function findUserIdentityByEmail(email) {
  const { rows } = await db.query(
    `SELECT u.id, u.salon_id, u.first_name, u.last_name, u.email, u.password,
            u.role, u.status
       FROM users u
      WHERE LOWER(BTRIM(u.email)) = LOWER(BTRIM($1))
      LIMIT 1`,
    [email],
  );
  return rows[0] || null;
}

export async function resolveMobileAccess({ userId, salonId }) {
  const { rows } = await db.query(
    `WITH identity AS (
       SELECT u.id, u.salon_id, u.first_name, u.last_name, u.email, u.password,
              u.role, u.status
         FROM users u
         JOIN mobile_enrollments me
           ON me.user_id = u.id
          AND me.salon_id = u.salon_id
          AND me.revoked_at IS NULL
        WHERE u.id = $1
          AND u.salon_id = $2
          AND ${activeUserPredicate}
     ),
     override_role AS (
       SELECT mur.role_id
         FROM mobile_user_roles mur
        WHERE mur.user_id = $1
          AND mur.salon_id = $2
          AND mur.revoked_at IS NULL
        LIMIT 1
     ),
     selected_role AS (
       SELECT mr.id, mr.code, mr.name
         FROM override_role chosen
         JOIN mobile_roles mr
           ON mr.id = chosen.role_id
          AND mr.salon_id = $2
          AND mr.is_active = TRUE
       UNION ALL
       SELECT mr.id, mr.code, mr.name
         FROM identity i
         JOIN mobile_roles mr
           ON mr.salon_id = i.salon_id
          AND mr.is_active = TRUE
          AND LOWER(BTRIM(mr.source_business_role)) = LOWER(BTRIM(i.role))
        WHERE NOT EXISTS (SELECT 1 FROM override_role)
     )
     SELECT i.id AS user_id, i.salon_id, i.first_name, i.last_name, i.email,
            i.password, i.role AS business_role, i.status,
            sr.id AS mobile_role_id, sr.code AS mobile_role_code,
            COALESCE(
              ARRAY_AGG(DISTINCT mp.code) FILTER (
                WHERE mp.id IS NOT NULL AND mp.is_active = TRUE AND mrp.revoked_at IS NULL
              ),
              '{}'::varchar[]
            ) AS permissions
       FROM identity i
       JOIN selected_role sr ON TRUE
       LEFT JOIN mobile_role_permissions mrp
         ON mrp.salon_id = i.salon_id
        AND mrp.role_id = sr.id
        AND mrp.revoked_at IS NULL
       LEFT JOIN mobile_permissions mp ON mp.id = mrp.permission_id
      GROUP BY i.id, i.salon_id, i.first_name, i.last_name, i.email, i.password,
               i.role, i.status, sr.id, sr.code`,
    [userId, salonId],
  );

  const access = rows[0] || null;
  // A role without at least one active permission is a denied enrollment.
  return access && access.permissions.length ? access : null;
}

export async function createMobileSession({ id, salonId, userId, tokenHash, credentialFingerprint, expiresAt, deviceLabel }) {
  await db.query(
    `INSERT INTO mobile_sessions (
       id, salon_id, user_id, token_hash, credential_fingerprint, expires_at, device_label
     ) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [id, salonId, userId, tokenHash, credentialFingerprint, expiresAt, deviceLabel || null],
  );
}

export async function findActiveMobileSession(tokenHash) {
  const { rows } = await db.query(
    `SELECT ms.id, ms.salon_id, ms.user_id, ms.expires_at, ms.revoked_at,
            ms.credential_fingerprint
       FROM mobile_sessions ms
      WHERE ms.token_hash = $1
      LIMIT 1`,
    [tokenHash],
  );
  return rows[0] || null;
}

export async function touchMobileSession(id) {
  await db.query(
    `UPDATE mobile_sessions
        SET last_seen_at = NOW()
      WHERE id = $1
        AND revoked_at IS NULL`,
    [id],
  );
}

export async function revokeMobileSession(id, reason) {
  await db.query(
    `UPDATE mobile_sessions
        SET revoked_at = COALESCE(revoked_at, NOW()),
            revoke_reason = COALESCE(revoke_reason, $2)
      WHERE id = $1`,
    [id, reason],
  );
}
