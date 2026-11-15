import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import express from "express";

import { getMobileSessionConfig, keyedDigest } from "../config/mobileSessionConfig.js";
import { getMobileDatabaseConfig } from "../database.js";
import { createMobileRouter } from "../routes/index.js";

const directory = path.dirname(fileURLToPath(import.meta.url));
const backendDirectory = path.resolve(directory, "../..");

test("the mobile router exposes the reviewed read-only authentication boundary", () => {
  const router = createMobileRouter();
  const routes = router.stack.filter((layer) => layer.route).map((layer) => ({
    path: layer.route.path,
    methods: Object.keys(layer.route.methods).sort(),
  }));
  assert.deepEqual(routes, [
    { path: "/v1/health", methods: ["get"] },
    { path: "/v1/auth/login", methods: ["post"] },
    { path: "/v1/auth/me", methods: ["get"] },
    { path: "/v1/auth/logout", methods: ["post"] },
    { path: "/v1/dashboard", methods: ["get"] },
  ]);
});

test("the status route is data-free and the retired legacy test route is absent", async () => {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.requestId = "mobile-foundation-test";
    next();
  });
  app.use(createMobileRouter());

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    const statusResponse = await fetch(`${baseUrl}/v1/health`);
    assert.equal(statusResponse.status, 200);
    assert.deepEqual(await statusResponse.json(), {
      status: "ok",
      service: "mobile-api",
      requestId: "mobile-foundation-test",
    });

    const retiredRouteResponse = await fetch(`${baseUrl}/auth/test`);
    assert.equal(retiredRouteResponse.status, 404);

    const unauthenticatedMe = await fetch(`${baseUrl}/v1/auth/me`);
    assert.equal(unauthenticatedMe.status, 401);

    const unauthenticatedDashboard = await fetch(`${baseUrl}/v1/dashboard`, {
      headers: { Authorization: "Bearer invalid" },
    });
    assert.equal(unauthenticatedDashboard.status, 401);
  } finally {
    await new Promise((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
});

test("mobile token digest configuration is purpose-separated and fails closed", () => {
  assert.throws(() => getMobileSessionConfig({ MOBILE_SESSION_HMAC_SECRET: "too-short" }));
  const config = getMobileSessionConfig({
    MOBILE_SESSION_HMAC_SECRET: "a-secure-development-test-secret-with-at-least-thirty-two-characters",
    MOBILE_SESSION_TTL_DAYS: "14",
  });
  assert.equal(config.lifetimeMs, 14 * 24 * 60 * 60 * 1000);
  assert.notEqual(
    keyedDigest("same-value", config.secret, "mobile-session"),
    keyedDigest("same-value", config.secret, "password-version"),
  );
});

test("mobile database access never falls back to the web database URL", () => {
  assert.throws(() => getMobileDatabaseConfig({
    DATABASE_URL: "postgresql://web-database.example.invalid/web",
    MOBILE_DATABASE_SSL: "true",
  }));

  const config = getMobileDatabaseConfig({
    MOBILE_DATABASE_URL: "postgresql://mobile-database.example.invalid/mobile",
    MOBILE_DATABASE_SSL: "true",
  });
  assert.equal(config.connectionString, "postgresql://mobile-database.example.invalid/mobile");
});

test("the server mounts the isolated mobile router and not the retired legacy router", async () => {
  const serverSource = await readFile(path.join(backendDirectory, "server.js"), "utf8");

  assert.match(serverSource, /import mobileRouter from "\.\/mobile\/routes\/index\.js"/);
  assert.match(serverSource, /app\.use\("\/api\/mobile", mobileRouter\)/);
  assert.doesNotMatch(serverSource, /mobileAuthRoutes/);
  assert.doesNotMatch(serverSource, /\.\/routes\/mobileAuth\.js/);

  const mobileRepository = await readFile(path.join(backendDirectory, "mobile", "repositories", "mobileAuthRepository.js"), "utf8");
  assert.match(mobileRepository, /from "\.\.\/database\.js"/);
  assert.doesNotMatch(mobileRepository, /models\/database/);
});

test("the migration creates no hard-coded role, permission, or user assignment", async () => {
  const migration = await readFile(
    path.join(backendDirectory, "sql", "mobile", "20261113_mobile_rbac_foundation.sql"),
    "utf8",
  );

  for (const table of [
    "mobile_roles",
    "mobile_permissions",
    "mobile_user_roles",
    "mobile_role_permissions",
    "mobile_sessions",
  ]) {
    assert.match(migration, new RegExp(`CREATE TABLE IF NOT EXISTS ${table}`));
  }

  assert.doesNotMatch(migration, /INSERT\s+INTO\s+mobile_/i);
});
