import db from "../../models/database.js";
import { loadEnvironment } from "../../config/environment.js";

const email = String(process.argv[2] || "").trim().toLowerCase();

async function main() {
  if (!email || !email.includes("@")) throw new Error("Provide the approved development owner email as the only argument.");
  if (loadEnvironment() !== "development") throw new Error("Development mobile provisioning is restricted to development.");

  const database = (await db.query("SELECT current_database() AS database_name")).rows[0]?.database_name;
  if (database !== "salon_mobile_dev_db") throw new Error("Refusing to provision mobile access outside the approved development database.");

  await db.transaction(async (client) => {
    const owner = await client.query(
      `SELECT id, salon_id
         FROM users
        WHERE LOWER(BTRIM(email)) = $1
          AND LOWER(COALESCE(NULLIF(BTRIM(role), ''), '')) = 'owner'
          AND LOWER(COALESCE(NULLIF(BTRIM(status), ''), 'active')) = 'active'
          AND salon_id IS NOT NULL
        LIMIT 1`,
      [email],
    );
    if (!owner.rows[0]) throw new Error("The approved account is not an active owner with a salon relationship.");

    const { id: userId, salon_id: salonId } = owner.rows[0];
    const permissionRows = await client.query(
      `INSERT INTO mobile_permissions (code, description)
       VALUES
         ('dashboard:read', 'View the read-only mobile dashboard.'),
         ('dashboard:revenue:read', 'View authorised dashboard revenue.'),
         ('account:read', 'View the authenticated mobile account screen.')
       ON CONFLICT (code) DO UPDATE SET description = EXCLUDED.description
       RETURNING id, code`,
    );

    const role = await client.query(
      `INSERT INTO mobile_roles (salon_id, code, name, source_business_role, is_active)
       VALUES ($1, 'owner-readonly', 'Owner mobile read-only', 'owner', TRUE)
       ON CONFLICT (salon_id, code) DO UPDATE
         SET name = EXCLUDED.name,
             source_business_role = EXCLUDED.source_business_role,
             is_active = TRUE
       RETURNING id`,
      [salonId],
    );

    for (const permission of permissionRows.rows) {
      await client.query(
        `INSERT INTO mobile_role_permissions (salon_id, role_id, permission_id)
         VALUES ($1, $2, $3)
         ON CONFLICT (salon_id, role_id, permission_id) WHERE revoked_at IS NULL
         DO UPDATE SET revoked_at = NULL`,
        [salonId, role.rows[0].id, permission.id],
      );
    }

    await client.query(
      `INSERT INTO mobile_enrollments (salon_id, user_id)
       VALUES ($1, $2)
       ON CONFLICT (salon_id, user_id) DO UPDATE
         SET revoked_at = NULL,
             revoked_reason = NULL`,
      [salonId, userId],
    );
  });
  console.log("Approved development owner has been enrolled for the read-only mobile dashboard.");
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
