import { EmptyState } from "@/src/ui/States";
import { OwnerPage } from "@/src/ui/OwnerPage";

export default function FinanceOverviewScreen() {
  return (
    <OwnerPage title="Finance overview" description="Revenue, expenses, advances, and external payments remain server-authoritative.">
      <EmptyState title="Finance data not connected" message="No financial endpoint is called from the foundation." />
    </OwnerPage>
  );
}
