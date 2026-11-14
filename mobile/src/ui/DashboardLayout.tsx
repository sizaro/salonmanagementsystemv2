import { PropsWithChildren } from "react";

import { OwnerPage } from "@/src/ui/OwnerPage";
import { SummaryCard } from "@/src/ui/SummaryCard";

/**
 * A data-neutral dashboard composition for a future verified owner or staff
 * session. It intentionally has no business figures until a server-authorized
 * read-only dashboard contract exists.
 */
export function DashboardLayout({ children }: PropsWithChildren) {
  return (
    <OwnerPage
      description="Your authorized salon overview will appear here when the read-only mobile API is connected."
      title="Dashboard"
    >
      <SummaryCard
        label="Workspace status"
        message="No salon records are loaded by this mobile foundation."
      />
      {children}
    </OwnerPage>
  );
}
