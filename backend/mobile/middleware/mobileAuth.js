import { verifyMobileSession } from "../services/mobileAuthService.js";

function unauthorized(res, requestId) {
  return res.status(401).json({ error: "Mobile session is invalid or expired.", requestId });
}

export async function requireMobileSession(req, res, next) {
  const authorization = String(req.get("authorization") || "");
  const match = /^Bearer ([A-Za-z0-9_-]{32,})$/.exec(authorization);
  if (!match) return unauthorized(res, req.requestId);

  try {
    req.mobileAuth = await verifyMobileSession(match[1]);
    return next();
  } catch (error) {
    if (error?.statusCode === 401) return unauthorized(res, req.requestId);
    return next(error);
  }
}

export function requireMobilePermission(permission) {
  return (req, res, next) => {
    if (!req.mobileAuth?.access?.permissions?.includes(permission)) {
      return res.status(403).json({ error: "You do not have mobile permission for this resource.", requestId: req.requestId });
    }
    return next();
  };
}
