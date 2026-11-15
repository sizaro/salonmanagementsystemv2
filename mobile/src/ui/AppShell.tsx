import { PropsWithChildren } from "react";
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { usePathname, useRouter } from "expo-router";

import { ApplicationSection, getAuthorizedSections } from "@/src/navigation/appSections";
import { brand, spacing } from "@/src/theme/brand";
import { AppHeader } from "@/src/ui/AppHeader";

type AppShellProps = PropsWithChildren<{ capabilities: readonly string[] }>;

/**
 * Shared shell for verified sessions. It only renders sections whose capability
 * is present; backend authorization remains the source of truth for every API.
 */
export function AppShell({ capabilities, children }: AppShellProps) {
  const { width } = useWindowDimensions();
  const isTablet = width >= 768;
  const pathname = usePathname();
  const router = useRouter();
  const sections = getAuthorizedSections(capabilities);
  const accountSection = sections.find((section) => section.key === "account");

  function goTo(section: ApplicationSection) {
    router.navigate(section.href);
  }

  return (
    <SafeAreaView edges={["top", "bottom", "left", "right"]} style={styles.safeArea}>
      <View style={[styles.shell, isTablet && styles.tabletShell]}>
      {isTablet ? <Sidebar sections={sections} pathname={pathname} onNavigate={goTo} /> : null}
      <View style={styles.workspace}>
        <AppHeader accountSection={accountSection} onOpenAccount={accountSection ? () => goTo(accountSection) : undefined} />
        <View style={styles.content}>{children}</View>
      </View>
      {!isTablet ? <BottomTabNavigation sections={sections} pathname={pathname} onNavigate={goTo} /> : null}
      </View>
    </SafeAreaView>
  );
}

function Sidebar({ sections, pathname, onNavigate }: NavigationProps) {
  return <View style={styles.sidebar}>{sections.map((section) => <NavigationButton key={section.key} compact={false} section={section} active={pathname === section.href} onPress={() => onNavigate(section)} />)}</View>;
}

function BottomTabNavigation({ sections, pathname, onNavigate }: NavigationProps) {
  if (!sections.length) return null;
  return <View accessibilityRole="tablist" style={styles.bottomNavigation}>{sections.map((section) => <NavigationButton key={section.key} compact section={section} active={pathname === section.href} onPress={() => onNavigate(section)} />)}</View>;
}

type NavigationProps = { sections: readonly ApplicationSection[]; pathname: string; onNavigate: (section: ApplicationSection) => void };

function NavigationButton({ active, compact, section, onPress }: { active: boolean; compact: boolean; section: ApplicationSection; onPress: () => void }) {
  return <Pressable accessibilityRole="tab" accessibilityState={{ selected: active }} onPress={onPress} style={({ pressed }) => [styles.navigationButton, compact && styles.compactButton, active && styles.activeButton, pressed && styles.pressedButton]}><Text numberOfLines={1} style={[styles.navigationText, compact && styles.compactText, active && styles.activeText]}>{section.label}</Text></Pressable>;
}

const styles = StyleSheet.create({
  safeArea: { backgroundColor: "#fdf9fb", flex: 1 }, shell: { backgroundColor: "#fdf9fb", flex: 1 }, tabletShell: { flexDirection: "row" }, workspace: { flex: 1 }, content: { flex: 1 },
  sidebar: { backgroundColor: brand.plum, gap: spacing.small, padding: spacing.medium, width: 220 },
  bottomNavigation: { backgroundColor: brand.white, borderTopColor: "#eadde4", borderTopWidth: 1, flexDirection: "row", minHeight: 68, paddingHorizontal: spacing.xSmall, paddingVertical: spacing.xSmall },
  navigationButton: { borderRadius: 12, minHeight: 48, paddingHorizontal: spacing.medium, justifyContent: "center" }, compactButton: { alignItems: "center", flex: 1, minWidth: 0, paddingHorizontal: 4 },
  activeButton: { backgroundColor: brand.magenta }, pressedButton: { opacity: 0.82 }, navigationText: { color: "#f9e6ef", fontSize: 14, fontWeight: "800" }, compactText: { color: brand.muted, fontSize: 11 }, activeText: { color: brand.white }
});
