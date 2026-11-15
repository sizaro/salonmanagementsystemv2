import { Image, StyleSheet, Text, View } from "react-native";

import { brand, spacing } from "@/src/theme/brand";

const brandIcon = require("../../assets/images/salehishicon.webp");

type SalonBrandMarkProps = {
  tone?: "light" | "dark";
};

/** The official logo remains unscaled proportionally; wording gives it clarity on photographs. */
export function SalonBrandMark({ tone = "light" }: SalonBrandMarkProps) {
  const light = tone === "light";
  return (
    <View accessibilityLabel="Salehish Salon" style={styles.row}>
      <View style={[styles.logoShell, light ? styles.lightShell : styles.darkShell]}>
        <Image accessibilityIgnoresInvertColors source={brandIcon} style={styles.logo} />
      </View>
      <View>
        <Text style={[styles.name, { color: light ? brand.white : brand.plum }]}>SALEHISH SALON</Text>
        <Text style={[styles.subtitle, { color: light ? "rgba(255,255,255,0.82)" : brand.muted }]}>BEAUTY PARLOUR & SPA</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { alignItems: "center", flexDirection: "row", gap: spacing.small },
  logoShell: { alignItems: "center", borderRadius: 24, height: 48, justifyContent: "center", overflow: "hidden", width: 48 },
  lightShell: { backgroundColor: "rgba(255,255,255,0.92)" },
  darkShell: { backgroundColor: brand.blush },
  logo: { height: 38, resizeMode: "contain", width: 38 },
  name: { fontSize: 14, fontWeight: "900", letterSpacing: 1.1 },
  subtitle: { fontSize: 9, fontWeight: "800", letterSpacing: 1.4, marginTop: 2 }
});
