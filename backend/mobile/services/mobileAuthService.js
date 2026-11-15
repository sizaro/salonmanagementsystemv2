import { randomBytes, randomUUID } from "crypto";
import bcrypt from "bcryptjs";

import { getMobileSessionConfig, keyedDigest } from "../config/mobileSessionConfig.js";
import {
  createMobileSession,
  findActiveMobileSession,
  findUserIdentityByEmail,
  resolveMobileAccess,
  revokeMobileSession,
  touchMobileSession,
} from "../repositories/mobileAuthRepository.js";

// Used solely to make unknown-email attempts take the same bcrypt path.
const DUMMY_BCRYPT_HASH = "$2a$10$9ovLwT2PdlTpPCMJIbYwU.8Lr4mWwfZYlAqdRwgwVTTPJPy9HTsVO";

const denied = () => Object.assign(new Error("Unable to sign in with those details."), { statusCode: 401, expose: true });
const invalidSession = () => Object.assign(new Error("Mobile session is invalid or expired."), { statusCode: 401, expose: true });

function displayName(access) {
  return [access.first_name, access.last_name].filter(Boolean).join(" ").trim() || "Salon user";
}

function publicSession(access, expiresAt) {
  return {
    userId: String(access.user_id),
    salonId: String(access.salon_id),
    displayName: displayName(access),
    roles: [access.mobile_role_code],
    permissions: access.permissions,
    expiresAt: expiresAt.toISOString(),
  };
}

export async function loginMobileUser({ email, password, deviceLabel }) {
  const config = getMobileSessionConfig();
  const identity = await findUserIdentityByEmail(email);
  const passwordMatches = await bcrypt.compare(password, identity?.password || DUMMY_BCRYPT_HASH);

  if (!identity || !passwordMatches || !identity.salon_id) throw denied();

  const access = await resolveMobileAccess({ userId: identity.id, salonId: identity.salon_id });
  if (!access) throw denied();

  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + config.lifetimeMs);
  await createMobileSession({
    id: randomUUID(),
    salonId: access.salon_id,
    userId: access.user_id,
    tokenHash: keyedDigest(token, config.secret, "mobile-session"),
    credentialFingerprint: keyedDigest(access.password, config.secret, "password-version"),
    expiresAt,
    deviceLabel: String(deviceLabel || "").trim().slice(0, 160),
  });

  return { accessToken: token, session: publicSession(access, expiresAt) };
}

export async function verifyMobileSession(token) {
  const config = getMobileSessionConfig();
  const session = await findActiveMobileSession(keyedDigest(token, config.secret, "mobile-session"));
  if (!session || session.revoked_at || new Date(session.expires_at) <= new Date()) {
    if (session && !session.revoked_at) await revokeMobileSession(session.id, "expired");
    throw invalidSession();
  }

  const access = await resolveMobileAccess({ userId: session.user_id, salonId: session.salon_id });
  if (!access) {
    await revokeMobileSession(session.id, "access_revoked");
    throw invalidSession();
  }

  const currentFingerprint = keyedDigest(access.password, config.secret, "password-version");
  if (!session.credential_fingerprint || session.credential_fingerprint !== currentFingerprint) {
    await revokeMobileSession(session.id, "credential_changed");
    throw invalidSession();
  }

  await touchMobileSession(session.id);
  return { sessionId: session.id, access, session: publicSession(access, new Date(session.expires_at)) };
}

export async function logoutMobileSession(sessionId) {
  await revokeMobileSession(sessionId, "logout");
}
