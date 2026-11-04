import { Pool } from "pg";
import { isProduction, loadEnvironment } from "../config/environment.js";

loadEnvironment();

const numberFromEnvironment = (name, fallback) => {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : fallback;
};

// One bounded pool is shared by application queries and the PostgreSQL-backed
// session store. Keeping separate default pools can exceed a small managed
// database's connection allowance during traffic spikes.
export const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: isProduction() ? { rejectUnauthorized: false } : false,
  max: numberFromEnvironment("DB_POOL_MAX", 8),
  idleTimeoutMillis: numberFromEnvironment("DB_IDLE_TIMEOUT_MS", 30000),
  connectionTimeoutMillis: numberFromEnvironment("DB_CONNECTION_TIMEOUT_MS", 10000),
  keepAlive: true,
});

pool.on("error", (error) => {
  // pg removes failed idle clients from the pool. Logging the event makes an
  // infrastructure outage diagnosable without crashing the API process.
  console.error("PostgreSQL pooled connection terminated:", error.message);
});

pool.connect()
  .then((client) => {
    client.release();
    console.log("✅ PostgreSQL connection verified");
  })
  .catch((error) => console.error("❌ DB connection error:", error.message));

console.log(`✅ PostgreSQL configuration loaded (${process.env.NODE_ENV})`);

const db = {
  async query(text, params) {
    try {
      const res = await pool.query(text, params);
      return res;
    } catch (error) {
      console.error("error in query", { text });
      throw error;
    }
  },
  async transaction(callback) {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const result = await callback(client);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      try {
        await client.query("ROLLBACK");
      } catch (rollbackError) {
        console.error("PostgreSQL rollback failed:", rollbackError.message);
      }
      throw error;
    } finally {
      client.release();
    }
  },
};

export default db;
