import { PropsWithChildren } from "react";
import { ImageBackground, StyleSheet, View, useWindowDimensions } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { brand, layout } from "@/src/theme/brand";

const heroImage = require("../../assets/images/hero_image.webp");
/** Shared photographic backdrop so welcome and login remain one branded experience. */
export function BrandBackdrop({ children }: PropsWithChildren) {
  const { width } = useWindowDimensions();
  const isTablet = width >= 700;
  return (
    <ImageBackground accessibilityIgnoresInvertColors resizeMode="cover" source={heroImage} style={styles.background}>
      <View pointerEvents="none" style={styles.overlay} />
      <View pointerEvents="none" style={styles.edgeShade} />
      <SafeAreaView style={[styles.safeArea, { paddingHorizontal: isTablet ? layout.tabletPadding : layout.phonePadding }]}>
        <View style={[styles.content, { maxWidth: layout.contentMaxWidth + (isTablet ? 80 : 0) }]}>
          {children}
        </View>
      </SafeAreaView>
    </ImageBackground>
  );
}

const styles = StyleSheet.create({
  background: { backgroundColor: brand.plum, flex: 1 },
  overlay: { backgroundColor: brand.overlay, bottom: 0, left: 0, position: "absolute", right: 0, top: 0 },
  edgeShade: { backgroundColor: "rgba(24, 4, 16, 0.20)", bottom: 0, left: 0, position: "absolute", right: "45%", top: 0 },
  safeArea: { alignItems: "center", flex: 1, width: "100%" },
  content: { alignSelf: "center", flex: 1, width: "100%" }
});
