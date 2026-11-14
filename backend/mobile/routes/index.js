import express from "express";
import { ipKeyGenerator, rateLimit } from "express-rate-limit";

import { mobileLogin, mobileLogout, mobileMe } from "../controllers/authController.js";
import { mobileDashboard } from "../controllers/dashboardController.js";
import { mobileApiStatus } from "../controllers/statusController.js";
import { requireMobilePermission, requireMobileSession } from "../middleware/mobileAuth.js";
import { validateMobileLogin } from "../validators/authValidators.js";

/**
 * Mobile API boundary. Authentication, validators, repositories, services,
 * and protected routes will be added here only when their real feature is
 * approved; they are intentionally absent from this foundation.
 */
export function createMobileRouter() {
  const router = express.Router();
  const loginRateLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 8,
    skipSuccessfulRequests: true,
    keyGenerator: (req) => {
      const email = String(req.body?.email || "").trim().toLowerCase();
      return email ? `mobile-login:${ipKeyGenerator(req.ip)}:${email}` : `mobile-login:${ipKeyGenerator(req.ip)}`;
    },
    standardHeaders: "draft-8",
    legacyHeaders: false,
    handler: (req, res) => res.status(429).json({
      error: "Too many authentication attempts. Please wait before trying again.",
      requestId: req.requestId,
    }),
  });

  router.get("/v1/health", mobileApiStatus);
  router.post("/v1/auth/login", loginRateLimiter, validateMobileLogin, mobileLogin);
  router.get("/v1/auth/me", requireMobileSession, mobileMe);
  router.post("/v1/auth/logout", requireMobileSession, mobileLogout);
  router.get("/v1/dashboard", requireMobileSession, requireMobilePermission("dashboard:read"), mobileDashboard);

  return router;
}

export default createMobileRouter();
