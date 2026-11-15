import { useState } from "react";
import { Pressable, StyleSheet, Text } from "react-native";

import { useSession } from "@/src/auth/SessionContext";
import { OwnerPage } from "@/src/ui/OwnerPage";

export default function AccountScreen() {
  const { session, signOut } = useSession();
  const [busy, setBusy] = useState(false);

  async function handleLogout() {
    setBusy(true);
    try {
      await signOut();
    } finally {
      setBusy(false);
    }
  }

  return (
    <OwnerPage title="Account" description="Your verified mobile session is managed securely on this device.">
      <Text style={styles.name}>{session?.displayName || "Salon user"}</Text>
      <Text style={styles.detail}>Your access is limited to the permissions verified by the salon server.</Text>
      <Pressable accessibilityRole="button" disabled={busy} onPress={() => void handleLogout()} style={({ pressed }) => [styles.logout, (pressed || busy) && styles.pressed]}>
        <Text style={styles.logoutText}>{busy ? "Signing out…" : "Sign out"}</Text>
      </Pressable>
    </OwnerPage>
  );
}

const styles = StyleSheet.create({
  name: { color: "#0f172a", fontSize: 18, fontWeight: "800", marginBottom: 8 },
  detail: { color: "#475569", fontSize: 14, lineHeight: 21, marginBottom: 24 },
  logout: { alignItems: "center", backgroundColor: "#881337", borderRadius: 14, justifyContent: "center", minHeight: 52 },
  pressed: { opacity: 0.8 },
  logoutText: { color: "#ffffff", fontSize: 16, fontWeight: "900" },
});
