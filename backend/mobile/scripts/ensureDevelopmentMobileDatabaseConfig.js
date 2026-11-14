import fs from "fs/promises";
import path from "path";

const envPath = path.resolve(process.cwd(), ".env.development");
const raw = await fs.readFile(envPath, "utf8");
const readValue = (name) => raw.match(new RegExp(`^${name}=(.+)$`, "m"))?.[1]?.trim();

if (readValue("MOBILE_DATABASE_URL")) {
  console.log("Development mobile database URL is already configured.");
} else {
  const source = readValue("DATABASE_URL");
  if (!source) throw new Error("DATABASE_URL is required to configure the approved development mobile database.");
  await fs.appendFile(envPath, `\nMOBILE_DATABASE_URL=${source}\nMOBILE_DATABASE_SSL=true\n`);
  console.log("Configured the ignored development mobile database URL from the existing approved development database setting.");
}
