import { randomBytes } from "crypto";
import fs from "fs/promises";
import path from "path";

const envPath = path.resolve(process.cwd(), ".env.development");
const raw = await fs.readFile(envPath, "utf8");

if (/^MOBILE_SESSION_HMAC_SECRET=.+$/m.test(raw)) {
  console.log("Development mobile session secret is already configured.");
} else {
  const secret = randomBytes(48).toString("base64url");
  await fs.appendFile(envPath, `\nMOBILE_SESSION_HMAC_SECRET=${secret}\nMOBILE_SESSION_TTL_DAYS=14\n`);
  console.log("Generated a development-only mobile session secret in the ignored environment file.");
}
