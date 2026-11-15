import { PropsWithChildren } from "react";
import { StyleProp, StyleSheet, View, ViewStyle, useWindowDimensions } from "react-native";

import { layout, spacing } from "@/src/theme/brand";

export function ResponsiveContent({ children, style }: PropsWithChildren<{ style?: StyleProp<ViewStyle> }>) {
  const { width } = useWindowDimensions();
  const isTablet = width >= 700;
  return <View style={[styles.container, { paddingHorizontal: isTablet ? layout.tabletPadding : spacing.large }, style]}>{children}</View>;
}

const styles = StyleSheet.create({
  container: { alignSelf: "center", maxWidth: 920, width: "100%" }
});
