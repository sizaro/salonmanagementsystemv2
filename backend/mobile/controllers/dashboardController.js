import { getMobileDashboard } from "../services/mobileDashboardService.js";

export async function mobileDashboard(req, res, next) {
  try {
    const dashboard = await getMobileDashboard(req.mobileAuth.access);
    return res.status(200).json({ dashboard, requestId: req.requestId });
  } catch (error) {
    if (error?.statusCode === 503) {
      return res.status(503).json({ error: error.message, requestId: req.requestId });
    }
    return next(error);
  }
}
