import { Redirect, router } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from "react-native";

import { useSession } from "@/src/auth/SessionContext";
import { brand, layout, spacing, typeScale } from "@/src/theme/brand";
import { BrandBackdrop } from "@/src/ui/BrandBackdrop";
import { SalonBrandMark } from "@/src/ui/SalonBrandMark";

export default function IndexRoute() {
  const { status } = useSession();
  const { height, width } = useWindowDimensions();
  const isTablet = width >= 700;
  const isCompactPhone = width < 370 || height < 700;
  const headlineSize = isTablet
    ? typeScale.headingTablet
    : isCompactPhone
      ? typeScale.headingCompact
      : typeScale.headingPhone;

  if (status === "authenticated") return <Redirect href="/(owner)/dashboard" />;

  return (
    <BrandBackdrop>
      <StatusBar style="light" />
      <ScrollView
        contentContainerStyle={[styles.scrollContent, { paddingVertical: isCompactPhone ? spacing.medium : spacing.xLarge }]}
        showsVerticalScrollIndicator={false}
      >
        <SalonBrandMark />
        <View style={[styles.content, isTablet && styles.tabletContent]}>
          <Text style={styles.eyebrow}>SALEHISH SALON</Text>
          <Text accessibilityRole="header" style={[styles.title, { fontSize: headlineSize, lineHeight: headlineSize * 1.12 }]}>
            Your Salon. Always Within Reach.
          </Text>
          <Text style={styles.copy}>View your services, finances, performance and more — wherever you are.</Text>
          <Pressable
            accessibilityHint="Opens the secure mobile sign-in screen"
            accessibilityLabel="Sign In"
            accessibilityRole="button"
            onPress={() => router.navigate("/login")}
            style={({ pressed }) => [styles.primaryButton, pressed && styles.primaryButtonPressed]}
          >
            <Text style={styles.primaryButtonText}>Sign In</Text>
          </Pressable>
          {status === "connection_unavailable" ? (
            <Text accessibilityRole="alert" style={styles.notice}>
              We could not check secure access. You can still view the sign-in screen while connection is restored.
            </Text>
          ) : null}
        </View>
      </ScrollView>
    </BrandBackdrop>
  );
}

const styles = StyleSheet.create({
  scrollContent: { flexGrow: 1, justifyContent: "space-between" },
  content: { gap: spacing.medium, marginTop: spacing.xxLarge, width: "100%" },
  tabletContent: { alignSelf: "center", marginTop: 72, maxWidth: 560 },
  eyebrow: { alignSelf: "flex-start", borderColor: "rgba(253, 247, 250, 0.62)", borderRadius: 999, borderWidth: 1, color: brand.blush, fontSize: typeScale.eyebrow, fontWeight: "900", letterSpacing: 1.4, overflow: "hidden", paddingHorizontal: spacing.small, paddingVertical: 7 },
  title: { color: brand.white, fontWeight: "900", letterSpacing: -0.9, maxWidth: 540 },
  copy: { color: "rgba(255,255,255,0.92)", fontSize: typeScale.body, lineHeight: 24, maxWidth: 460 },
  primaryButton: { alignItems: "center", backgroundColor: brand.blush, borderRadius: layout.controlRadius, justifyContent: "center", marginTop: spacing.small, minHeight: 56, paddingHorizontal: spacing.large, width: "100%" },
  primaryButtonPressed: { backgroundColor: brand.rose, opacity: 0.96, transform: [{ scale: 0.99 }] },
  primaryButtonText: { color: brand.plum, fontSize: 16, fontWeight: "900" },
  notice: { color: "#ffe7f0", fontSize: 13, lineHeight: 20, marginTop: spacing.small }
});
