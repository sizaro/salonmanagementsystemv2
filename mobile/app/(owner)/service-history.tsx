import { EmptyState } from "@/src/ui/States";
import { OwnerPage } from "@/src/ui/OwnerPage";

export default function ServiceHistoryScreen() {
  return (
    <OwnerPage title="Service history" description="Completed service transactions will be read through an owner-authorized API in a later sprint.">
      <EmptyState title="No service data loaded" message="This placeholder does not call the salon service-transaction API." />
    </OwnerPage>
  );
}
