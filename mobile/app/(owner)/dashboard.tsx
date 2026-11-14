import { useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";

import { useSession } from "@/src/auth/SessionContext";
import { fetchMobileDashboard } from "@/src/dashboard/mobileDashboardApi";
import { MobileDashboard } from "@/src/dashboard/types";
import { ApiClientError } from "@/src/network/apiClient";
import { OwnerPage } from "@/src/ui/OwnerPage";
import { ErrorState, LoadingState } from "@/src/ui/States";
import { SummaryCard } from "@/src/ui/SummaryCard";

export default function DashboardScreen() {
  const { refresh, session } = useSession();
  const [dashboard, setDashboard] = useState<MobileDashboard | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    void fetchMobileDashboard()
      .then((data) => { if (mounted) setDashboard(data); })
      .catch(async (failure) => {
        if (!mounted) return;
        if (failure instanceof ApiClientError && failure.status === 401) {
          await refresh();
          return;
        }
        if (mounted) setError("Your dashboard could not be loaded. Please try again when the connection is available.");
      });
    return () => { mounted = false; };
  }, [refresh]);

  return (
    <OwnerPage description={dashboard ? `Today in ${dashboard.salonName} · ${dashboard.reportingDate}` : "Loading your authorised salon overview."} title="Dashboard">
      {!dashboard && !error ? <LoadingState label="Loading authorised dashboard…" /> : null}
      {error ? <ErrorState message={error} title="Dashboard unavailable" /> : null}
      {dashboard ? <DashboardContent dashboard={dashboard} displayName={session?.displayName} /> : null}
    </OwnerPage>
  );
}

function DashboardContent({ dashboard, displayName }: { dashboard: MobileDashboard; displayName?: string }) {
  return (
    <View style={styles.content}>
      <Text style={styles.welcome}>Welcome back, {displayName || dashboard.userDisplayName}.</Text>
      <View style={styles.grid}>
        <SummaryCard label="Completed services today" message={String(dashboard.completedServiceCount)} />
        {dashboard.revenue !== null ? <SummaryCard label="Today's revenue" message={`UGX ${dashboard.revenue.toLocaleString("en-UG")}`} /> : null}
        <SummaryCard label="Reporting timezone" message={dashboard.timezone} />
      </View>
      <Text style={styles.note}>Figures are read-only and calculated by the salon server from completed services only.</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  content: { gap: 16 },
  welcome: { color: "#334155", fontSize: 16, fontWeight: "700" },
  grid: { gap: 12 },
  note: { color: "#64748b", fontSize: 12, lineHeight: 18 },
});
