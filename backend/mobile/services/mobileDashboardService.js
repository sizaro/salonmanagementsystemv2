import { DateTime } from "luxon";

import { readMobileDashboard, readSalonTimezone } from "../repositories/mobileDashboardRepository.js";

export async function getMobileDashboard(access) {
  const timezone = await readSalonTimezone(access.salon_id);
  if (!timezone) {
    throw Object.assign(new Error("Mobile dashboard is unavailable."), { statusCode: 503, expose: true });
  }

  const reportingDate = DateTime.now().setZone(timezone).toISODate();
  const includeRevenue = access.permissions.includes("dashboard:revenue:read");
  const dashboard = await readMobileDashboard({ salonId: access.salon_id, reportingDate, includeRevenue });

  if (!dashboard) {
    throw Object.assign(new Error("Mobile dashboard is unavailable."), { statusCode: 503, expose: true });
  }

  return {
    salonName: dashboard.salon_name,
    userDisplayName: [access.first_name, access.last_name].filter(Boolean).join(" ").trim() || "Salon user",
    reportingDate,
    timezone,
    completedServiceCount: Number(dashboard.completed_service_count || 0),
    revenue: dashboard.revenue === null ? null : Number(dashboard.revenue || 0),
  };
}
