import { createHmac } from "crypto";

function configurationError() {
  return Object.assign(new Error("Mobile authentication is not configured."), {
    statusCode: 503,
    expose: true,
  });
}

export function getMobileSessionConfig(environment = process.env) {
  const secret = String(environment.MOBILE_SESSION_HMAC_SECRET || "").trim();
  const rawLifetimeDays = String(environment.MOBILE_SESSION_TTL_DAYS || "14").trim();
  const lifetimeDays = Number(rawLifetimeDays);

  // A short value is not a substitute for a randomly generated secret.
  if (secret.length < 32 || !Number.isFinite(lifetimeDays) || lifetimeDays < 1 || lifetimeDays > 90) {
    throw configurationError();
  }

  return { secret, lifetimeMs: lifetimeDays * 24 * 60 * 60 * 1000 };
}

export function keyedDigest(value, secret, purpose) {
  return createHmac("sha256", secret)
    .update(`${purpose}:v1:`)
    .update(String(value))
    .digest("hex");
}
