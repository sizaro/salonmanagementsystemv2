import { PropsWithChildren } from "react";
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { usePathname, useRouter } from "expo-router";

const links = [
  { label: "Dashboard", href: "/dashboard" },
  { label: "Services", href: "/service-history" },
  { label: "Finance", href: "/finance" },
  { label: "Account", href: "/account" }
] as const;

export function OwnerLayout({ children }: PropsWithChildren) {
  const { width } = useWindowDimensions();
  const isTablet = width >= 768;
  const pathname = usePathname();
  const router = useRouter();

  return (
    <View style={[styles.shell, isTablet && styles.tabletShell]}>
      {isTablet ? <View style={styles.sidebar}><Brand />{links.map((link) => <NavigationButton key={link.href} active={pathname === link.href} label={link.label} onPress={() => router.replace(link.href)} />)}</View> : null}
      <View style={styles.main}>{children}</View>
      {!isTablet ? <View style={styles.bottomNavigation}>{links.map((link) => <NavigationButton compact key={link.href} active={pathname === link.href} label={link.label} onPress={() => router.replace(link.href)} />)}</View> : null}
    </View>
  );
}

function Brand() {
  return <Text style={styles.brand}>Salehish{`\n`}Salon</Text>;
}

function NavigationButton({ active, compact = false, label, onPress }: { active: boolean; compact?: boolean; label: string; onPress: () => void }) {
  return <Pressable accessibilityRole="button" accessibilityState={{ selected: active }} onPress={onPress} style={[styles.navButton, compact && styles.compactNavButton, active && styles.activeNavButton]}><Text style={[styles.navText, compact && styles.compactNavText, active && styles.activeNavText]}>{label}</Text></Pressable>;
}

const styles = StyleSheet.create({
  shell: { flex: 1, backgroundColor: "#f8fafc" },
  tabletShell: { flexDirection: "row" },
  sidebar: { width: 220, gap: 8, padding: 20, backgroundColor: "#4c0519" },
  main: { flex: 1 },
  brand: { marginBottom: 22, color: "#fff1f2", fontSize: 24, fontWeight: "800" },
  navButton: { borderRadius: 12, paddingHorizontal: 14, paddingVertical: 13 },
  compactNavButton: { flex: 1, alignItems: "center", paddingHorizontal: 4, paddingVertical: 10 },
  activeNavButton: { backgroundColor: "#9f1239" },
  navText: { color: "#ffe4e6", fontSize: 15, fontWeight: "700" },
  compactNavText: { color: "#475569", fontSize: 12 },
  activeNavText: { color: "#ffffff" },
  bottomNavigation: { flexDirection: "row", borderTopColor: "#e2e8f0", borderTopWidth: 1, backgroundColor: "#ffffff" }
});
