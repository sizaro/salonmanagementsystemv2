import { PropsWithChildren } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";

import { ResponsiveContent } from "@/src/ui/ResponsiveContent";
import { Screen } from "@/src/ui/Screen";

export function OwnerPage({ children, title, description }: PropsWithChildren<{ title: string; description: string }>) {
  return (
    <Screen>
      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        <ResponsiveContent>
          <View style={styles.header}>
            <Text accessibilityRole="header" style={styles.title}>{title}</Text>
            <Text style={styles.description}>{description}</Text>
          </View>
          {children}
        </ResponsiveContent>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  scrollContent: { flexGrow: 1, paddingVertical: 24 },
  header: { gap: 8, marginBottom: 24 },
  title: { color: "#0f172a", fontSize: 30, fontWeight: "800" },
  description: { color: "#475569", fontSize: 15, lineHeight: 22 }
});
