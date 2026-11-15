import { OwnerPage } from "@/src/ui/OwnerPage";
import { EmptyState } from "@/src/ui/States";

/** Rendered inside the verified shell when a session lacks a route capability. */
export function AccessUnavailable() {
  return (
    <OwnerPage
      description="This section is not included in the capabilities verified for this session."
      title="Access unavailable"
    >
      <EmptyState
        title="No authorized mobile section"
        message="Contact your salon administrator if you believe this access should be available."
      />
    </OwnerPage>
  );
}
