import fs from "fs/promises";
import path from "path";
import { fileURLToPath } from "url";

import db from "../../models/database.js";
import { loadEnvironment } from "../../config/environment.js";

const directory = path.dirname(fileURLToPath(import.meta.url));
const migrationPath = path.resolve(directory, "../../sql/mobile/20261114_mobile_login_and_enrollment.sql");

async function main() {
  if (loadEnvironment() !== "development") {
    throw new Error("This mobile migration runner is restricted to development.");
  }

  const database = (await db.query("SELECT current_database() AS database_name")).rows[0]?.database_name;
  if (database !== "salon_mobile_dev_db") {
    throw new Error("Refusing to run mobile migration outside the approved development database.");
  }

  await db.query(await fs.readFile(migrationPath, "utf8"));
  console.log("Mobile login schema migration applied to the approved development database.");
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
