import { StyleSheet, Text, View } from "react-native";

import { brand, spacing } from "@/src/theme/brand";

type SummaryCardProps = {
  label: string;
  message: string;
};

/** A data-neutral summary card. Callers supply verified values later. */
export function SummaryCard({ label, message }: SummaryCardProps) {
  return <View style={styles.card}><Text style={styles.label}>{label}</Text><Text style={styles.message}>{message}</Text></View>;
}

const styles = StyleSheet.create({
  card: { backgroundColor: brand.white, borderColor: "#eadde4", borderRadius: 18, borderWidth: 1, gap: spacing.small, padding: spacing.medium },
  label: { color: brand.burgundy, fontSize: 12, fontWeight: "900", letterSpacing: 0.5, textTransform: "uppercase" },
  message: { color: brand.muted, fontSize: 14, lineHeight: 20 }
});
