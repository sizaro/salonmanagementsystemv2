import { authenticatedMobileRequest } from "@/src/auth/sessionGateway";
import { MobileDashboard } from "@/src/dashboard/types";

export async function fetchMobileDashboard() {
  const response = await authenticatedMobileRequest<{ dashboard: MobileDashboard }>("/api/mobile/v1/dashboard");
  return response.dashboard;
}
