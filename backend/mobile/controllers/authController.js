import { loginMobileUser, logoutMobileSession } from "../services/mobileAuthService.js";

export async function mobileLogin(req, res, next) {
  try {
    const result = await loginMobileUser(req.mobileLogin);
    return res.status(200).json({ ...result, requestId: req.requestId });
  } catch (error) {
    if (error?.statusCode === 401 || error?.statusCode === 503) {
      return res.status(error.statusCode).json({ error: error.message, requestId: req.requestId });
    }
    return next(error);
  }
}

export function mobileMe(req, res) {
  return res.status(200).json({ session: req.mobileAuth.session, requestId: req.requestId });
}

export async function mobileLogout(req, res, next) {
  try {
    await logoutMobileSession(req.mobileAuth.sessionId);
    return res.status(204).end();
  } catch (error) {
    return next(error);
  }
}
