import { Redirect, Slot, usePathname } from "expo-router";

import { useSession } from "@/src/auth/SessionContext";
import { applicationSections } from "@/src/navigation/appSections";
import { AccessUnavailable } from "@/src/ui/AccessUnavailable";
import { AppShell } from "@/src/ui/AppShell";

export default function OwnerRouteLayout() {
  const { session, status } = useSession();
  const pathname = usePathname();

  // This is deliberate: there is no development backdoor or mock session.
  // A later, reviewed mobile session implementation is the only way to enter.
  if (status !== "authenticated" || !session) {
    return <Redirect href="/login" />;
  }

  const currentSection = applicationSections.find((section) => section.href === pathname);
  if (currentSection && !session.permissions.includes(currentSection.requiredCapability)) {
    return (
      <AppShell capabilities={session.permissions}>
        <AccessUnavailable />
      </AppShell>
    );
  }

  return (
    <AppShell capabilities={session.permissions}>
      <Slot />
    </AppShell>
  );
}
