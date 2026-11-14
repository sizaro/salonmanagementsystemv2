import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import http from "node:http";
import test from "node:test";

import express from "express";

import { getMobileSessionConfig, keyedDigest } from "../config/mobileSessionConfig.js";
import { createMobileSession, resolveMobileAccess } from "../repositories/mobileAuthRepository.js";
import { createMobileRouter } from "../routes/index.js";
import db from "../../models/database.js";
import { loadEnvironment } from "../../config/environment.js";

loadEnvironment();
const optedIn = process.env.NODE_ENV === "development" && process.env.MOBILE_RBAC_TEST_DATABASE === "true";

test(
  "an enrolled development user receives read-only session access and logout revokes it",
  { skip: optedIn ? false : "Set MOBILE_RBAC_TEST_DATABASE=true in development to run the live mobile session test." },
  async () => {
    // Select only the internal keys needed for this ephemeral test; never print
    // the user, email, password digest, token, or dashboard contents.
    const enrolled = await db.query(
      `SELECT salon_id, user_id
         FROM mobile_enrollments
        WHERE revoked_at IS NULL
        LIMIT 1`,
    );
    assert.equal(enrolled.rowCount, 1, "A reviewed development enrollment is required.");

    const identity = enrolled.rows[0];
    const access = await resolveMobileAccess({ userId: identity.user_id, salonId: identity.salon_id });
    assert.ok(access, "The enrolled account must resolve an active role and permission set.");
    assert.ok(access.permissions.includes("dashboard:read"));

    const config = getMobileSessionConfig();
    const token = randomBytes(32).toString("base64url");
    await createMobileSession({
      id: randomUUID(),
      salonId: access.salon_id,
      userId: access.user_id,
      tokenHash: keyedDigest(token, config.secret, "mobile-session"),
      credentialFingerprint: keyedDigest(access.password, config.secret, "password-version"),
      expiresAt: new Date(Date.now() + 60_000),
      deviceLabel: "automated-development-check",
    });

    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => { req.requestId = "mobile-live-session-test"; next(); });
    app.use(createMobileRouter());
    const server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    const baseUrl = `http://127.0.0.1:${address.port}`;
    const authorized = { Authorization: `Bearer ${token}` };

    try {
      const invalidLogin = await fetch(`${baseUrl}/v1/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: "not-an-enrolled-user@example.invalid", password: "not-the-password" }),
      });
      assert.equal(invalidLogin.status, 401);
      assert.deepEqual(await invalidLogin.json(), {
        error: "Unable to sign in with those details.",
        requestId: "mobile-live-session-test",
      });

      const me = await fetch(`${baseUrl}/v1/auth/me`, { headers: authorized });
      assert.equal(me.status, 200);
      const mePayload = await me.json();
      assert.ok(Array.isArray(mePayload.session.permissions));
      assert.equal("accessToken" in mePayload, false);

      const dashboard = await fetch(`${baseUrl}/v1/dashboard`, { headers: authorized });
      assert.equal(dashboard.status, 200);
      const dashboardPayload = await dashboard.json();
      assert.equal(typeof dashboardPayload.dashboard.completedServiceCount, "number");
      assert.equal(typeof dashboardPayload.dashboard.reportingDate, "string");

      // Revoking a permission denies the protected resource immediately. The
      // change is restored before the test ends; it never touches business data.
      await db.query(
        `UPDATE mobile_role_permissions mrp
            SET revoked_at = NOW()
           FROM mobile_permissions mp
          WHERE mrp.salon_id = $1
            AND mrp.role_id = $2
            AND mrp.permission_id = mp.id
            AND mp.code = 'dashboard:read'
            AND mrp.revoked_at IS NULL`,
        [access.salon_id, access.mobile_role_id],
      );
      const revokedDashboard = await fetch(`${baseUrl}/v1/dashboard`, { headers: authorized });
      assert.equal(revokedDashboard.status, 403);
      await db.query(
        `UPDATE mobile_role_permissions mrp
            SET revoked_at = NULL
           FROM mobile_permissions mp
          WHERE mrp.salon_id = $1
            AND mrp.role_id = $2
            AND mrp.permission_id = mp.id
            AND mp.code = 'dashboard:read'`,
        [access.salon_id, access.mobile_role_id],
      );

      const wrongSalon = await resolveMobileAccess({ userId: access.user_id, salonId: Number(access.salon_id) + 999999 });
      assert.equal(wrongSalon, null);

      const logout = await fetch(`${baseUrl}/v1/auth/logout`, { method: "POST", headers: authorized });
      assert.equal(logout.status, 204);

      const afterLogout = await fetch(`${baseUrl}/v1/auth/me`, { headers: authorized });
      assert.equal(afterLogout.status, 401);

      const expiredToken = randomBytes(32).toString("base64url");
      const expiredSessionId = randomUUID();
      await createMobileSession({
        id: expiredSessionId,
        salonId: access.salon_id,
        userId: access.user_id,
        tokenHash: keyedDigest(expiredToken, config.secret, "mobile-session"),
        credentialFingerprint: keyedDigest(access.password, config.secret, "password-version"),
        expiresAt: new Date(Date.now() + 60_000),
        deviceLabel: "automated-expiry-check",
      });
      await db.query(
        `UPDATE mobile_sessions
            SET issued_at = NOW() - INTERVAL '2 minutes',
                expires_at = NOW() - INTERVAL '1 minute'
          WHERE id = $1`,
        [expiredSessionId],
      );
      const expired = await fetch(`${baseUrl}/v1/auth/me`, { headers: { Authorization: `Bearer ${expiredToken}` } });
      assert.equal(expired.status, 401);
    } finally {
      await db.query(
        `UPDATE mobile_role_permissions mrp
            SET revoked_at = NULL
           FROM mobile_permissions mp
          WHERE mrp.salon_id = $1
            AND mrp.role_id = $2
            AND mrp.permission_id = mp.id
            AND mp.code = 'dashboard:read'`,
        [access.salon_id, access.mobile_role_id],
      );
      await new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
    }
  },
);

test(
  "mobile bearer credentials do not satisfy existing web Passport authentication",
  async () => {
    const { requireAuth } = await import("../../middleware/auth.js");
    let statusCode = null;
    const response = { status(code) { statusCode = code; return this; }, json() {} };
    let proceeded = false;
    requireAuth({ get: () => "Bearer mobile-token", isAuthenticated: () => false }, response, () => { proceeded = true; });
    assert.equal(statusCode, 401);
    assert.equal(proceeded, false);
  },
);
