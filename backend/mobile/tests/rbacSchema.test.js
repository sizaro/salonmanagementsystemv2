import assert from "node:assert/strict";
import test from "node:test";
import dotenv from "dotenv";
import { Pool } from "pg";

import { databaseSslConfig, loadEnvironment } from "../../config/environment.js";

loadEnvironment();
const canRunDevelopmentDatabaseTest =
  process.env.NODE_ENV === "development" &&
  process.env.MOBILE_RBAC_TEST_DATABASE === "true";

test(
  "the opted-in development database has the mobile RBAC constraints",
  { skip: canRunDevelopmentDatabaseTest ? false : "Set MOBILE_RBAC_TEST_DATABASE=true in development to run this database test." },
  async () => {
    const pool = new Pool({
      connectionString: process.env.DATABASE_URL,
      ssl: databaseSslConfig(),
    });

    try {
      const { rows } = await pool.query(
        `SELECT table_name
         FROM information_schema.tables
         WHERE table_schema = current_schema()
           AND table_name = ANY($1::text[])
         ORDER BY table_name`,
        [[
          "mobile_permissions",
          "mobile_enrollments",
          "mobile_role_permissions",
          "mobile_roles",
          "mobile_sessions",
          "mobile_user_roles",
        ]],
      );

      assert.deepEqual(rows.map((row) => row.table_name), [
        "mobile_enrollments",
        "mobile_permissions",
        "mobile_role_permissions",
        "mobile_roles",
        "mobile_sessions",
        "mobile_user_roles",
      ]);

      const constraints = await pool.query(
        `SELECT conname
         FROM pg_constraint
         WHERE conname = ANY($1::text[])
         ORDER BY conname`,
        [[
          "mobile_roles_id_salon_unique",
          "mobile_sessions_user_salon_fkey",
          "mobile_user_roles_role_salon_fkey",
          "mobile_user_roles_user_salon_fkey",
          "users_id_salon_unique",
        ]],
      );

      assert.equal(constraints.rowCount, 5);

      const loginColumns = await pool.query(
        `SELECT column_name
           FROM information_schema.columns
          WHERE table_schema = current_schema()
            AND table_name = 'mobile_sessions'
            AND column_name = 'credential_fingerprint'`,
      );
      assert.equal(loginColumns.rowCount, 1);
    } finally {
      await pool.end();
    }
  },
);
