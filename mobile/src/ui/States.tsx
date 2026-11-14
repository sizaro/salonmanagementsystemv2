import { ActivityIndicator, StyleSheet, Text, View } from "react-native";

export function LoadingState({ label = "Loading…" }: { label?: string }) {
  return <View style={styles.card}><ActivityIndicator color="#9f1239" /><Text style={styles.text}>{label}</Text></View>;
}

export function EmptyState({ title, message }: { title: string; message: string }) {
  return <View style={styles.card}><Text style={styles.title}>{title}</Text><Text style={styles.text}>{message}</Text></View>;
}

export function ErrorState({ title = "Something went wrong", message }: { title?: string; message: string }) {
  return <View accessibilityRole="alert" style={[styles.card, styles.errorCard]}><Text style={styles.title}>{title}</Text><Text style={styles.text}>{message}</Text></View>;
}

const styles = StyleSheet.create({
  card: { gap: 8, borderColor: "#e2e8f0", borderWidth: 1, borderRadius: 18, backgroundColor: "#ffffff", padding: 20 },
  errorCard: { borderColor: "#fda4af", backgroundColor: "#fff1f2" },
  title: { color: "#0f172a", fontSize: 17, fontWeight: "800" },
  text: { color: "#475569", fontSize: 14, lineHeight: 21 }
});
