import { Pressable, StyleSheet, Text, View } from "react-native";

import { ApplicationSection } from "@/src/navigation/appSections";
import { brand, spacing } from "@/src/theme/brand";

type AppHeaderProps = {
  accountSection?: ApplicationSection;
  onOpenAccount?: () => void;
};

export function AppHeader({ accountSection, onOpenAccount }: AppHeaderProps) {
  return (
    <View style={styles.header}>
      <View><Text style={styles.brand}>SALEHISH SALON</Text><Text style={styles.subtitle}>MOBILE WORKSPACE</Text></View>
      {accountSection && onOpenAccount ? (
        <Pressable accessibilityLabel="Open account" accessibilityRole="button" onPress={onOpenAccount} style={({ pressed }) => [styles.profileButton, pressed && styles.profilePressed]}>
          <Text style={styles.profileText}>Account</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  header: { alignItems: "center", backgroundColor: brand.white, borderBottomColor: "#eadde4", borderBottomWidth: 1, flexDirection: "row", justifyContent: "space-between", minHeight: 72, paddingHorizontal: spacing.large },
  brand: { color: brand.plum, fontSize: 15, fontWeight: "900", letterSpacing: 1 }, subtitle: { color: brand.muted, fontSize: 9, fontWeight: "800", letterSpacing: 1.2, marginTop: 3 },
  profileButton: { alignItems: "center", backgroundColor: brand.lilac, borderRadius: 16, justifyContent: "center", minHeight: 42, paddingHorizontal: spacing.medium }, profilePressed: { backgroundColor: brand.rose }, profileText: { color: brand.plum, fontSize: 13, fontWeight: "900" }
});
