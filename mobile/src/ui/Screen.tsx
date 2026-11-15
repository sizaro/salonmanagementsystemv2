import { PropsWithChildren } from "react";
import { StyleSheet, View, ViewProps } from "react-native";

type ScreenProps = PropsWithChildren<ViewProps> & { centerContent?: boolean };

export function Screen({ children, centerContent = false, style, ...props }: ScreenProps) {
  return (
    <View style={[styles.content, centerContent && styles.centerContent, style]} {...props}>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  content: { flex: 1, width: "100%", maxWidth: 1120, alignSelf: "center" },
  centerContent: { justifyContent: "center" }
});
