export type ApplicationSection = {
  key: "dashboard" | "services" | "reports" | "account";
  label: string;
  href: "/dashboard" | "/service-history" | "/finance" | "/account";
  requiredCapability: string;
};

/**
 * These are capability requirements, not role mappings. The verified backend
 * decides which opaque permission strings a session receives.
 */
export const applicationSections: readonly ApplicationSection[] = [
  { key: "dashboard", label: "Dashboard", href: "/dashboard", requiredCapability: "dashboard:read" },
  { key: "services", label: "Services", href: "/service-history", requiredCapability: "services:read" },
  { key: "reports", label: "Reports", href: "/finance", requiredCapability: "finance:read" },
  { key: "account", label: "Account", href: "/account", requiredCapability: "account:read" }
];

export function getAuthorizedSections(capabilities: readonly string[]) {
  const permitted = new Set(capabilities);
  return applicationSections.filter((section) => permitted.has(section.requiredCapability));
}
