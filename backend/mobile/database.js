import { Pool } from "pg";

import { loadEnvironment } from "../config/environment.js";

let pool = null;

function unavailable() {
  return Object.assign(new Error("Mobile access is unavailable."), { statusCode: 503, expose: true });
}

export function getMobileDatabaseConfig(environment = process.env) {
  loadEnvironment();
  const connectionString = String(environment.MOBILE_DATABASE_URL || "").trim();
  const tlsRequired = ["1", "true", "require"].includes(
    String(environment.MOBILE_DATABASE_SSL || "").trim().toLowerCase(),
  );

  // Mobile API data must never silently fall back to the web DATABASE_URL.
  if (!connectionString || !tlsRequired) throw unavailable();
  return { connectionString, ssl: { rejectUnauthorized: false } };
}

function getPool() {
  if (!pool) pool = new Pool(getMobileDatabaseConfig());
  return pool;
}

const mobileDb = {
  query(text, params) {
    return getPool().query(text, params);
  },
  async transaction(callback) {
    const client = await getPool().connect();
    try {
      await client.query("BEGIN");
      const result = await callback(client);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  },
};

export default mobileDb;
